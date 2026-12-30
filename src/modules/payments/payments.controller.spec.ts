import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PrismaService } from '../../prisma/prisma.service';
import { credentialTag } from '../../auth/credential-tag';
import { TransformInterceptor } from '../../common/interceptors/transform.interceptor';

describe('Payment HTTP access and validation', () => {
  let app: INestApplication<App>;
  const id = '507f1f77bcf86cd799439011';
  const secret = 'test-secret';
  const jwt = new JwtService({ secret });
  const token = jwt.sign({ id, credential: credentialTag('hash', secret) });
  const service = {
    recent: jest.fn(),
    overview: jest.fn(),
    preview: jest.fn(),
    create: jest.fn(),
    delete: jest.fn(),
  };
  const prisma = { user: { findUnique: jest.fn() } };
  const dto = {
    userId: id,
    year: 2026,
    months: [1, 2],
    method: 'CASH',
    paidOn: '2026-01-01T12:00:00+06:00',
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PaymentsController],
      providers: [
        { provide: PaymentsService, useValue: service },
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: jwt },
        { provide: ConfigService, useValue: { get: () => secret } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => {
    jest.resetAllMocks();
    prisma.user.findUnique.mockResolvedValue({
      id,
      role: 'ADMIN',
      status: 'ACTIVE',
      password: 'hash',
    });
    service.create.mockResolvedValue({ payments: [], total: 0 });
  });
  it('requires a real signed bearer token', async () => {
    await request(app.getHttpServer())
      .get('/payments/me?year=2026')
      .expect(401);
    await request(app.getHttpServer())
      .get('/payments/me?year=2026')
      .set('Authorization', 'Bearer bad')
      .expect(401);
  });
  it.each(['ADMIN', 'SUPER_ADMIN'])(
    'permits %s cashier writes',
    async (role) => {
      prisma.user.findUnique.mockResolvedValue({
        id,
        role,
        status: 'ACTIVE',
        password: 'hash',
      });
      await request(app.getHttpServer())
        .post('/payments')
        .set('Authorization', `Bearer ${token}`)
        .send({ ...dto, fine: 0, method: 'NOGOD' })
        .expect(201);
      expect(service.create).toHaveBeenCalled();
    },
  );
  it('rejects ordinary members on every cashier mutation', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id,
      role: 'USER',
      status: 'ACTIVE',
      password: 'hash',
    });
    for (const route of ['/payments', '/payments/preview'])
      await request(app.getHttpServer())
        .post(route)
        .set('Authorization', `Bearer ${token}`)
        .send(dto)
        .expect(403);
    await request(app.getHttpServer())
      .delete(`/payments/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });
  it.each([
    { months: [] },
    { months: [1, 1] },
    { months: [0] },
    { months: [13] },
    { months: [1.5] },
    { months: ['1'] },
    { year: 1 },
    { year: null },
    { userId: 'invalid' },
    { paidOn: 'invalid' },
    { paidOn: '2026-02-30' },
    { method: 'CARD' },
    { fine: null },
    { fine: -1 },
    { fine: 0.5 },
    { receivedBy: id },

    { shares: 2 },
    { shares: 0 },
    { shares: -1 },
    { shares: 1.5 },
    { shares: null },
    { amount: 1 },
  ])('rejects invalid payment %p', async (patch) => {
    await request(app.getHttpServer())
      .post('/payments')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...dto, ...patch })
      .expect(400);
    expect(service.create).not.toHaveBeenCalled();
  });
  it('validates year and payment IDs', async () => {
    await request(app.getHttpServer())
      .get('/payments/me?year=oops')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    await request(app.getHttpServer())
      .delete('/payments/invalid')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
  });

  it.each(['ADMIN', 'SUPER_ADMIN'])(
    'allows %s to read recent deposits with defaults and envelope',
    async (role) => {
      prisma.user.findUnique.mockResolvedValue({
        id,
        role,
        status: 'ACTIVE',
        password: 'hash',
      });
      const data = { items: [], total: 0, page: 1, limit: 20, totalPages: 0 };
      service.recent.mockResolvedValue(data);
      const response = await request(app.getHttpServer())
        .get('/payments/recent')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(response.body).toMatchObject({
        success: true,
        statusCode: 200,
        data,
      });
      expect((response.body as { timestamp: unknown }).timestamp).toEqual(
        expect.any(String),
      );
      expect(service.recent).toHaveBeenCalledWith(
        expect.objectContaining({ id, role }),
        { page: 1, limit: 20 },
      );
    },
  );

  it('rejects unauthenticated and USER recent-deposit requests', async () => {
    await request(app.getHttpServer()).get('/payments/recent').expect(401);
    prisma.user.findUnique.mockResolvedValue({
      id,
      role: 'USER',
      status: 'ACTIVE',
      password: 'hash',
    });
    await request(app.getHttpServer())
      .get('/payments/recent')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(service.recent).not.toHaveBeenCalled();
  });

  it('transforms year, page and the maximum limit', async () => {
    await request(app.getHttpServer())
      .get('/payments/recent?year=2027&page=2&limit=100')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(service.recent).toHaveBeenCalledWith(expect.anything(), {
      year: 2027,
      page: 2,
      limit: 100,
    });
  });

  it.each([
    'year=1899',
    'year=10000',
    'year=oops',
    'year=',
    'year=2027.5',
    'page=0',
    'page=-1',
    'page=1.5',
    'page=oops',
    'page=',
    'page=2147483648',
    'limit=0',
    'limit=101',
    'limit=-1',
    'limit=1.5',
    'limit=oops',
    'limit=',
    'year=2026&year=2027',
    'page=1&page=2',
    'extra=1',
  ])('rejects invalid recent query %s', async (query) => {
    await request(app.getHttpServer())
      .get(`/payments/recent?${query}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    expect(service.recent).not.toHaveBeenCalled();
  });
});
