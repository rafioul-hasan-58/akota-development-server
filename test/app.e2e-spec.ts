import {
  INestApplication,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { randomUUID } from 'crypto';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { MailService } from '../src/auth/mail.service';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter';

type Envelope = { data: Record<string, unknown> };
const data = (response: request.Response) => (response.body as Envelope).data;

describe('Authentication (MongoDB e2e, email mocked)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const email = `akota-e2e-${randomUUID()}@example.com`;
  const sendMail = jest
    .fn<
      ReturnType<MailService['sendPasswordResetOtp']>,
      Parameters<MailService['sendPasswordResetOtp']>
    >()
    .mockResolvedValue(undefined);
  const mail = {
    sendPasswordResetOtp: sendMail,
    sendWelcomeEmail: jest
      .fn<
        ReturnType<MailService['sendWelcomeEmail']>,
        Parameters<MailService['sendWelcomeEmail']>
      >()
      .mockResolvedValue(undefined),
  } satisfies Pick<MailService, 'sendPasswordResetOtp' | 'sendWelcomeEmail'>;
  let userId: string | undefined;
  jest.setTimeout(60000);

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue(mail)
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalFilters(new GlobalExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    prisma = module.get(PrismaService);
    await app.init();
  });

  afterAll(async () => {
    if (prisma) await prisma.user.deleteMany({ where: { email } });
    if (app) await app.close();
  });

  it('validates registration, protects profiles, resets passwords, and invalidates sessions', async () => {
    const server = app.getHttpServer();
    const registered = await request(server)
      .post('/api/v1/auth/register')
      .send({ name: 'E2E Member', email, password: 'original-password' })
      .expect(201);
    userId = data(registered).id as string;
    expect(data(registered).membershipNumber).toMatch(/^ADG-SH-\d{4,}$/);
    expect(data(registered)).not.toHaveProperty('password');
    await request(server)
      .post('/api/v1/auth/register')
      .send({ name: 'E2E Member', email, password: 'original-password' })
      .expect(409);
    await request(server)
      .post('/api/v1/auth/register')
      .send({
        name: 'Member',
        email: 'bad-email',
        password: 'short',
        role: 'ADMIN',
      })
      .expect(400);
    await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: 'incorrect' })
      .expect(401);
    const login = await request(server)
      .post('/api/v1/auth/login')
      .send({ email: email.toUpperCase(), password: 'original-password' })
      .expect(200);
    const token = data(login).accessToken as string;
    const auth = `Bearer ${token}`;
    await request(server).get('/api/v1/auth/me').expect(401);
    const profile = await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', auth)
      .expect(200);
    expect(data(profile)).not.toHaveProperty('password');
    expect(data(profile)).not.toHaveProperty('resetOtpHash');
    await request(server)
      .patch('/api/v1/auth/profile')
      .set('Authorization', auth)
      .send({ role: 'ADMIN', purchasedShareCount: 100 })
      .expect(400);
    await request(server)
      .patch(`/api/v1/auth/users/${userId}/profile`)
      .set('Authorization', auth)
      .send({ purchasedShareCount: 100 })
      .expect(403);
    const updated = await request(server)
      .patch('/api/v1/auth/profile')
      .set('Authorization', auth)
      .send({
        fatherName: 'Father',
        mobileNumber: '+8801712345678',
        nomineeName: 'Nominee',
        nomineeRelationship: 'Sibling',
        nationalIdNumber: '1234567890',
      })
      .expect(200);
    expect(data(updated).fatherName).toBe('Father');
    expect(data(updated).nomineeName).toBe('Nominee');
    const savedProfile = await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', auth)
      .expect(200);
    expect(data(savedProfile).nomineeName).toBe('Nominee');
    await request(server)
      .patch('/api/v1/auth/profile')
      .set('Authorization', auth)
      .send({ name: null })
      .expect(400);
    await request(server)
      .patch('/api/v1/auth/profile')
      .set('Authorization', auth)
      .send({ fatherName: null })
      .expect(200);
    await request(server)
      .post('/api/v1/auth/change-password')
      .set('Authorization', auth)
      .send({ currentPassword: 'incorrect', newPassword: 'changed-password' })
      .expect(401);

    await request(server)
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(200);
    expect(sendMail).toHaveBeenCalledTimes(1);
    const otp = sendMail.mock.calls[0][1];
    await request(server)
      .post('/api/v1/auth/send-otp')
      .send({ email })
      .expect(200);
    expect(sendMail).toHaveBeenCalledTimes(1);
    await request(server)
      .post('/api/v1/auth/verify-otp')
      .send({ email, otp: '000000' })
      .expect(400);
    const verified = await request(server)
      .post('/api/v1/auth/verify-otp')
      .send({ email, otp })
      .expect(200);
    const resetToken = data(verified).resetToken as string;
    await request(server)
      .post('/api/v1/auth/verify-otp')
      .send({ email, otp })
      .expect(400);
    await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${resetToken}`)
      .expect(401);
    await request(server)
      .post('/api/v1/auth/reset-password')
      .send({ email, resetToken, newPassword: 'reset-password' })
      .expect(200);
    await request(server)
      .post('/api/v1/auth/reset-password')
      .send({ email, resetToken, newPassword: 'another-password' })
      .expect(400);
    await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', auth)
      .expect(401);
    await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: 'original-password' })
      .expect(401);
    const afterReset = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: 'reset-password' })
      .expect(200);
    const newAuth = `Bearer ${data(afterReset).accessToken as string}`;
    await request(server)
      .post('/api/v1/auth/change-password')
      .set('Authorization', newAuth)
      .send({
        currentPassword: 'reset-password',
        newPassword: 'changed-password',
      })
      .expect(200);
    await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', newAuth)
      .expect(401);
    const afterChange = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: 'changed-password' })
      .expect(200);
    const latestAuth = `Bearer ${data(afterChange).accessToken as string}`;
    await request(server)
      .post('/api/v1/auth/logout')
      .set('Authorization', latestAuth)
      .expect(200);
    await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', latestAuth)
      .expect(401);
    await request(server).get('/api/v1/health').expect(200);

    // Check account-wide quotas, expiry, and attempt limits in real MongoDB.
    await prisma.user.update({
      where: { id: userId },
      data: {
        resetLastRequestedAt: new Date(0),
        resetRequestWindowAt: new Date(),
        resetRequestCount: 4,
      },
    });
    await request(server)
      .post('/api/v1/auth/send-otp')
      .send({ email })
      .expect(200);
    const quotaOtp = sendMail.mock.calls[1][1];
    await prisma.user.update({
      where: { id: userId },
      data: { resetLastRequestedAt: new Date(0) },
    });
    await request(server)
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(200);
    expect(sendMail).toHaveBeenCalledTimes(2);
    await prisma.user.update({
      where: { id: userId },
      data: { resetOtpExpiresAt: new Date(0) },
    });
    await request(server)
      .post('/api/v1/auth/verify-otp')
      .send({ email, otp: quotaOtp })
      .expect(400);

    await prisma.user.update({
      where: { id: userId },
      data: { resetRequestWindowAt: new Date(0) },
    });
    await request(server)
      .post('/api/v1/auth/send-otp')
      .send({ email })
      .expect(200);
    const lockedOtp = sendMail.mock.calls[2][1];
    for (let attempt = 0; attempt < 5; attempt++) {
      await request(server)
        .post('/api/v1/auth/verify-otp')
        .send({ email, otp: '000000' })
        .expect(400);
    }
    await request(server)
      .post('/api/v1/auth/verify-otp')
      .send({ email, otp: lockedOtp })
      .expect(400);

    await prisma.user.update({
      where: { id: userId },
      data: { resetLastRequestedAt: new Date(0) },
    });
    await request(server)
      .post('/api/v1/auth/send-otp')
      .send({ email })
      .expect(200);
    const concurrentOtp = sendMail.mock.calls[3][1];
    const verifications = await Promise.all(
      [1, 2].map(() =>
        request(server)
          .post('/api/v1/auth/verify-otp')
          .send({ email, otp: concurrentOtp }),
      ),
    );
    expect(verifications.map((response) => response.status).sort()).toEqual([
      200, 400,
    ]);
    const winner = verifications.find((response) => response.status === 200)!;
    const concurrentToken = data(winner).resetToken as string;
    const resets = await Promise.all(
      [1, 2].map(() =>
        request(server).post('/api/v1/auth/reset-password').send({
          email,
          resetToken: concurrentToken,
          newPassword: 'concurrent-password',
        }),
      ),
    );
    expect(resets.map((response) => response.status).sort()).toEqual([
      200, 400,
    ]);

    // Exercise admin-only fields using only this test's temporary account.
    await prisma.user.update({
      where: { id: userId },
      data: { role: 'ADMIN' },
    });
    const adminLogin = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: 'concurrent-password' })
      .expect(200);
    const adminAuth = `Bearer ${data(adminLogin).accessToken as string}`;
    const adminUpdate = await request(server)
      .patch(`/api/v1/auth/users/${userId}/profile`)
      .set('Authorization', adminAuth)
      .send({
        purchasedShareCount: 2,
        monthlyInstallmentAmount: 400000,
      })
      .expect(200);
    expect(data(adminUpdate).purchasedShareCount).toBe(2);
    expect(data(adminUpdate).monthlyInstallmentAmount).toBe(400000);
    expect(data(adminUpdate).membershipNumber).toBe(
      data(registered).membershipNumber,
    );
    expect(data(adminUpdate)).not.toHaveProperty('sessionVersion');
    await request(server)
      .patch(`/api/v1/auth/users/${userId}/profile`)
      .set('Authorization', adminAuth)
      .send({ membershipNumber: 'ADG-SH-9999' })
      .expect(400);
  });
});
