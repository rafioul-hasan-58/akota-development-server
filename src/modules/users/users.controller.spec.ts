import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import type { App } from 'supertest/types';
import { PrismaService } from '../../prisma/prisma.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

describe('User management HTTP endpoints', () => {
  let app: INestApplication<App>;
  const id = '507f1f77bcf86cd799439011';
  const targetId = '507f1f77bcf86cd799439012';
  const actor = {
    id,
    email: 'admin@example.com',
    role: 'ADMIN',
    sessionVersion: 'session',
  };
  const prisma = { user: { findUnique: jest.fn() } };
  const service = {
    list: jest.fn(),
    get: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        { provide: UsersService, useValue: service },
        { provide: PrismaService, useValue: prisma },
        {
          provide: JwtService,
          useValue: {
            verifyAsync: () =>
              Promise.resolve({ id, sessionVersion: 'session' }),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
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
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue(actor);
    service.list.mockResolvedValue({ items: [] });
    service.get.mockResolvedValue({ id: targetId });
    service.update.mockResolvedValue({ id: targetId });
    service.delete.mockResolvedValue({ id: targetId });
  });
  it.each(['ADMIN', 'SUPER_ADMIN'])(
    'allows %s to list, read, update and delete',
    async (role) => {
      prisma.user.findUnique.mockResolvedValue({ ...actor, role });
      const server = app.getHttpServer();
      await request(server)
        .get('/users?page=2&limit=10&status=ALL')
        .set('Authorization', 'Bearer test')
        .expect(200);
      await request(server)
        .get(`/users/${targetId}`)
        .set('Authorization', 'Bearer test')
        .expect(200);
      await request(server)
        .patch(`/users/${targetId}`)
        .set('Authorization', 'Bearer test')
        .send({ name: 'Updated Member' })
        .expect(200);
      await request(server)
        .delete(`/users/${targetId}`)
        .set('Authorization', 'Bearer test')
        .expect(200);
      expect(service.list).toHaveBeenCalledWith(
        { ...actor, role },
        expect.objectContaining({ page: 2, limit: 10, status: 'ALL' }),
      );
      expect(service.delete).toHaveBeenCalledWith({ ...actor, role }, targetId);
    },
  );
  it('requires authentication and blocks ordinary members on every route', async () => {
    await request(app.getHttpServer()).get('/users').expect(401);
    prisma.user.findUnique.mockResolvedValue({ ...actor, role: 'USER' });
    await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', 'Bearer test')
      .expect(403);
    await request(app.getHttpServer())
      .get(`/users/${targetId}`)
      .set('Authorization', 'Bearer test')
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/users/${targetId}`)
      .set('Authorization', 'Bearer test')
      .send({ name: 'Changed' })
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/users/${targetId}`)
      .set('Authorization', 'Bearer test')
      .expect(403);
  });
  it('blocks a soft-deleted admin despite a matching session version', async () => {
    prisma.user.findUnique.mockResolvedValue({
      ...actor,
      deletedAt: new Date(),
    });
    await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', 'Bearer test')
      .expect(401);
    expect(service.list).not.toHaveBeenCalled();
  });
  it.each(['role', 'password', 'email', 'membershipNumber', 'deletedAt'])(
    'rejects edits to %s',
    async (field) => {
      await request(app.getHttpServer())
        .patch(`/users/${targetId}`)
        .set('Authorization', 'Bearer test')
        .send({ [field]: 'changed' })
        .expect(400);
      expect(service.update).not.toHaveBeenCalled();
    },
  );
  it('validates IDs and pagination before calling the service', async () => {
    await request(app.getHttpServer())
      .get('/users/bad-id')
      .set('Authorization', 'Bearer test')
      .expect(400);
    await request(app.getHttpServer())
      .get('/users?limit=101')
      .set('Authorization', 'Bearer test')
      .expect(400);
    await request(app.getHttpServer())
      .get('/users?status=INVALID')
      .set('Authorization', 'Bearer test')
      .expect(400);
    expect(service.list).not.toHaveBeenCalled();
    expect(service.get).not.toHaveBeenCalled();
  });
});
