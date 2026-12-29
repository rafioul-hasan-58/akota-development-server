import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { ACTIVE_USER } from '../users/user-access';
import { JwtPayload } from '../../common/guards/auth.guard';
import {
  ConfigureAccountDto,
  CreateDepositDto,
  DuesQuery,
  MemberSearchQuery,
  PreviewDto,
} from './deposit.dto';
import {
  calculateDue,
  FINE_PER_SHARE,
  INSTALLMENT_PER_SHARE,
  monthlyDeadline,
} from './deposit-calculation';

const memberSelect = {
  id: true,
  name: true,
  membershipNumber: true,
  purchasedShareCount: true,
} satisfies Prisma.UserSelect;
const accountInclude = {
  periods: { orderBy: { effectiveMonth: 'asc' as const } },
};
const dueInclude = {
  allocations: {
    include: {
      deposit: {
        select: {
          id: true,
          paidAt: true,
          createdAt: true,
          paymentMethod: true,
        },
      },
    },
  },
};
const receiptInclude = {
  user: { select: memberSelect },
  receiver: { select: { id: true, name: true } },
  allocations: {
    include: {
      monthlyDue: {
        select: { month: true, shareCount: true, amountDue: true, dueAt: true },
      },
    },
  },
} satisfies Prisma.DepositInclude;
type Account = Prisma.DepositAccountGetPayload<{
  include: typeof accountInclude;
}>;
type Due = Prisma.MonthlyDueGetPayload<{ include: typeof dueInclude }>;

@Injectable()
export class DepositsService {
  constructor(private readonly prisma: PrismaService) {}

  private async transaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.prisma.$transaction(work, {
          maxWait: 5000,
          timeout: 20000,
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          ['P2034', 'P2002'].includes(error.code)
        ) {
          if (attempt < 2) continue;
          throw new ConflictException(
            'Concurrent update. Refresh balances and retry with the same requestId.',
          );
        }
        throw error;
      }
    }
    throw new ConflictException('Please retry');
  }

  async configure(userId: string, dto: ConfigureAccountDto) {
    return this.transaction(async (tx) => {
      const member = await tx.user.findUnique({
        where: { id: userId, AND: [ACTIVE_USER] },
        select: memberSelect,
      });
      if (!member) throw new NotFoundException('Member not found');
      const shareCount = member.purchasedShareCount;
      if (!shareCount || shareCount < 1 || shareCount > 9761) {
        throw new BadRequestException(
          'Set a member share count between 1 and 9761 before configuring deposits',
        );
      }
      const account = await tx.depositAccount.findUnique({
        where: { userId },
        include: accountInclude,
      });
      if (!account) {
        return tx.depositAccount.create({
          data: {
            userId,
            startMonth: dto.effectiveMonth,
            periods: {
              create: { effectiveMonth: dto.effectiveMonth, shareCount },
            },
          },
          include: accountInclude,
        });
      }
      // Every balance mutation writes this document, serializing concurrent payments/configuration.
      await tx.depositAccount.update({
        where: { id: account.id },
        data: { revision: { increment: 1 } },
      });
      const last = account.periods[account.periods.length - 1];
      if (
        last.effectiveMonth === dto.effectiveMonth &&
        last.shareCount === shareCount
      )
        return account;
      const currentMonth = new Date(Date.now() + 6 * 3600000)
        .toISOString()
        .slice(0, 7);
      if (
        dto.effectiveMonth <= last.effectiveMonth ||
        dto.effectiveMonth <= currentMonth
      ) {
        throw new BadRequestException(
          'Share changes must start in a future month after the latest share period',
        );
      }
      if (
        await tx.monthlyDue.count({
          where: { userId, month: { gte: dto.effectiveMonth } },
        })
      ) {
        throw new ConflictException(
          'A payment already fixes shares in this or a later month. Choose a month after those payments.',
        );
      }
      await tx.depositSharePeriod.create({
        data: {
          accountId: account.id,
          effectiveMonth: dto.effectiveMonth,
          shareCount,
        },
      });
      return tx.depositAccount.findUniqueOrThrow({
        where: { userId },
        include: accountInclude,
      });
    });
  }

  private async account(
    userId: string,
    client: Prisma.TransactionClient = this.prisma,
  ) {
    const account = await client.depositAccount.findUnique({
      where: { userId },
      include: accountInclude,
    });
    if (!account)
      throw new BadRequestException(
        'Deposit account is not configured. An admin must set the first applicable month.',
      );
    return account;
  }

  private due(account: Account, month: string, stored?: Due) {
    if (month < account.startMonth) return null;
    if (stored) return stored;
    const period = [...account.periods]
      .reverse()
      .find((p) => p.effectiveMonth <= month);
    if (!period)
      throw new ConflictException('Missing share history for this month');
    return {
      month,
      shareCount: period.shareCount,
      amountDue: period.shareCount * INSTALLMENT_PER_SHARE,
      finePerShare: FINE_PER_SHARE,
      dueAt: monthlyDeadline(month),
      allocations: [],
    };
  }

  private async rows(
    userId: string,
    months: string[],
    asOf: Date,
    client: Prisma.TransactionClient = this.prisma,
  ) {
    const account = await this.account(userId, client);
    const stored = await client.monthlyDue.findMany({
      where: { userId, month: { in: months } },
      include: dueInclude,
    });
    const rows = months.map((month) => {
      const due = this.due(
        account,
        month,
        stored.find((d) => d.month === month),
      );
      return due
        ? calculateDue(due, asOf)
        : {
            month,
            applicable: false as const,
            color: 'NONE',
            paymentStatus: 'NOT_APPLICABLE',
            timingStatus: 'NOT_APPLICABLE',
          };
    });
    return { account, rows };
  }

  async overview(userId: string, year: number) {
    const asOf = new Date();
    const months = Array.from(
      { length: 12 },
      (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`,
    );
    return this.transaction(async (tx) => {
      const { account, rows } = await this.rows(userId, months, asOf, tx);
      const applicable = rows.filter((r) => r.applicable);
      return {
        year,
        currency: 'BDT',
        moneyUnit: 'PAISA',
        timezone: 'Asia/Dhaka',
        asOf,
        startMonth: account.startMonth,
        months: rows,
        summary: {
          totalDue: applicable.reduce((s, r) => s + (r.totalDue ?? 0), 0),
          totalPaid: applicable.reduce((s, r) => s + (r.amountPaid ?? 0), 0),
          outstandingBalance: applicable.reduce(
            (s, r) => s + (r.applicable ? r.remainingBalance : 0),
            0,
          ),
          applicableMonths: applicable.length,
          paidMonths: applicable.filter((r) => r.paymentStatus === 'PAID')
            .length,
          yearFullyPaid:
            applicable.length > 0 &&
            applicable.every((r) => r.paymentStatus === 'PAID'),
        },
      };
    });
  }

  private paymentDate(value?: string) {
    const date = value ? new Date(value) : new Date();
    if (
      !Number.isFinite(date.getTime()) ||
      date > new Date() ||
      date.getUTCFullYear() < 2000
    ) {
      throw new BadRequestException(
        'paidAt must be a valid date from 2000 through now',
      );
    }
    return date;
  }

  private async checkChronology(
    userId: string,
    paidAt: Date,
    tx: Prisma.TransactionClient,
  ) {
    const latest = await tx.deposit.findFirst({
      where: { userId },
      orderBy: { paidAt: 'desc' },
      select: { paidAt: true },
    });
    if (latest && latest.paidAt > paidAt) {
      throw new ConflictException(
        'Enter payments in chronological order. paidAt cannot precede this member’s latest recorded payment.',
      );
    }
  }

  async preview(userId: string, dto: PreviewDto) {
    const paidAt = this.paymentDate(dto.paidAt);
    return this.transaction(async (tx) => {
      await this.checkChronology(userId, paidAt, tx);
      const { rows } = await this.rows(
        userId,
        [...dto.months].sort(),
        paidAt,
        tx,
      );
      if (rows.some((r) => !r.applicable))
        throw new BadRequestException('Selected months precede membership');
      return {
        currency: 'BDT',
        moneyUnit: 'PAISA',
        paidAt,
        months: rows,
        totalBalance: rows.reduce(
          (s, r) => s + (r.applicable ? r.remainingBalance : 0),
          0,
        ),
      };
    });
  }

  async create(dto: CreateDepositDto, receivedBy: string) {
    const paidAt = this.paymentDate(dto.paidAt);
    const allocations = [...dto.allocations].sort((a, b) =>
      a.month.localeCompare(b.month),
    );
    if (
      new Set(allocations.map((a) => a.month)).size !== allocations.length ||
      allocations.reduce((sum, a) => sum + a.amount, 0) !== dto.amount
    ) {
      throw new BadRequestException(
        'Unique month allocations must equal the amount received',
      );
    }
    const requestFingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          userId: dto.userId,
          receivedBy,
          amount: dto.amount,
          paidAt: paidAt.toISOString(),
          paymentMethod: dto.paymentMethod,
          reference: dto.reference ?? null,
          notes: dto.notes ?? null,
          allocations,
        }),
      )
      .digest('hex');
    return this.transaction(async (tx) => {
      const existing = await tx.deposit.findUnique({
        where: { requestId: dto.requestId },
      });
      if (existing) {
        if (existing.requestFingerprint !== requestFingerprint)
          throw new ConflictException(
            'requestId was already used for a different payment',
          );
        return this.receipt(
          existing.id,
          { id: receivedBy, role: Role.ADMIN },
          tx,
        );
      }
      const account = await this.account(dto.userId, tx);
      await tx.depositAccount.update({
        where: { id: account.id },
        data: { revision: { increment: 1 } },
      });
      await this.checkChronology(dto.userId, paidAt, tx);
      const items: {
        monthlyDueId: string;
        principalAmount: number;
        fineAmount: number;
      }[] = [];
      for (const allocation of allocations) {
        const stored = await tx.monthlyDue.findUnique({
          where: {
            userId_month: { userId: dto.userId, month: allocation.month },
          },
          include: dueInclude,
        });
        const due = this.due(account, allocation.month, stored ?? undefined);
        if (!due)
          throw new BadRequestException('Selected month precedes membership');
        const balance = calculateDue(due, paidAt);
        if (allocation.amount > balance.remainingBalance)
          throw new ConflictException(
            `Allocation exceeds balance for ${allocation.month}. Refresh the preview.`,
          );
        const principalAmount = Math.min(
          allocation.amount,
          due.amountDue - balance.principalPaid,
        );
        const fineAmount = allocation.amount - principalAmount;
        const monthlyDue =
          stored ??
          (await tx.monthlyDue.create({
            data: {
              userId: dto.userId,
              month: due.month,
              shareCount: due.shareCount,
              amountDue: due.amountDue,
              finePerShare: due.finePerShare,
              dueAt: due.dueAt,
            },
          }));
        items.push({
          monthlyDueId: monthlyDue.id,
          principalAmount,
          fineAmount,
        });
      }
      const deposit = await tx.deposit.create({
        data: {
          userId: dto.userId,
          receivedBy,
          amount: dto.amount,
          paymentMethod: dto.paymentMethod,
          paidAt,
          requestId: dto.requestId,
          requestFingerprint,
          reference: dto.reference,
          notes: dto.notes,
          allocations: { create: items },
        },
      });
      return this.receipt(deposit.id, { id: receivedBy, role: Role.ADMIN }, tx);
    });
  }

  async receipt(
    id: string,
    actor: Pick<JwtPayload, 'id' | 'role'>,
    client: Prisma.TransactionClient = this.prisma,
  ) {
    const deposit = await client.deposit.findFirst({
      where: { id, ...(actor.role === Role.USER ? { userId: actor.id } : {}) },
      include: receiptInclude,
    });
    if (!deposit) throw new NotFoundException('Deposit not found');
    // Never expose the internal idempotency fingerprint.
    const { requestFingerprint: _fingerprint, ...receipt } = deposit;
    void _fingerprint;
    return { ...receipt, currency: 'BDT', moneyUnit: 'PAISA' };
  }

  async month(userId: string, month: string) {
    return this.transaction(async (tx) => {
      const { rows } = await this.rows(userId, [month], new Date(), tx);
      const due = await tx.monthlyDue.findUnique({
        where: { userId_month: { userId, month } },
        include: dueInclude,
      });
      return {
        ...rows[0],
        currency: 'BDT',
        moneyUnit: 'PAISA',
        payments: due?.allocations ?? [],
      };
    });
  }

  private memberWhere(search?: string): Prisma.UserWhereInput {
    return search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { membershipNumber: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {};
  }

  async members(query: MemberSearchQuery) {
    const where: Prisma.UserWhereInput = {
      AND: [ACTIVE_USER, this.memberWhere(query.search)],
    };
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: {
          ...memberSelect,
          depositAccount: { include: accountInclude },
        },
        orderBy: { id: 'asc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total, page: query.page, limit: query.limit };
  }

  async list(query: DuesQuery) {
    // Include virtual obligations: an unpaid month need not have a stored MonthlyDue yet.
    const accounts = await this.prisma.depositAccount.findMany({
      where: {
        startMonth: { lte: query.month },
        user: this.memberWhere(query.search),
      },
      include: { ...accountInclude, user: { select: memberSelect } },
      orderBy: { userId: 'asc' },
    });
    const stored = await this.prisma.monthlyDue.findMany({
      where: { month: query.month },
      include: dueInclude,
    });
    const byUser = new Map(stored.map((d) => [d.userId, d]));
    const now = new Date();
    const rows = accounts
      .map((a) => ({
        user: a.user,
        ...calculateDue(this.due(a, query.month, byUser.get(a.userId))!, now),
      }))
      .filter(
        (r) =>
          (!query.paymentStatus || r.paymentStatus === query.paymentStatus) &&
          (!query.timingStatus || r.timingStatus === query.timingStatus),
      );
    return {
      items: rows.slice(
        (query.page - 1) * query.limit,
        query.page * query.limit,
      ),
      total: rows.length,
      page: query.page,
      limit: query.limit,
      currency: 'BDT',
      moneyUnit: 'PAISA',
    };
  }
}
