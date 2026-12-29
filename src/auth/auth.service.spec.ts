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
import { credentialTag } from './credential-tag';

describe('Authentication with the simplified schema', () => {
  const email = 'member@example.com';
  const secret = 'test-only-secret';
  const otp = '123456';
  const hash = createHmac('sha256', secret)
    .update(`password-reset:${email}:${otp}`)
    .digest('hex');
  const repository = {
    findByEmail: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
  };
  const prisma = {
    user: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    otp: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    $transaction: jest.fn(),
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
      status: 'ACTIVE',
      membershipNumber: 'ADG-SH-0001',
      shares: 1,
      mobileNumber: null,
      fatherName: null,
      motherName: null,
      address: null,
      occupation: null,
      nationalIdNumber: null,
      nomineeName: null,
      nomineePhone: null,
      createdAt: new Date(),
    };
    service = new AuthService(
      repository as unknown as UsersRepository,
      jwt as unknown as JwtService,
      prisma as unknown as PrismaService,
      mail as unknown as MailService,
      { get: () => secret } as unknown as ConfigService<EnvConfig, true>,
    );
  });
  beforeEach(() => {
    jest.resetAllMocks();
    repository.findByEmail.mockResolvedValue(user);
    repository.findById.mockResolvedValue(user);
    repository.create.mockResolvedValue(user);
    prisma.user.updateMany.mockResolvedValue({ count: 1 });
    prisma.otp.updateMany.mockResolvedValue({ count: 1 });
    prisma.otp.deleteMany.mockResolvedValue({ count: 1 });
    prisma.otp.findUnique.mockResolvedValue({
      id: 'otp-id',
      userId: user.id,
      otpCode: `otp:0:${hash}`,
      expiresAt: new Date(Date.now() + 600000),
    });
    prisma.$transaction.mockImplementation(
      (fn: (tx: Prisma.TransactionClient) => unknown) =>
        fn(prisma as unknown as Prisma.TransactionClient),
    );
    jwt.sign.mockReturnValue('access-token');
  });
  it('registers normalized emails, hashes passwords and sends welcome email', async () => {
    repository.findByEmail.mockResolvedValue(null);
    await expect(
      service.register({
        name: ' Member ',
        email: ' MEMBER@example.com ',
        password: 'password123',
      }),
    ).resolves.toMatchObject({
      id: user.id,
      membershipNumber: user.membershipNumber,
    });
    const saved = repository.create.mock.calls[0][0];
    expect(saved.email).toBe(email);
    expect(saved.name).toBe('Member');
    expect(await bcrypt.compare('password123', saved.password)).toBe(true);
    expect(mail.sendWelcomeEmail).toHaveBeenCalledWith(email, 'Member');
  });
  it('keeps registration when email delivery fails', async () => {
    repository.findByEmail.mockResolvedValue(null);
    mail.sendWelcomeEmail.mockRejectedValue(new Error('SMTP'));
    await expect(
      service.register({ name: 'Member', email, password: 'password123' }),
    ).resolves.toHaveProperty('id');
  });
  it('rejects duplicate registration', async () => {
    await expect(
      service.register({ name: 'Member', email, password: 'password123' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it('authenticates and binds the token to the password without exposing it', async () => {
    const result = await service.login({ email, password: 'password123' });
    expect(jwt.sign).toHaveBeenCalledWith(
      expect.objectContaining({
        id: user.id,
        credential: credentialTag(user.password, secret),
      }),
    );
    expect(result.user).not.toHaveProperty('password');
  });
  it('returns the same error for wrong passwords and absent users', async () => {
    const wrong = await service
      .login({ email, password: 'wrong' })
      .catch((e: UnauthorizedException) => e.getResponse());
    repository.findByEmail.mockResolvedValue(null);
    const missing = await service
      .login({ email, password: 'wrong' })
      .catch((e: UnauthorizedException) => e.getResponse());
    expect(wrong).toEqual(missing);
    expect(jwt.sign).not.toHaveBeenCalled();
  });
  it('blocks terminated accounts for login and recovery', async () => {
    repository.findByEmail.mockResolvedValue({ ...user, status: 'TERMINATED' });
    await expect(
      service.login({ email, password: 'password123' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await service.sendOtp(email);
    expect(mail.sendPasswordResetOtp).not.toHaveBeenCalled();
    await expect(service.verifyOtp({ email, otp })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
  it('keeps unknown-account and cooldown responses identical', async () => {
    repository.findByEmail.mockResolvedValue(null);
    const missing = await service.sendOtp(email);
    repository.findByEmail.mockResolvedValue(user);
    expect(await service.sendOtp(email)).toEqual(missing);
    expect(mail.sendPasswordResetOtp).not.toHaveBeenCalled();
  });
  it('stores only a keyed OTP hash in Otp', async () => {
    prisma.otp.findUnique.mockResolvedValue(null);
    await service.sendOtp(email);
    const sent = mail.sendPasswordResetOtp.mock.calls[0][1];
    expect(sent).toMatch(/^\d{6}$/);
    expect(prisma.otp.upsert.mock.calls[0][0].create.otpCode).toMatch(
      /^otp:0:[a-f0-9]{64}$/,
    );
    expect(prisma.otp.upsert.mock.calls[0][0].create.otpCode).not.toContain(
      `:${sent}`,
    );
  });
  it('removes an undelivered OTP without exposing mail failures', async () => {
    prisma.otp.findUnique.mockResolvedValue(null);
    mail.sendPasswordResetOtp.mockRejectedValue(new Error('private'));
    await expect(service.sendOtp(email)).resolves.toHaveProperty('message');
    expect(prisma.otp.deleteMany).toHaveBeenCalled();
  });
  it('claims attempts before comparing codes', async () => {
    await expect(
      service.verifyOtp({ email, otp: '000000' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.otp.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { otpCode: `otp:1:${hash}` } }),
    );
  });
  it.each(['otp:5:', 'reset:'])(
    'rejects exhausted or consumed state %s',
    async (prefix) => {
      prisma.otp.findUnique.mockResolvedValue({
        otpCode: prefix + hash,
        expiresAt: new Date(Date.now() + 60000),
      });
      await expect(service.verifyOtp({ email, otp })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(prisma.otp.updateMany).not.toHaveBeenCalled();
    },
  );
  it('rejects expired codes', async () => {
    prisma.otp.findUnique.mockResolvedValue({
      otpCode: `otp:0:${hash}`,
      expiresAt: new Date(0),
    });
    await expect(service.verifyOtp({ email, otp })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
  it('exchanges a code for a hashed single-use reset token', async () => {
    const result = await service.verifyOtp({ email, otp });
    expect(result.resetToken).toMatch(/^[a-f0-9]{64}$/);
    expect(prisma.otp.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          otpCode: `reset:${createHash('sha256').update(result.resetToken).digest('hex')}`,
        }),
      }),
    );
  });
  it('rejects an attempt concurrently claimed by another request', async () => {
    prisma.otp.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.verifyOtp({ email, otp })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
  it('consumes reset tokens and updates passwords in one transaction', async () => {
    const resetToken = 'a'.repeat(64);
    prisma.otp.findUnique.mockResolvedValue({
      id: 'otp-id',
      otpCode: `reset:${createHash('sha256').update(resetToken).digest('hex')}`,
      expiresAt: new Date(Date.now() + 60000),
    });
    await service.resetPassword({
      email,
      resetToken,
      newPassword: 'new-password',
    });
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(prisma.otp.deleteMany).toHaveBeenCalled();
    expect(
      await bcrypt.compare(
        'new-password',
        prisma.user.updateMany.mock.calls[0][0].data.password,
      ),
    ).toBe(true);
  });
  it('does not change password if a reset token was already consumed', async () => {
    const resetToken = 'a'.repeat(64);
    prisma.otp.findUnique.mockResolvedValue({
      id: 'otp-id',
      otpCode: `reset:${createHash('sha256').update(resetToken).digest('hex')}`,
      expiresAt: new Date(Date.now() + 60000),
    });
    prisma.otp.deleteMany.mockResolvedValue({ count: 0 });
    await expect(
      service.resetPassword({ email, resetToken, newPassword: 'new-password' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });
  it('requires the current password and disallows reuse', async () => {
    await expect(
      service.changePassword(user.id, {
        currentPassword: 'wrong',
        newPassword: 'new-password',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      service.changePassword(user.id, {
        currentPassword: 'password123',
        newPassword: 'password123',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('changes password and clears recovery state', async () => {
    await service.changePassword(user.id, {
      currentPassword: 'password123',
      newPassword: 'new-password',
    });
    const password = prisma.user.updateMany.mock.calls[0][0].data.password;
    expect(credentialTag(password, secret)).not.toBe(
      credentialTag(user.password, secret),
    );
    expect(prisma.otp.deleteMany).toHaveBeenCalledWith({
      where: { userId: user.id },
    });
  });
  it('whitelists member updates', async () => {
    await service.updateProfile(user.id, {
      address: 'Dhaka',
      nomineePhone: null,
      shares: 99,
      role: 'ADMIN',
    } as never);
    const { data, select } = prisma.user.update.mock.calls[0][0];
    expect(data).toMatchObject({ address: 'Dhaka', nomineePhone: null });
    expect(data).not.toHaveProperty('shares');
    expect(data).not.toHaveProperty('role');
    expect(select).not.toHaveProperty('password');
  });
});
