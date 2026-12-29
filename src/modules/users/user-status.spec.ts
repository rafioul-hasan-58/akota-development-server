import { ForbiddenException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { UsersService } from './users.service';
import { PrismaService } from '../../prisma/prisma.service';
describe('Account status', () => {
  const admin = { id: 'admin', role: Role.ADMIN };
  const member = { id: 'member', role: Role.USER, status: 'ACTIVE' };
  const prisma = {
    user: { findUnique: jest.fn(), update: jest.fn() },
    otp: { deleteMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const service = new UsersService(prisma as unknown as PrismaService);
  beforeEach(() => {
    jest.resetAllMocks();
    prisma.user.findUnique.mockResolvedValue(member);
    prisma.user.update.mockResolvedValue(member);
    prisma.$transaction.mockImplementation(
      (fn: (tx: Prisma.TransactionClient) => unknown) =>
        fn(prisma as unknown as Prisma.TransactionClient),
    );
  });
  it('terminates and clears recovery in a transaction', async () => {
    await service.updateStatus(admin, member.id, { status: 'TERMINATED' });
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: member.id, role: Role.USER, status: 'ACTIVE' },
        data: { status: 'TERMINATED' },
      }),
    );
    expect(prisma.otp.deleteMany).toHaveBeenCalledWith({
      where: { userId: member.id },
    });
  });
  it('reactivates terminated users', async () => {
    prisma.user.findUnique.mockResolvedValue({
      ...member,
      status: 'TERMINATED',
    });
    await service.updateStatus(admin, member.id, { status: 'ACTIVE' });
    expect(prisma.user.update.mock.calls[0][0].data).toEqual({
      status: 'ACTIVE',
    });
  });
  it('makes same-status requests a no-op', async () => {
    await service.updateStatus(admin, member.id, { status: 'ACTIVE' });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
  it('protects own status', async () => {
    prisma.user.findUnique.mockResolvedValue({ ...member, ...admin });
    await expect(
      service.updateStatus(admin, admin.id, { status: 'TERMINATED' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
