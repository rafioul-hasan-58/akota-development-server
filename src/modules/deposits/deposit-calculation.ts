export const INSTALLMENT_PER_SHARE = 200000; // paisa
export const FINE_PER_SHARE = 20000;

export function monthStart(month: string): Date {
  return new Date(`${month}-01T00:00:00+06:00`);
}

export function monthlyDeadline(month: string): Date {
  const [year, number] = month.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, number - 1, 1)).getUTCDay();
  const firstFriday = 1 + ((5 - weekday + 7) % 7);
  // Bangladesh is UTC+06:00; 19:00 local = 13:00 UTC.
  return new Date(Date.UTC(year, number - 1, firstFriday, 13));
}

export interface DueInput {
  month: string;
  shareCount: number;
  amountDue: number;
  finePerShare: number;
  dueAt: Date;
  allocations: {
    principalAmount: number;
    fineAmount: number;
    deposit: { paidAt: Date };
  }[];
}

export function calculateDue(due: DueInput, asOf: Date) {
  const payments = due.allocations.filter((a) => a.deposit.paidAt <= asOf);
  const principalPaid = payments.reduce((sum, a) => sum + a.principalAmount, 0);
  const finePaid = payments.reduce((sum, a) => sum + a.fineAmount, 0);
  const paidByDeadline = payments
    .filter((a) => a.deposit.paidAt <= due.dueAt)
    .reduce((sum, a) => sum + a.principalAmount, 0);
  const late = asOf > due.dueAt && paidByDeadline < due.amountDue;
  const fineAmount = late ? due.shareCount * due.finePerShare : 0;
  const totalDue = due.amountDue + fineAmount;
  const amountPaid = principalPaid + finePaid;
  const remainingBalance = totalDue - amountPaid;
  const paymentStatus =
    remainingBalance === 0 ? 'PAID' : amountPaid > 0 ? 'PARTIAL' : 'UNPAID';
  const timingStatus = late
    ? 'LATE'
    : principalPaid >= due.amountDue
      ? 'ON_TIME'
      : 'PENDING';
  const advancePrincipal = payments
    .filter((a) => a.deposit.paidAt < monthStart(due.month))
    .reduce((sum, a) => sum + a.principalAmount, 0);
  return {
    month: due.month,
    applicable: true as const,
    shareCount: due.shareCount,
    amountDue: due.amountDue,
    fineAmount,
    totalDue,
    dueAt: due.dueAt,
    principalPaid,
    finePaid,
    amountPaid,
    remainingBalance,
    paymentStatus,
    timingStatus,
    paidInAdvance: advancePrincipal >= due.amountDue,
    color:
      paymentStatus === 'PAID'
        ? 'GREEN'
        : paymentStatus === 'PARTIAL'
          ? 'AMBER'
          : late
            ? 'RED'
            : 'GRAY',
  };
}
