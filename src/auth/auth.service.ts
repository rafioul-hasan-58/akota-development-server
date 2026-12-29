import { credentialTag } from './credential-tag';
import { personalFields } from './profile-fields';
import { USER_PROFILE_SELECT } from '../modules/users/user-access';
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
  assertUserAccess,
  UserActor,
} from '../modules/users/user-access';
import {
  OTP_TTL_MS,
  OTP_TTL_MINUTES,
  RESET_RESEND_COOLDOWN_MS,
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

    if (!user || user.status === UserStatus.TERMINATED || !isPasswordMatches) {
      throw new UnauthorizedException('Invalid email or password');
    }
    const accessToken = this.jwtService.sign({
      id: user.id,
      email: user.email,
      role: user.role,
      credential: credentialTag(
        user.password,
        this.config.get('JWT_ACCESS_SECRET', { infer: true }),
      ),
    });
    return {
      accessToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    };
  }

  logout() {
    return { message: 'Signed out. Remove the access token from this device.' };
  }

  async getMyProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: USER_PROFILE_SELECT,
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }
  async updateProfile(userId: string, payload: UpdateProfileDto) {
    return this.prisma.user.update({
      where: { id: userId },
      data: personalFields(payload),
      select: USER_PROFILE_SELECT,
    });
  }
  async adminUpdateProfile(
    userId: string,
    payload: AdminUpdateProfileDto,
    actor: UserActor,
  ) {
    const user = await this.usersRepository.findById(userId);
    if (!user) throw new NotFoundException('User not found');
    assertUserAccess(actor, user, true);
    return this.prisma.user.update({
      where: { id: userId, role: user.role },
      data: { ...personalFields(payload), shares: payload.shares },
      select: USER_PROFILE_SELECT,
    });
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
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: { id: userId, password: user.password, ...ACTIVE_USER },
        data: { password: hashedPassword },
      });
      if (changed.count !== 1)
        throw new BadRequestException('Password changed. Please try again.');
      await tx.otp.deleteMany({ where: { userId } });
    });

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
    if (!user || user.status !== UserStatus.ACTIVE) return response;
    const now = new Date();
    const otp = randomInt(100000, 1000000).toString();
    const otpCode = `otp:0:${this.hashOtp(email, otp)}`;
    try {
      const claimed = await this.prisma.$transaction(async (tx) => {
        const existing = await tx.otp.findUnique({
          where: { userId: user.id },
        });
        if (
          existing &&
          existing.expiresAt.getTime() - OTP_TTL_MS + RESET_RESEND_COOLDOWN_MS >
            now.getTime()
        )
          return false;
        await tx.otp.upsert({
          where: { userId: user.id },
          create: {
            userId: user.id,
            otpCode,
            expiresAt: new Date(now.getTime() + OTP_TTL_MS),
          },
          update: { otpCode, expiresAt: new Date(now.getTime() + OTP_TTL_MS) },
        });
        return true;
      });
      if (!claimed) return response;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2034'].includes(error.code)
      )
        return response;
      throw error;
    }
    try {
      await this.mail.sendPasswordResetOtp(email, otp, OTP_TTL_MINUTES);
    } catch {
      this.logger.warn('Password reset email delivery failed');
      await this.prisma.otp.deleteMany({ where: { userId: user.id, otpCode } });
    }
    return response;
  }

  async verifyOtp(payload: VerifyOtpDto) {
    const email = this.normalizeEmail(payload.email);
    const user = await this.usersRepository.findByEmail(email);
    if (!user || user.status !== UserStatus.ACTIVE) throw this.invalidOtp();
    const record = await this.prisma.otp.findUnique({
      where: { userId: user.id },
    });
    const match = /^otp:([0-4]):([a-f0-9]{64})$/.exec(record?.otpCode ?? '');
    if (!record || record.expiresAt <= new Date() || !match)
      throw this.invalidOtp();
    // Claim an attempt before checking the code; concurrent requests cannot
    // reuse the same attempt budget or consume the same valid code twice.
    const claimedCode = `otp:${Number(match[1]) + 1}:${match[2]}`;
    const claimed = await this.prisma.otp.updateMany({
      where: {
        id: record.id,
        otpCode: record.otpCode,
        expiresAt: { gt: new Date() },
      },
      data: { otpCode: claimedCode },
    });
    if (
      claimed.count !== 1 ||
      !this.equalHash(match[2], this.hashOtp(email, payload.otp))
    )
      throw this.invalidOtp();
    const resetToken = randomBytes(32).toString('hex');
    const verified = await this.prisma.otp.updateMany({
      where: {
        id: record.id,
        otpCode: claimedCode,
        expiresAt: { gt: new Date() },
      },
      data: {
        otpCode: `reset:${this.hashToken(resetToken)}`,
        expiresAt: new Date(Date.now() + OTP_TTL_MS),
      },
    });
    if (verified.count !== 1) throw this.invalidOtp();
    return { resetToken, expiresInSeconds: OTP_TTL_MS / 1000 };
  }

  async resetPassword(payload: ResetPasswordDto) {
    const email = this.normalizeEmail(payload.email);
    const user = await this.usersRepository.findByEmail(email);
    if (!user || user.status !== UserStatus.ACTIVE)
      throw new BadRequestException('Invalid or expired reset token');
    const record = await this.prisma.otp.findUnique({
      where: { userId: user.id },
    });
    const code = `reset:${this.hashToken(payload.resetToken)}`;
    if (!record || record.expiresAt <= new Date() || record.otpCode !== code)
      throw new BadRequestException('Invalid or expired reset token');
    if (await bcrypt.compare(payload.newPassword, user.password))
      throw new BadRequestException(
        'New password must differ from the current password',
      );
    const password = await bcrypt.hash(payload.newPassword, 12);
    try {
      await this.prisma.$transaction(async (tx) => {
        const consumed = await tx.otp.deleteMany({
          where: {
            id: record.id,
            otpCode: code,
            expiresAt: { gt: new Date() },
          },
        });
        if (consumed.count !== 1)
          throw new BadRequestException('Invalid or expired reset token');
        const changed = await tx.user.updateMany({
          where: { id: user.id, password: user.password, ...ACTIVE_USER },
          data: { password },
        });
        if (changed.count !== 1)
          throw new BadRequestException('Invalid or expired reset token');
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2034'
      )
        throw new BadRequestException('Invalid or expired reset token');
      throw error;
    }
    return {
      message:
        'Password reset successfully. Please sign in with your new password.',
    };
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
