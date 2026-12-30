import { ForbiddenException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PaymentsService } from './payments.service';

describe('Recent monthly deposits', () => {
  const prisma = {
    payment: { findMany: jest.fn(), count: jest.fn() },
    $transaction: jest.fn(),
  };
  const service = new PaymentsService(prisma as unknown as PrismaService);
  const admin = { id: 'cashier', role: Role.ADMIN };
  const records = [Role.USER, Role.ADMIN, Role.SUPER_ADMIN].flatMap(
    (role, index) =>
      ['ACTIVE', 'TERMINATED'].map((status, offset) => ({
        id: String(index * 2 + offset),
        userId: role + status,
        user: {
          id: role + status,
          name: role,
          membershipNumber: null,
          role,
          status,
        },
        year: index === 0 ? 2026 : 2027,
        month: offset + 1,
        shares: 2,
        amount: 4000,
        fine: 0,
        method: 'CASH',
        receivedBy: 'cashier',
        createdAt: new Date(index === 0 ? '2028-02-01' : '2028-01-01'),
        paidOn: new Date('2025-01-01'),
      })),
  );
  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((queries: Promise<unknown>[]) =>
      Promise.all(queries),
    );
    prisma.payment.findMany.mockImplementation(
      (query: Prisma.PaymentFindManyArgs) => {
        // Assert the DB contract independently of fixture evaluation.
        expect(query.orderBy).toEqual([{ createdAt: 'desc' }, { id: 'desc' }]);
        expect(query.where).toEqual(
          query.where?.year === undefined ? {} : { year: query.where.year },
        );
        expect(query.select).toEqual({
          id: true,
          userId: true,
          user: { select: { id: true, name: true, membershipNumber: true } },
          year: true,
          month: true,
          shares: true,
          amount: true,
          fine: true,
          method: true,
          paidOn: true,
          createdAt: true,
          receivedBy: true,
        });
        const filtered = records.filter(
          (p) => query.where?.year === undefined || p.year === query.where.year,
        );
        const sorted = [...filtered].sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() ||
            b.id.localeCompare(a.id),
        );
        return Promise.resolve(
          sorted.slice(query.skip, (query.skip ?? 0) + query.take!),
        );
      },
    );
    prisma.payment.count.mockImplementation(
      ({ where }: Prisma.PaymentCountArgs) =>
        Promise.resolve(
          records.filter(
            (p) => where?.year === undefined || p.year === where.year,
          ).length,
        ),
    );
  });

  it.each([Role.ADMIN, Role.SUPER_ADMIN])(
    'allows %s and includes every recipient role and status',
    async (role) => {
      const result = await service.recent(
        { ...admin, role },
        { page: 1, limit: 20 },
      );
      expect(result.items).toHaveLength(6);
      expect(result.items.map((p) => p.id)).toEqual([
        '1',
        '0',
        '5',
        '4',
        '3',
        '2',
      ]);
      expect(result).toMatchObject({
        total: 6,
        page: 1,
        limit: 20,
        totalPages: 1,
      });
      expect(result.items[0].paidOn).not.toEqual(result.items[0].createdAt);
      expect(prisma.payment.count).toHaveBeenCalledWith({ where: {} });
    },
  );

  it('denies USER before querying the database', async () => {
    await expect(
      service.recent({ ...admin, role: Role.USER }, { page: 1, limit: 20 }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.payment.findMany).not.toHaveBeenCalled();
    expect(prisma.payment.count).not.toHaveBeenCalled();
  });

  it('filters installment year, counts matching rows, and paginates tied timestamps', async () => {
    const first = await service.recent(admin, {
      year: 2027,
      page: 1,
      limit: 3,
    });
    const second = await service.recent(admin, {
      year: 2027,
      page: 2,
      limit: 3,
    });
    expect(first.items.map((p) => p.id)).toEqual(['5', '4', '3']);
    expect(second.items.map((p) => p.id)).toEqual(['2']);
    expect(second).toMatchObject({
      total: 4,
      page: 2,
      limit: 3,
      totalPages: 2,
    });
    expect(prisma.payment.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { year: 2027 }, skip: 3, take: 3 }),
    );
    expect(prisma.payment.count).toHaveBeenLastCalledWith({
      where: { year: 2027 },
    });
  });

  it('returns empty results and retains totals for an out-of-range page', async () => {
    expect(
      await service.recent(admin, { year: 2029, page: 1, limit: 20 }),
    ).toEqual({ items: [], total: 0, page: 1, limit: 20, totalPages: 0 });
    expect(await service.recent(admin, { page: 9, limit: 20 })).toEqual({
      items: [],
      total: 6,
      page: 9,
      limit: 20,
      totalPages: 1,
    });
  });
});
