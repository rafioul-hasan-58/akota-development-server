import {
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AuthGuard } from './auth.guard';
import { PrismaService } from '../../prisma/prisma.service';

describe('AuthGuard', () => {
  const jwt = { verifyAsync: jest.fn() };
  const prisma = { user: { findUnique: jest.fn() } };
  const reflector = { getAllAndOverride: jest.fn() };
  const request: { headers: { authorization?: string }; user?: unknown } = {
    headers: {},
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: jest.fn(),
    getClass: jest.fn(),
  } as unknown as ExecutionContext;
  const guard = new AuthGuard(
    jwt as unknown as JwtService,
    reflector as unknown as Reflector,
    prisma as unknown as PrismaService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    request.headers.authorization = 'Bearer access-token';
    delete request.user;
    jwt.verifyAsync.mockResolvedValue({
      id: '507f1f77bcf86cd799439011',
      role: 'ADMIN',
      sessionVersion: 'current',
    });
    prisma.user.findUnique.mockResolvedValue({
      id: '507f1f77bcf86cd799439011',
      email: 'member@example.com',
      role: 'USER',
      sessionVersion: 'current',
    });
    reflector.getAllAndOverride.mockReturnValue(undefined);
  });

  it('rejects a missing bearer token', async () => {
    delete request.headers.authorization;
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects terminated accounts with a matching session version', async () => {
    prisma.user.findUnique.mockResolvedValue({
      sessionVersion: 'current',
      status: 'TERMINATED',
    });
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects invalidated sessions', async () => {
    prisma.user.findUnique.mockResolvedValue({ sessionVersion: 'rotated' });
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects deleted users', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects soft-deleted users even with a matching session', async () => {
    prisma.user.findUnique.mockResolvedValue({
      sessionVersion: 'current',
      deletedAt: new Date(),
    });
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('uses the current database role instead of an old token role', async () => {
    reflector.getAllAndOverride.mockReturnValue(['ADMIN']);
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('attaches the current authenticated user', async () => {
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual(
      expect.objectContaining({ role: 'USER', sessionVersion: 'current' }),
    );
  });
});
