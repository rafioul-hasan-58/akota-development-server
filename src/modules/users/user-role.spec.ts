import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { UsersService } from './users.service';
import { PrismaService } from '../../prisma/prisma.service';
import { EditableUserRole } from './user-management.dto';

describe('User role updates', () => {
  const actor = { id: 'super', role: Role.SUPER_ADMIN };
  const member = { id: 'member', role: Role.USER, status: 'ACTIVE' };
  const prisma = { user: { findUnique: jest.fn(), update: jest.fn() } };
  const service = new UsersService(prisma as unknown as PrismaService);
  beforeEach(() => {
    jest.resetAllMocks();
    prisma.user.findUnique.mockResolvedValue(member);
    prisma.user.update.mockResolvedValue({ ...member, role: Role.ADMIN });
  });
  it('promotes a user with a conditional role update', async () => {
    await service.updateRole(actor, member.id, {
      role: EditableUserRole.ADMIN,
    });
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: member.id, role: Role.USER },
        data: { role: Role.ADMIN },
      }),
    );
  });
  it('demotes an admin without changing other profile fields', async () => {
    prisma.user.findUnique.mockResolvedValue({ ...member, role: Role.ADMIN });
    await service.updateRole(actor, member.id, { role: EditableUserRole.USER });
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: member.id, role: Role.ADMIN },
        data: { role: Role.USER },
      }),
    );
  });
  it.each([Role.ADMIN, Role.USER])('rejects %s actors', async (role) => {
    await expect(
      service.updateRole({ ...actor, role }, member.id, {
        role: EditableUserRole.ADMIN,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
  it('protects self and other super admins', async () => {
    await expect(
      service.updateRole(actor, actor.id, { role: EditableUserRole.USER }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    prisma.user.findUnique.mockResolvedValue({
      ...member,
      role: Role.SUPER_ADMIN,
    });
    await expect(
      service.updateRole(actor, member.id, { role: EditableUserRole.USER }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
  it('rejects super admin promotion and skips unchanged roles', async () => {
    await expect(
      service.updateRole(actor, member.id, {
        role: Role.SUPER_ADMIN as EditableUserRole,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await service.updateRole(actor, member.id, { role: EditableUserRole.USER });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
  it('returns conflict when the target role changes concurrently', async () => {
    prisma.user.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('changed', {
        code: 'P2025',
        clientVersion: '6',
      }),
    );
    await expect(
      service.updateRole(actor, member.id, { role: EditableUserRole.ADMIN }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
