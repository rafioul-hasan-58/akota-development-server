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
import { Prisma, UserStatus } from '@prisma/client';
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
import { EmailDto } from './dto/email.dto';
import {
  ACTIVE_USER,
  NOT_DELETED_USER,
  assertUserAccess,
  UserActor,
} from '../modules/users/user-access';
import {
  CLEAR_RECOVERY,
  OTP_TTL_MS,
  OTP_TTL_MINUTES,
  RESET_RESEND_COOLDOWN_MS,
  RESET_REQUEST_WINDOW_MS,
  RESET_REQUEST_LIMIT,
} from './recovery.constants';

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
      try {
        await this.mail.sendWelcomeEmail(user.email, user.name);
      } catch {
        this.logger.warn('Welcome email delivery failed');
      }
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        membershipNumber: user.membershipNumber,
      };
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
    const isPasswordMatches = await bcrypt.compare(
      payload.password,
      user?.password ?? this.dummyHash,
    );

    if (
      !user ||
      user.deletedAt ||
      user.status === UserStatus.TERMINATED ||
      !isPasswordMatches
    ) {
      throw new UnauthorizedException('Invalid email or password');
    }
    const accessToken = this.jwtService.sign({
      id: user.id,
      email: user.email,
      role: user.role,
      sessionVersion: user.sessionVersion ?? '',
    });
    return {
      accessToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status ?? UserStatus.ACTIVE,
      },
    };
  }

  async logout(userId: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { sessionVersion: randomUUID() },
    });
    return { message: 'Signed out from all devices.' };
  }

  async getMyProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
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
        monthlyInstallmentAmount: true,
        membershipNumber: true,
        createdAt: true,
      },
    });
    if (!user) throw new NotFoundException('User not found!');
    return user;
  }

  async updateProfile(userId: string, payload: UpdateProfileDto) {
    const user = await this.usersRepository.findById(userId);
    if (!user) throw new NotFoundException('User not found!');
    const result = this.prisma.user.update({
      where: { id: userId },
      data: this.personalFields(payload),
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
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
        monthlyInstallmentAmount: true,
        membershipNumber: true,
        createdAt: true,
      },
    });
    return result;
  }

  async adminUpdateProfile(
    userId: string,
    payload: AdminUpdateProfileDto,
    actor: UserActor,
  ) {
    const user = await this.usersRepository.findById(userId);
    if (!user) throw new NotFoundException('User not found!');
    assertUserAccess(actor, user, true);
    if (user.deletedAt)
      throw new ConflictException('Deleted users cannot be updated');
    const result = this.prisma.user.update({
      where: { id: userId, role: user.role, AND: [NOT_DELETED_USER] },
      data: {
        ...this.personalFields(payload),
        purchasedShareCount: payload.purchasedShareCount,
        monthlyInstallmentAmount: payload.monthlyInstallmentAmount,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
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
        monthlyInstallmentAmount: true,
        membershipNumber: true,
        createdAt: true,
      },
    });
    return result;
  }

  async changePassword(userId: string, payload: ChangePasswordDto) {
    const user = await this.usersRepository.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found!');
    }
    const isPasswordMatches = await bcrypt.compare(
      payload.currentPassword,
      user.password,
    );
    if (!isPasswordMatches) {
      throw new UnauthorizedException('Current password is incorrect');
    }

    if (await bcrypt.compare(payload.newPassword, user.password)) {
      throw new BadRequestException(
        'New password must differ from the current password',
      );
    }
    const hashedPassword = await bcrypt.hash(payload.newPassword, 12);
    const changed = await this.prisma.user.updateMany({
      where: { id: userId, password: user.password },
      data: {
        ...CLEAR_RECOVERY,
        password: hashedPassword,
        passwordUpdatedAt: new Date(),
        sessionVersion: randomUUID(),
      },
    });
    if (changed.count !== 1)
      throw new BadRequestException('Password changed. Please try again.');

    return { message: 'Password changed. Please sign in again.' };
  }
  async forgetPassword(payload: EmailDto) {
    return this.sendOtp(payload.email);
  }

  async sendOtp(rawEmail: string) {
    const response = {
      message:
        'If an account exists for this email, a password reset code will be sent.',
    };
    const email = this.normalizeEmail(rawEmail);
    const user = await this.usersRepository.findByEmail(email);
    if (!user || user.deletedAt || user.status === UserStatus.TERMINATED)
      return response;
    const now = new Date();
    const activeWindow =
      user.resetRequestWindowAt &&
      now.getTime() - user.resetRequestWindowAt.getTime() <
        RESET_REQUEST_WINDOW_MS;
    if (
      (user.resetLastRequestedAt &&
        now.getTime() - user.resetLastRequestedAt.getTime() <
          RESET_RESEND_COOLDOWN_MS) ||
      (activeWindow && (user.resetRequestCount ?? 0) >= RESET_REQUEST_LIMIT)
    )
      return response;
    const otp = randomInt(100000, 1000000).toString();
    const hash = this.hashOtp(email, otp);
    // Compare the snapshot atomically. MongoDB distinguishes missing fields from null.
    const claimed = await this.prisma.user.updateMany({
      where: {
        id: user.id,
        password: user.password,
        AND: [
          ACTIVE_USER,
          user.resetLastRequestedAt
            ? { resetLastRequestedAt: user.resetLastRequestedAt }
            : {
                OR: [
                  { resetLastRequestedAt: null },
                  { resetLastRequestedAt: { isSet: false } },
                ],
              },
        ],
      },
      data: {
        ...CLEAR_RECOVERY,
        resetOtpHash: hash,
        resetOtpExpiresAt: new Date(now.getTime() + OTP_TTL_MS),
        resetLastRequestedAt: now,
        resetRequestWindowAt: activeWindow ? user.resetRequestWindowAt : now,
        resetRequestCount: activeWindow ? (user.resetRequestCount ?? 0) + 1 : 1,
      },
    });
    if (claimed.count !== 1) return response;
    try {
      await this.mail.sendPasswordResetOtp(email, otp, OTP_TTL_MINUTES);
    } catch {
      this.logger.warn('Password reset email delivery failed');
      await this.prisma.user.updateMany({
        where: { id: user.id, resetOtpHash: hash, resetLastRequestedAt: now },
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
      user.deletedAt ||
      user.status === UserStatus.TERMINATED ||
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
        AND: [ACTIVE_USER],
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
      user.deletedAt ||
      user.status === UserStatus.TERMINATED ||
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
        AND: [ACTIVE_USER],
      },
      data: {
        ...CLEAR_RECOVERY,
        password: passwordHash,
        passwordUpdatedAt: new Date(),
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
  // make email lowercase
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
