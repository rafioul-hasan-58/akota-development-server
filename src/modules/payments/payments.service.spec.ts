import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { PaymentMethod, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PaymentsService } from './payments.service';
import { calculateFine, monthlyDeadline } from './payment-calculation';

describe('Payment accounting', () => {
  const admin = { id: '507f1f77bcf86cd799439010', role: Role.ADMIN };
  const member = {
    id: '507f1f77bcf86cd799439011',
    role: Role.USER,
    status: 'ACTIVE',
    shares: 2,
  };
  const dto = {
    userId: member.id,
    year: 2026,
    months: [2, 1],
    method: PaymentMethod.CASH,
    paidOn: '2026-01-01T00:00:00+06:00',
  };
  const prisma = {
    user: { findUnique: jest.fn() },
    payment: { findMany: jest.fn(), aggregate: jest.fn(), create: jest.fn(), delete: jest.fn() },
    $transaction: jest.fn(),
  };
  const service = new PaymentsService(prisma as unknown as PrismaService);
  beforeEach(() => {
    jest.resetAllMocks();
    prisma.user.findUnique.mockResolvedValue(member);
    prisma.payment.findMany.mockResolvedValue([]);
    prisma.payment.aggregate.mockResolvedValue({ _sum: { amount: null } });
    prisma.payment.create.mockImplementation(({ data }) =>
      Promise.resolve({ id: String(data.month), ...data }),
    );
    prisma.$transaction.mockImplementation(
      (fn: (tx: Prisma.TransactionClient) => unknown) =>
        fn(prisma as unknown as Prisma.TransactionClient),
    );
  });
  it('returns all twelve months, including an empty year', async () => {
    const result = await service.overview(member, member.id, 2026);
    expect(result.months).toHaveLength(12);
    expect(result.totalFund).toBe(0);
    expect(result.months.map((m) => m.month)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
    expect(result.months.every((m) => !m.paid && m.payment === null)).toBe(
      true,
    );
  });
  it('marks paid months and totals historical snapshots', async () => {
    prisma.payment.aggregate.mockResolvedValue({ _sum: { amount: 6000 } });
    prisma.payment.findMany.mockResolvedValue([
      { month: 2, amount: 2000, fine: 200, shares: 1 },
    ]);
    const result = await service.overview(member, member.id, 2026);
    expect(result.months[1].paid).toBe(true);
    expect(result.totalAmount).toBe(2000);
    expect(result.totalFine).toBe(200);
    expect(result.totalDeposits).toBe(6000);
    expect(result.monthlyAmount).toBe(4000);
    expect(prisma.payment.aggregate).toHaveBeenCalledWith({
      where: { userId: member.id }, _sum: { amount: true },
    });
  });
  it('prevents members reading another member or writing payments', async () => {
    await expect(
      service.overview(member, 'other', 2026),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.create(member, dto)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.delete(member, 'payment')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
  it('returns all users principal across all years independently of member totals', async () => {
    prisma.payment.aggregate.mockImplementation(({ where }) =>
      Promise.resolve({ _sum: { amount: where ? 6000 : 24000 } }),
    );
    const result = await service.overview(member, member.id, 2026);
    expect(result.totalAmount).toBe(0);
    expect(result.totalDeposits).toBe(6000);
    expect(result.totalFund).toBe(24000);
    // No member, year, role or status restriction; fines are not summed.
    expect(prisma.payment.aggregate).toHaveBeenCalledWith({
      _sum: { amount: true },
    });
  });
  it.each([Role.USER, Role.ADMIN, Role.SUPER_ADMIN])(
    'accepts active %s recipients for preview and save',
    async (role) => {
      prisma.user.findUnique.mockResolvedValue({ ...member, role });
      expect((await service.preview(admin, dto)).total).toBe(8000);
      const result = await service.create(admin, dto);
      expect(result.payments).toHaveLength(2);
      expect(result.payments[0]).toMatchObject({ userId: member.id, receivedBy: admin.id });
    },
  );
  it.each([Role.USER, Role.ADMIN, Role.SUPER_ADMIN])(
    'rejects inactive %s recipients',
    async (role) => {
      prisma.user.findUnique.mockResolvedValue({ ...member, role, status: 'TERMINATED' });
      await expect(service.preview(admin, dto)).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.create(admin, dto)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.payment.create).not.toHaveBeenCalled();
    },
  );
  it('previews BDT amounts without writes', async () => {
    expect((await service.preview(admin, dto)).total).toBe(8000);
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });
  it('uses current shares and authenticated cashier for every row', async () => {
    const result = await service.create(admin, dto);
    expect(result.total).toBe(8000);
    expect(result.payments.map((p) => p.month)).toEqual([1, 2]);
    for (const payment of result.payments)
      expect(payment).toMatchObject({
        shares: 2,
        amount: 4000,
        fine: 0,
        receivedBy: admin.id,
      });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
  it('rejects the whole batch before writes if one month is paid', async () => {
    prisma.payment.findMany.mockResolvedValue([{ month: 2 }]);
    await expect(service.create(admin, dto)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });
  it.each(['P2002', 'P2034'])(
    'rolls back a mid-batch %s error',
    async (code) => {
      const persisted: unknown[] = [];
      prisma.payment.create
        .mockImplementationOnce(({ data }) => {
          persisted.push(data);
          return Promise.resolve(data);
        })
        .mockRejectedValueOnce(
          new Prisma.PrismaClientKnownRequestError('collision', {
            code,
            clientVersion: '6',
          }),
        );
      prisma.$transaction.mockImplementation(
        async (fn: (tx: Prisma.TransactionClient) => unknown) => {
          const snapshot = [...persisted];
          try {
            return await fn(prisma as unknown as Prisma.TransactionClient);
          } catch (e) {
            persisted.splice(0, persisted.length, ...snapshot);
            throw e;
          }
        },
      );
      await expect(service.create(admin, dto)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(persisted).toEqual([]);
    },
  );
  it('calculates late fine or honors an explicit override including zero', async () => {
    const late = { ...dto, paidOn: '2026-03-01T00:00:00+06:00' };
    expect((await service.preview(admin, late)).total).toBe(8800);
    expect((await service.preview(admin, { ...late, fine: 0 })).total).toBe(
      8000,
    );
    expect((await service.preview(admin, { ...late, fine: 50 })).total).toBe(
      8050,
    );
  });
  it('handles the Bangladesh deadline boundary', () => {
    expect(monthlyDeadline(2026, 1).toISOString()).toBe(
      '2026-01-02T13:00:00.000Z',
    );
    expect(calculateFine(2, 2026, 1, new Date('2026-01-02T13:00:00Z'))).toBe(0);
    expect(
      calculateFine(2, 2026, 1, new Date('2026-01-02T13:00:00.001Z')),
    ).toBe(400);
  });
  it('rejects overflow and inactive accounts', async () => {
    prisma.user.findUnique.mockResolvedValue({ ...member, shares: 2147483647 });
    await expect(service.create(admin, dto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    prisma.user.findUnique.mockResolvedValue({
      ...member,
      status: 'TERMINATED',
    });
    await expect(service.create(admin, dto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
  it('deletes exactly the selected payment', async () => {
    await service.delete(admin, 'payment-id');
    expect(prisma.payment.delete).toHaveBeenCalledWith({
      where: { id: 'payment-id' },
    });
  });

  it('saves current shares and allocates the total fine only to late months', async () => {
    prisma.user.findUnique.mockResolvedValue({ ...member, shares: 3 });
    const result = await service.create(admin, {
      ...dto,
      year: 2027,
      months: [3, 2, 1],
      fine: 501,
      method: PaymentMethod.NOGOD,
      paidOn: '2027-02-05T19:01:00+06:00',
    });
    expect(result.total).toBe(18501);
    expect(result.payments.map((p) => p.fine)).toEqual([251, 250, 0]);
    for (const p of result.payments)
      expect(p).toMatchObject({
        shares: 3,
        amount: 6000,
        method: PaymentMethod.NOGOD,
        receivedBy: admin.id,
      });
  });
  it('rejects invalid shares and fines on on-time months', async () => {
    for (const shares of [0, -1, 1.5]) {
      prisma.user.findUnique.mockResolvedValue({ ...member, shares });
      await expect(service.preview(admin, dto)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    prisma.user.findUnique.mockResolvedValue(member);
    await expect(
      service.preview(admin, { ...dto, fine: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('supports a member with more than three shares', async () => {
    prisma.user.findUnique.mockResolvedValue({ ...member, shares: 5 });
    expect((await service.preview(admin, dto)).total).toBe(20000);
  });

  it('ignores untrusted share overrides from internal callers', async () => {
    const result = await service.create(admin, { ...dto, shares: 99 } as never);
    for (const payment of result.payments)
      expect(payment).toMatchObject({ shares: 2, amount: 4000 });
  });
});
