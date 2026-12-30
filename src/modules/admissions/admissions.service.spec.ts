import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Role, UserStatus } from '@prisma/client';
import { validate } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.service';
import { AdmissionsService } from './admissions.service';
import {
  CreateAdmissionPaymentDto,
  UpdateAdmissionPaymentDto,
} from './admission.dto';

describe('Admission payments', () => {
  const actor = { id: '507f1f77bcf86cd799439010', role: Role.ADMIN };
  const db = {
    user: { findUnique: jest.fn() },
    admission: { upsert: jest.fn(), update: jest.fn() },
    admissionPayment: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const service = new AdmissionsService(db as unknown as PrismaService);
  beforeEach(() => {
    jest.resetAllMocks();
    db.$transaction.mockImplementation((fn: (tx: typeof db) => unknown) =>
      fn(db),
    );
    db.user.findUnique.mockResolvedValue({ status: UserStatus.ACTIVE });
    db.admission.upsert.mockResolvedValue({
      id: 'admission',
      remainingAmount: 1000,
    });
    db.admissionPayment.findFirst.mockResolvedValue({
      id: 'payment',
      admissionId: 'admission',
      amount: 500,
      admission: { remainingAmount: 1000 },
    });
  });
  it('records the authenticated receiver and subtracts the deposit', async () => {
    await service.create(actor, 'member', { amount: 500 });
    expect(db.admissionPayment.create).toHaveBeenCalledWith({
      data: {
        admissionId: 'admission',
        amount: 500,
        receivedBy: actor.id,
        method: undefined,
        paidOn: undefined,
      },
    });
    expect(db.admission.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { remainingAmount: { decrement: 500 } },
      }),
    );
  });
  it('rejects overpayment before writing history', async () => {
    await expect(
      service.create(actor, 'member', { amount: 1001 }),
    ).rejects.toThrow(BadRequestException);
    expect(db.admissionPayment.create).not.toHaveBeenCalled();
  });
  it('adjusts only the difference when editing and preserves the receiver', async () => {
    await service.update(actor, 'member', 'payment', { amount: 300 });
    expect(db.admission.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { remainingAmount: { decrement: -200 } },
      }),
    );
    expect(db.admissionPayment.update).toHaveBeenCalledWith({
      where: { id: 'payment' },
      data: { amount: 300, method: undefined, paidOn: undefined },
    });
    expect(db.admissionPayment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'payment', admission: { userId: 'member' } },
      }),
    );
  });
  it('rejects an increase beyond the balance', async () => {
    await expect(
      service.update(actor, 'member', 'payment', { amount: 1501 }),
    ).rejects.toThrow(BadRequestException);
    expect(db.admissionPayment.update).not.toHaveBeenCalled();
  });
  it('restores the deleted amount', async () => {
    await service.delete(actor, 'member', 'payment');
    expect(db.admission.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { remainingAmount: { increment: 500 } },
      }),
    );
  });
  it('rejects missing or other-member entries', async () => {
    db.admissionPayment.findFirst.mockResolvedValue(null);
    await expect(service.delete(actor, 'member', 'missing')).rejects.toThrow(
      NotFoundException,
    );
    expect(db.admission.update).not.toHaveBeenCalled();
  });
  it('restricts mutations to administrators', () => {
    expect(() =>
      service.create({ ...actor, role: Role.USER }, 'member', { amount: 1 }),
    ).toThrow(ForbiddenException);
    expect(() =>
      service.update({ ...actor, role: Role.USER }, 'member', 'payment', {
        amount: 1,
      }),
    ).toThrow(ForbiddenException);
    expect(() =>
      service.delete({ ...actor, role: Role.USER }, 'member', 'payment'),
    ).toThrow(ForbiddenException);
  });
  it('validates amounts and rejects null optional fields', async () => {
    for (const amount of [0, -1, 1.5, 29501, null]) {
      expect(
        (
          await validate(
            Object.assign(new CreateAdmissionPaymentDto(), { amount }),
          )
        ).length,
      ).toBeGreaterThan(0);
    }
    for (const field of ['amount', 'method', 'paidOn']) {
      expect(
        (
          await validate(
            Object.assign(new UpdateAdmissionPaymentDto(), { [field]: null }),
          )
        ).length,
      ).toBeGreaterThan(0);
    }
    expect(
      await validate(
        Object.assign(new CreateAdmissionPaymentDto(), { amount: 100 }),
      ),
    ).toHaveLength(0);
  });
});
