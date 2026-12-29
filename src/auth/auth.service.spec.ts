import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, User } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { createHash, createHmac } from 'crypto';
import { AuthService } from './auth.service';
import { MailService } from './mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { UsersRepository } from '../modules/users/users.repository';
import { EnvConfig } from '../config/env.schema';

const secret = 'test-only-secret-for-otp';
const email = 'member@example.com';
const otp = '123456';
const otpHash = createHmac('sha256', secret)
  .update(`password-reset:${email}:${otp}`)
  .digest('hex');

describe('AuthService', () => {
  const repository = {
    findByEmail: jest.fn<Promise<User | null>, [string]>(),
    findById: jest.fn<Promise<User | null>, [string]>(),
    create: jest.fn<Promise<User>, [Prisma.UserCreateInput]>(),
  };
  const prisma = {
    user: {
      updateMany: jest.fn<
        Promise<Prisma.BatchPayload>,
        [Prisma.UserUpdateManyArgs]
      >(),
      update: jest.fn<Promise<User>, [Prisma.UserUpdateArgs]>(),
      findUnique: jest.fn(),
    },
  };
  const mail = { sendPasswordResetOtp: jest.fn(), sendWelcomeEmail: jest.fn() };
  const jwt = { sign: jest.fn().mockReturnValue('access-token') };
  let service: AuthService;
  let user: User;

  beforeAll(async () => {
    user = {
      id: '507f1f77bcf86cd799439011',
      name: 'Member',
      email,
      password: await bcrypt.hash('password123', 4),
      role: 'USER',
      membershipNumber: 'ADG-SH-0001',
      sessionVersion: null,
      resetOtpHash: otpHash,
      resetOtpExpiresAt: new Date(Date.now() + 600000),
      resetOtpAttempts: 0,
      resetRequestWindowAt: null,
      resetRequestCount: null,
    } as User;
    service = new AuthService(
      repository as unknown as UsersRepository,
      jwt as unknown as JwtService,
      prisma as unknown as PrismaService,
      mail as unknown as MailService,
      { get: () => secret } as unknown as ConfigService<EnvConfig, true>,
    );
  });

  beforeEach(() => {
    jest.clearAllMocks();
    repository.findByEmail.mockResolvedValue(user);
    repository.findById.mockResolvedValue(user);
    prisma.user.updateMany.mockResolvedValue({ count: 1 });
    mail.sendPasswordResetOtp.mockResolvedValue(undefined);
    mail.sendWelcomeEmail.mockResolvedValue(undefined);
  });

  it('registers a normalized email and hashes the password', async () => {
    repository.findByEmail.mockResolvedValue(null);
    repository.create.mockResolvedValue(user);
    await expect(
      service.register({
        name: ' Member ',
        email: ' MEMBER@example.com ',
        password: 'password123',
      }),
    ).resolves.toEqual({
      id: user.id,
      name: user.name,
      email,
      membershipNumber: user.membershipNumber,
    });
    const data = repository.create.mock.calls[0][0] as {
      email: string;
      name: string;
      password: string;
    };
    expect(data.email).toBe(email);
    expect(data.name).toBe('Member');
    expect(data.password).not.toBe('password123');
    expect(await bcrypt.compare('password123', data.password)).toBe(true);
    expect(mail.sendWelcomeEmail).toHaveBeenCalledWith(email, user.name);
  });

  it('keeps the created account when welcome delivery fails', async () => {
    repository.findByEmail.mockResolvedValue(null);
    repository.create.mockResolvedValue(user);
    mail.sendWelcomeEmail.mockRejectedValue(new Error('SMTP unavailable'));
    await expect(
      service.register({ name: 'Member', email, password: 'password123' }),
    ).resolves.toHaveProperty('id', user.id);
  });

  it.each([
    { resetLastRequestedAt: new Date() },
    { resetRequestWindowAt: new Date(), resetRequestCount: 5 },
  ])('does not send when account limits apply: %p', async (change) => {
    repository.findByEmail.mockResolvedValue({ ...user, ...change });
    await service.sendOtp(email);
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
    expect(mail.sendPasswordResetOtp).not.toHaveBeenCalled();
  });

  it('starts a new request window when the previous window expired', async () => {
    repository.findByEmail.mockResolvedValue({
      ...user,
      resetRequestWindowAt: new Date(0),
      resetRequestCount: 5,
    });
    await service.sendOtp(email);
    expect(prisma.user.updateMany.mock.calls[0][0].data.resetRequestCount).toBe(
      1,
    );
    expect(mail.sendPasswordResetOtp).toHaveBeenCalledWith(
      email,
      expect.any(String),
      10,
    );
  });

  it('rejects duplicate registration', async () => {
    await expect(
      service.register({ name: 'Member', email, password: 'password123' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('rejects an incorrect password', async () => {
    await expect(
      service.login({ email, password: 'wrong' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(jwt.sign).not.toHaveBeenCalled();
  });

  it('issues a versioned access token without exposing the password', async () => {
    const result = await service.login({ email, password: 'password123' });
    expect(jwt.sign).toHaveBeenCalledWith(
      expect.objectContaining({ sessionVersion: '', id: user.id }),
    );
    expect(result.user).not.toHaveProperty('password');
  });

  it('returns identical login errors for unknown emails and wrong passwords', async () => {
    const wrongPassword = await service
      .login({ email, password: 'wrong' })
      .catch((error: UnauthorizedException) => error.getResponse());
    repository.findByEmail.mockResolvedValue(null);
    const unknownEmail = await service
      .login({ email, password: 'wrong' })
      .catch((error: UnauthorizedException) => error.getResponse());
    expect(unknownEmail).toEqual(wrongPassword);
    expect(unknownEmail).toEqual(
      expect.objectContaining({
        message: 'Invalid email or password',
        statusCode: 401,
      }),
    );
    expect(jwt.sign).not.toHaveBeenCalled();
  });

  it('returns saved nominee and admin fields across profile reads and updates', async () => {
    let stored: Record<string, unknown> = { ...user };
    const project = (select: Prisma.UserSelect | null | undefined) =>
      Object.fromEntries(
        Object.entries(stored).filter(([key]) => select?.[key] === true),
      );
    prisma.user.findUnique.mockImplementation(
      ({ select }: Prisma.UserFindUniqueArgs) =>
        Promise.resolve(project(select)),
    );
    prisma.user.update.mockImplementation((args) => {
      stored = {
        ...stored,
        ...Object.fromEntries(
          Object.entries(args.data).filter(([, value]) => value !== undefined),
        ),
      };
      return Promise.resolve(project(args.select) as unknown as User);
    });
    const fields = {
      nomineeName: 'Nominee',
      purchasedShareCount: 2,
      monthlyInstallmentAmount: 400000,
      membershipNumber: 'ADG-SH-0001',
    };
    expect(
      await service.adminUpdateProfile(user.id, fields, {
        id: 'admin',
        role: 'ADMIN',
      }),
    ).toEqual(expect.objectContaining(fields));
    expect(await service.getMyProfile(user.id)).toEqual(
      expect.objectContaining(fields),
    );
    const cleared = await service.updateProfile(user.id, { nomineeName: null });
    expect(cleared).toEqual(
      expect.objectContaining({ ...fields, nomineeName: null }),
    );
    expect(await service.getMyProfile(user.id)).toEqual(
      expect.objectContaining({ nomineeName: null }),
    );
    for (const field of ['password', 'sessionVersion', 'resetOtpHash']) {
      expect(cleared).not.toHaveProperty(field);
    }
  });

  it('sends a code but persists only its hash', async () => {
    await service.sendOtp(email);
    const sent = mail.sendPasswordResetOtp.mock.calls[0] as [string, string];
    expect(sent[0]).toBe(email);
    expect(sent[1]).toMatch(/^\d{6}$/);
    const input = prisma.user.updateMany.mock.calls[0][0] as {
      data: {
        resetOtpHash: string;
        resetOtpAttempts: number;
        resetRequestCount: number;
      };
    };
    expect(input.data.resetOtpHash).not.toBe(sent[1]);
    expect(input.data.resetRequestCount).toBe(1);
    expect(input.data.resetOtpAttempts).toBe(0);
  });

  it.each([{ deletedAt: new Date() }, { status: 'TERMINATED' as const }])(
    'blocks login and recovery for unavailable accounts: %p',
    async (change) => {
      repository.findByEmail.mockResolvedValue({
        ...user,
        ...change,
      });
      await expect(
        service.login({ email, password: 'password123' }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      await service.sendOtp(email);
      await expect(service.verifyOtp({ email, otp })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      await expect(
        service.resetPassword({
          email,
          resetToken: 'a'.repeat(64),
          newPassword: 'new-password',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(jwt.sign).not.toHaveBeenCalled();
      expect(mail.sendPasswordResetOtp).not.toHaveBeenCalled();
      expect(prisma.user.updateMany).not.toHaveBeenCalled();
    },
  );

  it('returns the same response for absent and cooldown-limited accounts', async () => {
    repository.findByEmail.mockResolvedValue(null);
    const missing = await service.sendOtp(email);
    repository.findByEmail.mockResolvedValue(user);
    prisma.user.updateMany.mockResolvedValue({ count: 0 });
    expect(await service.sendOtp(email)).toEqual(missing);
    expect(mail.sendPasswordResetOtp).not.toHaveBeenCalled();
  });

  it('invalidates an undelivered code without returning SMTP details', async () => {
    mail.sendPasswordResetOtp.mockRejectedValue(
      new Error('private SMTP failure'),
    );
    await expect(service.sendOtp(email)).resolves.toHaveProperty('message');
    expect(prisma.user.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: { resetOtpHash: null, resetOtpExpiresAt: null },
      }),
    );
  });

  it('counts incorrect OTP attempts', async () => {
    await expect(
      service.verifyOtp({ email, otp: '000000' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { resetOtpAttempts: { increment: 1 } } }),
    );
  });

  it.each([
    { resetOtpExpiresAt: new Date(0) },
    { resetOtpAttempts: 5 },
    { resetOtpHash: null },
  ])('rejects expired, exhausted, or consumed codes: %p', async (change) => {
    repository.findByEmail.mockResolvedValue({ ...user, ...change });
    await expect(service.verifyOtp({ email, otp })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });

  it('atomically exchanges the OTP for a hashed reset token', async () => {
    const result = await service.verifyOtp({ email, otp });
    expect(result.resetToken).toMatch(/^[a-f0-9]{64}$/);
    expect(result.expiresInSeconds).toBe(600);
    const saved = prisma.user.updateMany.mock.calls[0][0].data;
    expect(saved.resetOtpHash).toBeNull();
    expect(saved.resetTokenHash).toBe(
      createHash('sha256').update(result.resetToken).digest('hex'),
    );
  });

  it('rejects an OTP already consumed by another request', async () => {
    prisma.user.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.verifyOtp({ email, otp })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('requires the current password for password changes', async () => {
    await expect(
      service.changePassword(user.id, {
        currentPassword: 'wrong',
        newPassword: 'new-password',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });

  it('rejects reuse of the current password', async () => {
    await expect(
      service.changePassword(user.id, {
        currentPassword: 'password123',
        newPassword: 'password123',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rotates sessions and clears recovery state on password change', async () => {
    await service.changePassword(user.id, {
      currentPassword: 'password123',
      newPassword: 'new-password',
    });
    const saved = prisma.user.updateMany.mock.calls[0][0].data;
    expect(saved.sessionVersion).toEqual(expect.any(String));
    expect(saved.resetOtpHash).toBeNull();
    expect(saved.resetTokenHash).toBeNull();
  });

  it('rejects invalid reset tokens', async () => {
    await expect(
      service.resetPassword({
        email,
        resetToken: 'a'.repeat(64),
        newPassword: 'new-password',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });

  it('does not allow profile mass assignment of role, password, or financial fields', async () => {
    await service.updateProfile(user.id, {
      name: 'Updated',
      role: 'ADMIN',
      password: 'bad',
      purchasedShareCount: 100,
    } as never);
    const input = prisma.user.update.mock.calls[0][0] as {
      data: Record<string, unknown>;
      select: Record<string, unknown>;
    };
    expect(input.data).not.toHaveProperty('role');
    expect(input.data).not.toHaveProperty('password');
    expect(input.data).not.toHaveProperty('purchasedShareCount');
    expect(input.select).not.toHaveProperty('resetOtpHash');
    expect(input.select).not.toHaveProperty('password');
  });
});
