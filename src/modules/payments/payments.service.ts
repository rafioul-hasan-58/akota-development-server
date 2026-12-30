import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role, UserStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { UserActor } from '../users/user-access';
import { CreatePaymentDto, RecentPaymentsQuery } from './payment.dto';
import { allocateFines, SHARE_PRICE } from './payment-calculation';

@Injectable()
export class PaymentsService {
  constructor(private readonly prisma: PrismaService) {}

  private assertAdmin(actor: UserActor) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.SUPER_ADMIN)
      throw new ForbiddenException('Administrator access required');
  }

  async recent(actor: UserActor, query: RecentPaymentsQuery) {
    this.assertAdmin(actor);
    const { year, page = 1, limit = 20 } = query;
    const where: Prisma.PaymentWhereInput = year === undefined ? {} : { year };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.payment.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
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
        },
      }),
      this.prisma.payment.count({ where }),
    ]);
    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async overview(actor: UserActor, userId: string, year: number) {
    if (actor.id !== userId) this.assertAdmin(actor);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, membershipNumber: true, shares: true },
    });
    if (!user) throw new NotFoundException('Member not found');
    const payments = await this.prisma.payment.findMany({
      where: { userId, year },
      orderBy: { month: 'asc' },
    });
    const lifetime = await this.prisma.payment.aggregate({
      where: { userId },
      _sum: { amount: true },
    });
    const fund = await this.prisma.payment.aggregate({
      _sum: { amount: true },
    });
    const months = Array.from({ length: 12 }, (_, index) => {
      const month = index + 1;
      const payment = payments.find((item) => item.month === month) ?? null;
      return { month, paid: payment !== null, payment };
    });
    return {
      user,
      year,
      sharePrice: SHARE_PRICE,
      monthlyAmount: user.shares * SHARE_PRICE,
      totalDeposits: lifetime._sum.amount ?? 0,
      totalFund: fund._sum.amount ?? 0,
      months,
      paidMonths: payments.length,
      totalAmount: payments.reduce((sum, p) => sum + p.amount, 0),
      totalFine: payments.reduce((sum, p) => sum + p.fine, 0),
    };
  }

  private async prepare(db: Prisma.TransactionClient, dto: CreatePaymentDto) {
    const user = await db.user.findUnique({ where: { id: dto.userId } });
    if (!user) throw new NotFoundException('Member not found');
    if (user.status !== UserStatus.ACTIVE)
      throw new BadRequestException('Member is not active');
    if (user.shares < 1)
      throw new BadRequestException('Member must have at least one share');
    // Cashier requests cannot override User.shares (confirmed schema contract).
    const shares = user.shares;
    if (!Number.isSafeInteger(shares) || shares < 1)
      throw new BadRequestException('Invalid member share count');
    const existing = await db.payment.findMany({
      where: { userId: dto.userId, year: dto.year, month: { in: dto.months } },
      select: { month: true },
    });
    if (existing.length)
      throw new ConflictException(
        `Already paid months: ${existing.map((p) => p.month).join(', ')}`,
      );
    const paidOn = new Date(dto.paidOn);
    let fines: Map<number, number>;
    try {
      fines = allocateFines(shares, dto.year, dto.months, paidOn, dto.fine);
    } catch {
      throw new BadRequestException(
        'Fine must be a non-negative whole BDT total for late months only',
      );
    }
    const items = [...dto.months]
      .sort((a, b) => a - b)
      .map((month) => {
        const amount = shares * SHARE_PRICE;
        const fine = fines.get(month)!;
        if (
          ![amount, fine].every(
            (n) => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647,
          )
        )
          throw new BadRequestException('Payment exceeds supported amount');
        return {
          userId: user.id,
          year: dto.year,
          month,
          shares,
          amount,
          fine,
          method: dto.method,
          paidOn,
        };
      });
    return {
      items,
      total: items.reduce((sum, p) => sum + p.amount + p.fine, 0),
      sharePrice: SHARE_PRICE,
    };
  }

  async preview(actor: UserActor, dto: CreatePaymentDto) {
    this.assertAdmin(actor);
    return this.prepare(this.prisma, dto);
  }

  async create(actor: UserActor, dto: CreatePaymentDto) {
    this.assertAdmin(actor);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const prepared = await this.prepare(tx, dto);
        const payments = [] as Prisma.PaymentGetPayload<object>[];
        for (const item of prepared.items) {
          payments.push(
            await tx.payment.create({
              data: { ...item, receivedBy: actor.id },
            }),
          );
        }
        return { payments, total: prepared.total };
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2034'].includes(error.code)
      )
        throw new ConflictException(
          'Payment data changed or a month is already paid. Refresh and retry; nothing was saved.',
        );
      throw error;
    }
  }

  async delete(actor: UserActor, id: string) {
    this.assertAdmin(actor);
    try {
      return await this.prisma.payment.delete({ where: { id } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      )
        throw new NotFoundException('Payment not found');
      throw error;
    }
  }
}
