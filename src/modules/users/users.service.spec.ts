import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ACTIVE_USER,
  NOT_DELETED_USER,
  USER_PROFILE_SELECT,
} from './user-access';
import { ListUsersQuery, UserStatus } from './user-management.dto';
import { UsersService } from './users.service';

describe('User management', () => {
  const admin = { id: 'admin', role: Role.ADMIN };
  const superAdmin = { id: 'super', role: Role.SUPER_ADMIN };
  const member = {
    id: 'member',
    role: Role.USER,
    deletedAt: null,
    deletedBy: null,
  };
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
    prisma.user.findMany.mockResolvedValue([member]);
    prisma.user.count.mockResolvedValue(1);
    prisma.user.update.mockResolvedValue(member);
  });

  it('limits admin listing to members and self, handling legacy missing deletion fields', async () => {
    const result = await service.list(admin, new ListUsersQuery());
    expect(result).toMatchObject({
      total: 1,
      totalPages: 1,
      page: 1,
      limit: 20,
    });
    const where = {
      AND: [{ OR: [{ role: Role.USER }, { id: admin.id }] }, ACTIVE_USER],
    };
    expect(prisma.user.count).toHaveBeenCalledWith({ where });
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where, skip: 0, take: 20 }),
    );
  });

  it('supports search, role and deleted status filters with pagination', async () => {
    await service.list(superAdmin, {
      page: 2,
      limit: 10,
      status: UserStatus.DELETED,
      role: Role.ADMIN,
      search: 'Rafi',
    });
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 10, take: 10 }),
    );
    expect(prisma.user.count).toHaveBeenCalledWith({
      where: {
        AND: [
          {},
          { deletedAt: { not: null } },
          { role: Role.ADMIN },
          {
            OR: ['name', 'email', 'membershipNumber', 'mobileNumber'].map(
              (field) => ({
                [field]: { contains: 'Rafi', mode: 'insensitive' },
              }),
            ),
          },
        ],
      },
    });
  });

  it('selects profile fields without credentials or recovery secrets', async () => {
    await service.get(admin, member.id);
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: member.id },
      select: USER_PROFILE_SELECT,
    });
    for (const key of [
      'password',
      'sessionVersion',
      'resetOtpHash',
      'resetTokenHash',
      'otp',
    ])
      expect(USER_PROFILE_SELECT).not.toHaveProperty(key);
  });

  it('returns 404 for a missing user', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.get(admin, 'missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it.each([Role.ADMIN, Role.SUPER_ADMIN])(
    'prevents an admin reading/updating/deleting another %s',
    async (role) => {
      prisma.user.findUnique.mockResolvedValue({ ...member, role });
      await expect(service.get(admin, member.id)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      await expect(
        service.update(admin, member.id, { name: 'Updated' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.delete(admin, member.id)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(prisma.user.update).not.toHaveBeenCalled();
    },
  );

  it('allows a super admin to update an admin and preserves null clearing', async () => {
    prisma.user.findUnique.mockResolvedValue({ ...member, role: Role.ADMIN });
    await service.update(superAdmin, member.id, {
      name: 'Updated',
      nomineeName: null,
    });
    const args = prisma.user.update.mock.calls[0][0];
    expect(args.where).toEqual({
      id: member.id,
      role: Role.ADMIN,
      AND: [NOT_DELETED_USER],
    });
    expect(args.data).toMatchObject({ name: 'Updated', nomineeName: null });
    expect(args.data).not.toHaveProperty('role');
    expect(args.data).not.toHaveProperty('password');
    expect(args.select).toEqual(USER_PROFILE_SELECT);
  });

  it('allows own profile updates but prevents self-deletion', async () => {
    prisma.user.findUnique.mockResolvedValue({ ...member, ...admin });
    await expect(
      service.update(admin, admin.id, { name: 'Updated' }),
    ).resolves.toBeDefined();
    await expect(service.delete(admin, admin.id)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('protects other super admins and forbids their deletion', async () => {
    prisma.user.findUnique.mockResolvedValue({
      ...member,
      role: Role.SUPER_ADMIN,
    });
    await expect(service.get(superAdmin, member.id)).resolves.toBeDefined();
    await expect(
      service.update(superAdmin, member.id, { name: 'Updated' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.delete(superAdmin, member.id)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('rejects empty changes and edits of deleted users', async () => {
    await expect(service.update(admin, member.id, {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
    prisma.user.findUnique.mockResolvedValue({
      ...member,
      deletedAt: new Date(),
    });
    await expect(
      service.update(admin, member.id, { name: 'Updated' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('soft-deletes atomically, clears recovery credentials and invalidates sessions', async () => {
    await service.delete(admin, member.id);
    const args = prisma.user.update.mock.calls[0][0];
    expect(args.where).toEqual({
      id: member.id,
      role: Role.USER,
      AND: [NOT_DELETED_USER],
    });
    expect(args.data).toMatchObject({
      deletedBy: admin.id,
      resetOtpHash: null,
      resetTokenHash: null,
    });
    expect(args.data.deletedAt).toBeInstanceOf(Date);
    expect(args.data.sessionVersion).toEqual(expect.any(String));
    expect(args.data).not.toHaveProperty('deposits');
    expect(args.data).not.toHaveProperty('membershipNumber');
  });

  it('returns existing deletion details on repeat requests', async () => {
    const deletedAt = new Date();
    prisma.user.findUnique.mockResolvedValue({
      ...member,
      deletedAt,
      deletedBy: admin.id,
    });
    await expect(service.delete(admin, member.id)).resolves.toEqual({
      id: member.id,
      deletedAt,
      deletedBy: admin.id,
    });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('reports a concurrent role/deletion change instead of overwriting it', async () => {
    prisma.user.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('changed', {
        code: 'P2025',
        clientVersion: '6',
      }),
    );
    await expect(service.delete(admin, member.id)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
