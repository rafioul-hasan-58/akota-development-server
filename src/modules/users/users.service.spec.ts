import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { UsersService } from './users.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ListUsersQuery } from './user-management.dto';
import { USER_PROFILE_SELECT } from './user-access';
describe('User management', () => {
  const admin = { id: 'admin', role: Role.ADMIN };
  const member = { id: 'member', role: Role.USER, status: 'ACTIVE', shares: 1 };
  const prisma = {
    user: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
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
  it('restricts admin listing and paginates', async () => {
    expect(await service.list(admin, new ListUsersQuery())).toMatchObject({
      total: 1,
      page: 1,
      totalPages: 1,
    });
    expect(prisma.user.count).toHaveBeenCalledWith({
      where: {
        AND: [
          { OR: [{ role: Role.USER }, { id: admin.id }] },
          { status: 'ACTIVE' },
        ],
      },
    });
  });
  it('excludes password and OTP from profile responses', () => {
    expect(USER_PROFILE_SELECT).not.toHaveProperty('password');
    expect(USER_PROFILE_SELECT).not.toHaveProperty('otp');
  });
  it('returns missing user errors', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.get(admin, 'missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
  it.each([Role.ADMIN, Role.SUPER_ADMIN])(
    'blocks management of another %s by admin',
    async (role) => {
      prisma.user.findUnique.mockResolvedValue({ ...member, role });
      await expect(
        service.update(admin, member.id, { name: 'Updated' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    },
  );
  it('whitelists renamed fields and allows null clearing', async () => {
    await service.update(admin, member.id, {
      address: null,
      nomineePhone: '+8801712345678',
      shares: 2,
      role: 'ADMIN',
    } as never);
    expect(prisma.user.update.mock.calls[0][0].data).toMatchObject({
      address: null,
      nomineePhone: '+8801712345678',
      shares: 2,
    });
    expect(prisma.user.update.mock.calls[0][0].data).not.toHaveProperty('role');
  });
  it('rejects empty updates', async () => {
    await expect(service.update(admin, member.id, {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
