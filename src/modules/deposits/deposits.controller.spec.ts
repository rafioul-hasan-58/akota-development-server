import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import type { App } from 'supertest/types';
import { PrismaService } from '../../prisma/prisma.service';
import { DepositsController } from './deposits.controller';
import { DepositsService } from './deposits.service';

describe('Deposit HTTP authorization', () => {
  let app: INestApplication<App>;
  const userId = '507f1f77bcf86cd799439011';
  const prisma = { user: { findUnique: jest.fn() } };
  const service = {
    overview: jest.fn(),
    create: jest.fn(),
    preview: jest.fn(),
    members: jest.fn(),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [DepositsController],
      providers: [
        { provide: DepositsService, useValue: service },
        { provide: PrismaService, useValue: prisma },
        {
          provide: JwtService,
          useValue: {
            verifyAsync: () =>
              Promise.resolve({ id: userId, sessionVersion: 'session' }),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue({
      id: userId,
      email: 'member@example.com',
      role: 'USER',
      sessionVersion: 'session',
    });
    service.overview.mockResolvedValue({ months: [] });
  });

  it('rejects unauthenticated requests', async () => {
    await request(app.getHttpServer())
      .get('/deposits/me/overview?year=2027')
      .expect(401);
  });
  it('uses the authenticated identity for the member overview', async () => {
    await request(app.getHttpServer())
      .get('/deposits/me/overview?year=2027')
      .set('Authorization', 'Bearer token')
      .expect(200);
    expect(service.overview).toHaveBeenCalledWith(userId, 2027);
  });
  it('rejects member attempts to choose another identity or use admin endpoints', async () => {
    await request(app.getHttpServer())
      .get(`/deposits/me/overview?year=2027&userId=${userId}`)
      .set('Authorization', 'Bearer token')
      .expect(400);
    await request(app.getHttpServer())
      .get(`/deposits/members/${userId}/overview?year=2027`)
      .set('Authorization', 'Bearer token')
      .expect(403);
    await request(app.getHttpServer())
      .post('/deposits')
      .set('Authorization', 'Bearer token')
      .send({})
      .expect(403);
    expect(service.overview).not.toHaveBeenCalled();
    expect(service.create).not.toHaveBeenCalled();
  });
  it.each(['ADMIN', 'SUPER_ADMIN'])(
    'allows %s to read a member overview',
    async (role) => {
      prisma.user.findUnique.mockResolvedValue({
        id: userId,
        email: 'admin@example.com',
        role,
        sessionVersion: 'session',
      });
      await request(app.getHttpServer())
        .get(`/deposits/members/${userId}/overview?year=2027`)
        .set('Authorization', 'Bearer token')
        .expect(200);
    },
  );
  it('rejects invalid years before invoking the service', async () => {
    await request(app.getHttpServer())
      .get('/deposits/me/overview?year=2027.5')
      .set('Authorization', 'Bearer token')
      .expect(400);
    expect(service.overview).not.toHaveBeenCalled();
  });
});
