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
import {
  CreateAdmissionPaymentDto,
  UpdateAdmissionPaymentDto,
} from './admission.dto';

const include = {
  history: {
    orderBy: [{ paidOn: 'desc' }, { id: 'desc' }],
    include: { receiver: { select: { id: true, name: true } } },
  },
} satisfies Prisma.AdmissionInclude;

@Injectable()
export class AdmissionsService {
  constructor(private readonly prisma: PrismaService) {}

  private assertAdmin(actor: UserActor) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.SUPER_ADMIN)
      throw new ForbiddenException('Administrator access required');
  }

  async overview(actor: UserActor, userId: string) {
    if (actor.id !== userId) this.assertAdmin(actor);
    const member = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!member) throw new NotFoundException('Member not found');
    return (
      (await this.prisma.admission.findUnique({
        where: { userId },
        include,
      })) ?? { userId, remainingAmount: 29500, history: [] }
    );
  }

  private async transaction<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    try {
      return await this.prisma.$transaction(operation);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2034'].includes(error.code)
      )
        throw new ConflictException(
          'Admission data changed. Refresh and retry; nothing was saved.',
        );
      throw error;
    }
  }

  create(actor: UserActor, userId: string, dto: CreateAdmissionPaymentDto) {
    this.assertAdmin(actor);
    return this.transaction(async (tx) => {
      const member = await tx.user.findUnique({ where: { id: userId } });
      if (!member) throw new NotFoundException('Member not found');
      if (member.status !== UserStatus.ACTIVE)
        throw new BadRequestException('Member is not active');
      const admission = await tx.admission.upsert({
        where: { userId },
        create: { userId },
        update: {},
      });
      if (dto.amount > admission.remainingAmount)
        throw new BadRequestException(
          'Payment exceeds remaining admission amount',
        );
      await tx.admissionPayment.create({
        data: {
          admissionId: admission.id,
          amount: dto.amount,
          method: dto.method,
          paidOn: dto.paidOn === undefined ? undefined : new Date(dto.paidOn),
          receivedBy: actor.id,
        },
      });
      return tx.admission.update({
        where: { id: admission.id },
        data: { remainingAmount: { decrement: dto.amount } },
        include,
      });
    });
  }

  update(
    actor: UserActor,
    userId: string,
    id: string,
    dto: UpdateAdmissionPaymentDto,
  ) {
    this.assertAdmin(actor);
    if (Object.values(dto).every((value) => value === undefined))
      throw new BadRequestException('Provide at least one payment field');
    return this.transaction(async (tx) => {
      const payment = await tx.admissionPayment.findFirst({
        where: { id, admission: { userId } },
        include: { admission: true },
      });
      if (!payment) throw new NotFoundException('Admission payment not found');
      const difference = (dto.amount ?? payment.amount) - payment.amount;
      if (difference > payment.admission.remainingAmount)
        throw new BadRequestException(
          'Payment exceeds remaining admission amount',
        );
      await tx.admissionPayment.update({
        where: { id },
        data: {
          amount: dto.amount,
          method: dto.method,
          paidOn: dto.paidOn === undefined ? undefined : new Date(dto.paidOn),
        },
      });
      return tx.admission.update({
        where: { id: payment.admissionId },
        data: { remainingAmount: { decrement: difference } },
        include,
      });
    });
  }

  delete(actor: UserActor, userId: string, id: string) {
    this.assertAdmin(actor);
    return this.transaction(async (tx) => {
      const payment = await tx.admissionPayment.findFirst({
        where: { id, admission: { userId } },
      });
      if (!payment) throw new NotFoundException('Admission payment not found');
      await tx.admissionPayment.delete({ where: { id } });
      return tx.admission.update({
        where: { id: payment.admissionId },
        data: { remainingAmount: { increment: payment.amount } },
        include,
      });
    });
  }
}
