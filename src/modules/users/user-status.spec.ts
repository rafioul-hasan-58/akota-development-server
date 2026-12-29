import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma, Role, UserStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from './users.service';
import { NOT_DELETED_USER } from './user-access';
import {
  ListUsersQuery,
  UserStatus as StatusFilter,
} from './user-management.dto';

describe('User status management', () => {
  const admin = { id: 'admin', role: Role.ADMIN };
  const superAdmin = { id: 'super', role: Role.SUPER_ADMIN };
  const member = { id: 'member', role: Role.USER, deletedAt: null };
  const prisma = {
    user: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn<Promise<unknown>, [Prisma.UserUpdateArgs]>(),
    },
  };
  const service = new UsersService(prisma as unknown as PrismaService);
  beforeEach(() => {
    jest.resetAllMocks();
    prisma.user.findUnique.mockResolvedValue(member);
    prisma.user.update.mockResolvedValue({
      ...member,
      status: UserStatus.TERMINATED,
    });
    prisma.user.findMany.mockResolvedValue([]);
    prisma.user.count.mockResolvedValue(0);
  });
  it('terminates a member, rotates sessions and clears recovery credentials', async () => {
    await service.updateStatus(admin, member.id, { status: 'TERMINATED' });
    const args = prisma.user.update.mock.calls[0][0];
    expect(args.data).toMatchObject({
      status: 'TERMINATED',
      resetOtpHash: null,
      resetTokenHash: null,
    });
    expect(args.data.sessionVersion).toEqual(expect.any(String));
    expect(args.where.AND).toEqual([
      NOT_DELETED_USER,
      {
        OR: [
          { status: 'ACTIVE' },
          { status: null },
          { status: { isSet: false } },
        ],
      },
    ]);
  });
  it('reactivates a terminated account and invalidates its old sessions', async () => {
    prisma.user.findUnique.mockResolvedValue({
      ...member,
      status: 'TERMINATED',
    });
    await service.updateStatus(admin, member.id, { status: 'ACTIVE' });
    expect(prisma.user.update.mock.calls[0][0].data.status).toBe('ACTIVE');
    expect(prisma.user.update.mock.calls[0][0].data.sessionVersion).toEqual(
      expect.any(String),
    );
    expect(prisma.user.update.mock.calls[0][0].where.AND).toEqual([
      NOT_DELETED_USER,
      { status: 'TERMINATED' },
    ]);
  });
  it('normalizes legacy missing status to ACTIVE and makes same-status requests a no-op', async () => {
    await expect(
      service.updateStatus(admin, member.id, { status: 'ACTIVE' }),
    ).resolves.toMatchObject({ status: 'ACTIVE' });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
  it('does not restore deleted users', async () => {
    prisma.user.findUnique.mockResolvedValue({
      ...member,
      deletedAt: new Date(),
    });
    await expect(
      service.updateStatus(admin, member.id, { status: 'ACTIVE' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it('protects self, peer admins and super admins', async () => {
    prisma.user.findUnique.mockResolvedValue({ ...member, ...admin });
    await expect(
      service.updateStatus(admin, admin.id, { status: 'TERMINATED' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    prisma.user.findUnique.mockResolvedValue({ ...member, role: Role.ADMIN });
    await expect(
      service.updateStatus(admin, member.id, { status: 'TERMINATED' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.updateStatus(superAdmin, member.id, { status: 'TERMINATED' }),
    ).resolves.toBeDefined();
    prisma.user.findUnique.mockResolvedValue({
      ...member,
      role: Role.SUPER_ADMIN,
    });
    await expect(
      service.updateStatus(superAdmin, member.id, { status: 'TERMINATED' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('reports concurrent changes as a conflict', async () => {
    prisma.user.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('changed', {
        code: 'P2025',
        clientVersion: '6',
      }),
    );
    await expect(
      service.updateStatus(admin, member.id, { status: 'TERMINATED' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it('filters terminated users separately from deleted users', async () => {
    await service.list(admin, {
      ...new ListUsersQuery(),
      status: StatusFilter.TERMINATED,
    });
    expect(prisma.user.count).toHaveBeenCalledWith({
      where: {
        AND: [
          { OR: [{ role: Role.USER }, { id: admin.id }] },
          { AND: [NOT_DELETED_USER, { status: 'TERMINATED' }] },
        ],
      },
    });
  });
});
