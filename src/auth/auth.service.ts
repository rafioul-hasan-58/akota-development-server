import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'crypto';
import bcrypt from 'bcryptjs';
import { UsersRepository } from '../modules/users/users.repository';
import { PrismaService } from '../prisma/prisma.service';
import { EnvConfig } from '../config/env.schema';
import { MailService } from './mail.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import {
  ChangePasswordDto,
  ResetPasswordDto,
  VerifyOtpDto,
} from './dto/password.dto';
import {
  AdminUpdateProfileDto,
  UpdateProfileDto,
} from './dto/update-profile.dto';

const RECOVERY_MESSAGE =
  'If the account exists and is eligible, a password reset code will be sent. Please wait 60 seconds before requesting another code.';
const OTP_TTL_MS = 10 * 60 * 1000;
const REQUEST_WINDOW_MS = 60 * 60 * 1000;
const CLEAR_RECOVERY = {
  resetOtpHash: null,
  resetOtpExpiresAt: null,
  resetOtpAttempts: 0,
  resetTokenHash: null,
  resetTokenExpiresAt: null,
} satisfies Prisma.UserUpdateManyMutationInput;

export const PROFILE_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  fatherName: true,
  motherName: true,
  permanentAddress: true,
  presentAddress: true,
  occupation: true,
  mobileNumber: true,
  nationalIdNumber: true,
  nomineeName: true,
  nomineeRelationship: true,
  nomineeMobileNumber: true,
  purchasedShareCount: true,
  monthlyInstallmentAmountPaisa: true,
  membershipNumber: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly dummyHash = bcrypt.hashSync('unused-login-placeholder', 12);

  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly config: ConfigService<EnvConfig, true>,
  ) {}

  async register(payload: RegisterDto) {
    const email = this.normalizeEmail(payload.email);
    if (await this.usersRepository.findByEmail(email)) {
      throw new ConflictException('This email is already in use');
    }
    try {
      const user = await this.usersRepository.create({
        name: payload.name.trim(),
        email,
        password: await bcrypt.hash(payload.password, 12),
      });
      return { id: user.id, name: user.name, email: user.email };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('This email is already in use');
      }
      throw error;
    }
  }

  async login(payload: LoginDto) {
    const user = await this.usersRepository.findByEmail(
      this.normalizeEmail(payload.email),
    );
    const matches = await bcrypt.compare(
      payload.password,
      user?.password ?? this.dummyHash,
    );
    if (!user || !matches) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return {
      accessToken: this.jwtService.sign({
        id: user.id,
        email: user.email,
        role: user.role,
        sessionVersion: user.sessionVersion ?? '',
      }),
      tokenType: 'Bearer',
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    };
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: PROFILE_SELECT,
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async updateProfile(userId: string, payload: UpdateProfileDto) {
    return this.prisma.user.update({
      where: { id: userId },
      data: this.personalFields(payload),
      select: PROFILE_SELECT,
    });
  }

  async adminUpdateProfile(userId: string, payload: AdminUpdateProfileDto) {
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...this.personalFields(payload),
        purchasedShareCount: payload.purchasedShareCount,
        monthlyInstallmentAmountPaisa: payload.monthlyInstallmentAmountPaisa,
        membershipNumber: payload.membershipNumber,
      },
      select: PROFILE_SELECT,
    });
  }

  async changePassword(userId: string, payload: ChangePasswordDto) {
    const user = await this.usersRepository.findById(userId);
    if (
      !user ||
      !(await bcrypt.compare(payload.currentPassword, user.password))
    ) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    if (await bcrypt.compare(payload.newPassword, user.password)) {
      throw new BadRequestException(
        'New password must differ from the current password',
      );
    }
    const changed = await this.prisma.user.updateMany({
      where: { id: userId, password: user.password },
      data: {
        ...CLEAR_RECOVERY,
        password: await bcrypt.hash(payload.newPassword, 12),
        sessionVersion: randomUUID(),
      },
    });
    if (changed.count !== 1)
      throw new ConflictException('Password changed; please sign in again');
    return { message: 'Password changed. Please sign in again.' };
  }

  async logout(userId: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { sessionVersion: randomUUID() },
    });
    return { message: 'Signed out from all devices.' };
  }

  async sendOtp(rawEmail: string) {
    const email = this.normalizeEmail(rawEmail);
    const response = { message: RECOVERY_MESSAGE };
    const user = await this.usersRepository.findByEmail(email);
    if (!user) return response;
    const now = new Date();
    const windowCutoff = new Date(now.getTime() - REQUEST_WINDOW_MS);
    const freshWindow =
      !user.resetRequestWindowAt || user.resetRequestWindowAt <= windowCutoff;
    const otp = randomInt(100000, 1000000).toString();
    const otpHash = this.hashOtp(email, otp);
    // Conditional update makes cooldown and hourly quota shared across processes.
    const reserved = await this.prisma.user.updateMany({
      where: {
        id: user.id,
        password: user.password,
        AND: [
          {
            OR: [
              { resetOtpSentAt: null },
              { resetOtpSentAt: { isSet: false } },
              { resetOtpSentAt: { lte: new Date(now.getTime() - 60000) } },
            ],
          },
          {
            OR: [
              { resetRequestWindowAt: null },
              { resetRequestWindowAt: { isSet: false } },
              { resetRequestWindowAt: { lte: windowCutoff } },
              { resetRequestCount: { lt: 5 } },
            ],
          },
        ],
      },
      data: {
        ...CLEAR_RECOVERY,
        resetOtpHash: otpHash,
        resetOtpExpiresAt: new Date(now.getTime() + OTP_TTL_MS),
        resetOtpSentAt: now,
        resetRequestWindowAt: freshWindow ? now : user.resetRequestWindowAt,
        resetRequestCount: freshWindow ? 1 : (user.resetRequestCount ?? 0) + 1,
      },
    });
    if (reserved.count !== 1) return response;
    try {
      await this.mail.sendPasswordResetOtp(email, otp);
    } catch {
      // Do not reveal account existence or SMTP credentials through the API/logs.
      this.logger.error(
        'Password recovery email delivery failed. Check SMTP configuration.',
      );
      await this.prisma.user.updateMany({
        where: { id: user.id, resetOtpHash: otpHash },
        data: { resetOtpHash: null, resetOtpExpiresAt: null },
      });
    }
    return response;
  }

  async verifyOtp(payload: VerifyOtpDto) {
    const email = this.normalizeEmail(payload.email);
    const user = await this.usersRepository.findByEmail(email);
    const now = new Date();
    if (
      !user?.resetOtpHash ||
      !user.resetOtpExpiresAt ||
      user.resetOtpExpiresAt <= now ||
      (user.resetOtpAttempts ?? 0) >= 5
    ) {
      throw this.invalidOtp();
    }
    const valid = this.equalHash(
      user.resetOtpHash,
      this.hashOtp(email, payload.otp),
    );
    if (!valid) {
      await this.prisma.user.updateMany({
        where: {
          id: user.id,
          resetOtpHash: user.resetOtpHash,
          resetOtpAttempts: { lt: 5 },
        },
        data: { resetOtpAttempts: { increment: 1 } },
      });
      throw this.invalidOtp();
    }
    const resetToken = randomBytes(32).toString('hex');
    const verified = await this.prisma.user.updateMany({
      where: {
        id: user.id,
        password: user.password,
        resetOtpHash: user.resetOtpHash,
        resetOtpExpiresAt: { gt: now },
        resetOtpAttempts: { lt: 5 },
      },
      data: {
        resetOtpHash: null,
        resetOtpExpiresAt: null,
        resetTokenHash: this.hashToken(resetToken),
        resetTokenExpiresAt: new Date(now.getTime() + OTP_TTL_MS),
      },
    });
    if (verified.count !== 1) throw this.invalidOtp();
    return { resetToken, expiresInSeconds: OTP_TTL_MS / 1000 };
  }

  async resetPassword(payload: ResetPasswordDto) {
    const email = this.normalizeEmail(payload.email);
    const tokenHash = this.hashToken(payload.resetToken);
    const user = await this.usersRepository.findByEmail(email);
    if (
      !user?.resetTokenHash ||
      !user.resetTokenExpiresAt ||
      user.resetTokenExpiresAt <= new Date() ||
      !this.equalHash(user.resetTokenHash, tokenHash)
    ) {
      throw new BadRequestException('Invalid or expired reset token');
    }
    if (await bcrypt.compare(payload.newPassword, user.password)) {
      throw new BadRequestException(
        'New password must differ from the current password',
      );
    }
    const passwordHash = await bcrypt.hash(payload.newPassword, 12);
    const changed = await this.prisma.user.updateMany({
      where: {
        id: user.id,
        password: user.password,
        resetTokenHash: tokenHash,
        resetTokenExpiresAt: { gt: new Date() },
      },
      data: {
        ...CLEAR_RECOVERY,
        password: passwordHash,
        sessionVersion: randomUUID(),
      },
    });
    if (changed.count !== 1)
      throw new BadRequestException('Invalid or expired reset token');
    return {
      message:
        'Password reset successfully. Please sign in with your new password.',
    };
  }

  private personalFields(payload: UpdateProfileDto) {
    return {
      name: payload.name,
      fatherName: payload.fatherName,
      motherName: payload.motherName,
      permanentAddress: payload.permanentAddress,
      presentAddress: payload.presentAddress,
      occupation: payload.occupation,
      mobileNumber: payload.mobileNumber,
      nationalIdNumber: payload.nationalIdNumber,
      nomineeName: payload.nomineeName,
      nomineeRelationship: payload.nomineeRelationship,
      nomineeMobileNumber: payload.nomineeMobileNumber,
    } satisfies Prisma.UserUpdateInput;
  }

  private normalizeEmail(email: string) {
    return email.trim().toLowerCase();
  }
  private hashOtp(email: string, otp: string) {
    return createHmac(
      'sha256',
      this.config.get('JWT_ACCESS_SECRET', { infer: true }),
    )
      .update(`password-reset:${email}:${otp}`)
      .digest('hex');
  }
  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }
  private equalHash(a: string, b: string) {
    const left = Buffer.from(a, 'hex');
    const right = Buffer.from(b, 'hex');
    return left.length === right.length && timingSafeEqual(left, right);
  }
  private invalidOtp() {
    return new BadRequestException(
      'Invalid or expired code. Request a new code if necessary.',
    );
  }
}
