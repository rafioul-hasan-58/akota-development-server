import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PaymentMethod, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateDepositDto } from './deposit.dto';
import { DepositsService } from './deposits.service';
import { monthlyDeadline } from './deposit-calculation';

describe('DepositsService', () => {
  const userId = '507f1f77bcf86cd799439011';
  const adminId = '507f1f77bcf86cd799439012';
  const tx = {
    depositAccount: {
      findUnique: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
    depositSharePeriod: { create: jest.fn() },
    monthlyDue: {
      findUnique: jest.fn(),
      create: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    deposit: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn<Promise<{ id: string }>, [Prisma.DepositCreateArgs]>(),
    },
    user: { findUnique: jest.fn() },
  };
  const prisma = { ...tx, $transaction: jest.fn() };
  const service = new DepositsService(prisma as unknown as PrismaService);
  const account = {
    id: 'account',
    userId,
    startMonth: '2027-01',
    periods: [{ effectiveMonth: '2027-01', shareCount: 3 }],
  };
  const dto: CreateDepositDto = {
    userId,
    requestId: '19f08ecd-a31a-4a48-bef7-43da57bf82d1',
    amount: 660000,
    paymentMethod: PaymentMethod.CASH,
    paidAt: '2027-01-02T12:00:00Z',
    allocations: [{ month: '2027-01', amount: 660000 }],
  };

  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers().setSystemTime(new Date('2027-01-10T12:00:00Z'));
    prisma.$transaction.mockImplementation(
      (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    );
    tx.depositAccount.findUnique.mockResolvedValue(account);
    tx.monthlyDue.findMany.mockResolvedValue([]);
    tx.monthlyDue.create.mockResolvedValue({ id: 'due' });
    tx.deposit.create.mockResolvedValue({ id: 'deposit' });
    tx.deposit.findFirst.mockImplementation(
      (args: Prisma.DepositFindFirstArgs) =>
        Promise.resolve(
          args.where?.id
            ? { id: 'deposit', requestFingerprint: 'internal' }
            : null,
        ),
    );
    tx.user.findUnique.mockResolvedValue({
      id: userId,
      purchasedShareCount: 3,
    });
    tx.monthlyDue.count.mockResolvedValue(0);
  });
  afterEach(() => jest.useRealTimers());

  it('atomically records principal and fine and uses the authenticated receiver', async () => {
    await expect(service.create(dto, adminId)).resolves.not.toHaveProperty(
      'requestFingerprint',
    );
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.depositAccount.update).toHaveBeenCalledWith({
      where: { id: 'account' },
      data: { revision: { increment: 1 } },
    });
    expect(tx.deposit.create.mock.calls[0][0].data).toMatchObject({
      receivedBy: adminId,
      amount: 660000,
      allocations: {
        create: [
          { monthlyDueId: 'due', principalAmount: 600000, fineAmount: 60000 },
        ],
      },
    });
  });

  it('supports partial payments without overpaying principal', async () => {
    await service.create(
      {
        ...dto,
        amount: 100000,
        allocations: [{ month: '2027-01', amount: 100000 }],
      },
      adminId,
    );
    expect(tx.deposit.create.mock.calls[0][0].data).toMatchObject({
      allocations: {
        create: [
          { monthlyDueId: 'due', principalAmount: 100000, fineAmount: 0 },
        ],
      },
    });
  });

  it('rejects total mismatch before writing', async () => {
    await expect(
      service.create({ ...dto, amount: 1 }, adminId),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects overpayment', async () => {
    await expect(
      service.create(
        {
          ...dto,
          amount: 660001,
          allocations: [{ month: '2027-01', amount: 660001 }],
        },
        adminId,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.deposit.create).not.toHaveBeenCalled();
  });

  it('rejects pre-membership months', async () => {
    await expect(
      service.create(
        { ...dto, allocations: [{ month: '2026-12', amount: 660000 }] },
        adminId,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects future and out-of-order payment dates', async () => {
    await expect(
      service.create({ ...dto, paidAt: '2028-01-01T00:00:00Z' }, adminId),
    ).rejects.toBeInstanceOf(BadRequestException);
    tx.deposit.findFirst.mockResolvedValue({ paidAt: new Date('2027-01-05') });
    await expect(service.create(dto, adminId)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.deposit.create).not.toHaveBeenCalled();
  });

  it('returns the same receipt for an exact retry and rejects a changed request', async () => {
    await service.create(dto, adminId);
    const call = tx.deposit.create.mock.calls[0][0];
    tx.deposit.findUnique.mockResolvedValue({
      id: 'deposit',
      requestFingerprint: call.data.requestFingerprint,
    });
    await service.create(dto, adminId);
    expect(tx.deposit.create).toHaveBeenCalledTimes(1);
    await expect(
      service.create({ ...dto, notes: 'changed' }, adminId),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('retries transaction write conflicts', async () => {
    prisma.$transaction.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('conflict', {
        code: 'P2034',
        clientVersion: '6',
      }),
    );
    await service.create(dto, adminId);
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
  });

  it('scopes member receipts to their own identity', async () => {
    tx.deposit.findFirst.mockResolvedValue(null);
    await expect(
      service.receipt('deposit', { id: userId, role: Role.USER }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.deposit.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'deposit', userId } }),
    );
  });

  it('includes virtual unpaid months and counts advance payments by allocated year', async () => {
    tx.monthlyDue.findMany.mockResolvedValue([
      {
        id: 'due',
        userId,
        month: '2027-02',
        shareCount: 3,
        amountDue: 600000,
        finePerShare: 20000,
        dueAt: monthlyDeadline('2027-02'),
        allocations: [
          {
            principalAmount: 600000,
            fineAmount: 0,
            deposit: { paidAt: new Date('2026-12-20') },
          },
        ],
      },
    ]);
    const result = await service.overview(userId, 2027);
    expect(result.months).toHaveLength(12);
    expect(result.months[0]).toMatchObject({
      paymentStatus: 'UNPAID',
      fineAmount: 60000,
      color: 'RED',
    });
    expect(result.months[1]).toMatchObject({
      paymentStatus: 'PAID',
      paidInAdvance: true,
      color: 'GREEN',
    });
    expect(result.summary).toMatchObject({
      totalPaid: 600000,
      paidMonths: 1,
      applicableMonths: 12,
      yearFullyPaid: false,
    });
    const previous = await service.overview(userId, 2026);
    expect(previous.summary).toMatchObject({
      applicableMonths: 0,
      totalDue: 0,
      yearFullyPaid: false,
    });
  });

  it('requires explicit account enrollment', async () => {
    tx.depositAccount.findUnique.mockResolvedValue(null);
    await expect(service.overview(userId, 2027)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('uses historical share periods for missing monthly records', async () => {
    tx.depositAccount.findUnique.mockResolvedValue({
      ...account,
      periods: [
        ...account.periods,
        { effectiveMonth: '2027-03', shareCount: 4 },
      ],
    });
    const result = await service.overview(userId, 2027);
    expect(result.months[1]).toMatchObject({
      shareCount: 3,
      amountDue: 600000,
    });
    expect(result.months[2]).toMatchObject({
      shareCount: 4,
      amountDue: 800000,
    });
  });

  it('prevents share changes from rewriting advance-paid months', async () => {
    tx.monthlyDue.count.mockResolvedValue(1);
    await expect(
      service.configure(userId, { effectiveMonth: '2027-03' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.depositSharePeriod.create).not.toHaveBeenCalled();
  });
});
