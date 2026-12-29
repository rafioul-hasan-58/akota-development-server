import { calculateDue, DueInput, monthlyDeadline } from './deposit-calculation';

describe('Monthly deposit calculations', () => {
  const due: DueInput = {
    month: '2027-01',
    shareCount: 3,
    amountDue: 600000,
    finePerShare: 20000,
    dueAt: monthlyDeadline('2027-01'),
    allocations: [],
  };
  const payment = (
    principalAmount: number,
    paidAt: string,
    fineAmount = 0,
  ) => ({ principalAmount, fineAmount, deposit: { paidAt: new Date(paidAt) } });

  it.each([
    ['2027-01', '2027-01-01T13:00:00.000Z'],
    ['2027-02', '2027-02-05T13:00:00.000Z'],
    ['2027-05', '2027-05-07T13:00:00.000Z'],
    ['2028-02', '2028-02-04T13:00:00.000Z'],
  ])('uses first Friday at 7 PM Bangladesh time for %s', (month, expected) => {
    expect(monthlyDeadline(month).toISOString()).toBe(expected);
  });

  it('does not fine at the exact deadline, but fines one millisecond later', () => {
    expect(calculateDue(due, due.dueAt).fineAmount).toBe(0);
    expect(calculateDue(due, new Date(due.dueAt.getTime() + 1))).toMatchObject({
      fineAmount: 60000,
      color: 'RED',
      timingStatus: 'LATE',
    });
  });

  it('counts principal received exactly at the deadline as on time', () => {
    expect(
      calculateDue(
        { ...due, allocations: [payment(600000, due.dueAt.toISOString())] },
        new Date('2027-03-01'),
      ),
    ).toMatchObject({
      paymentStatus: 'PAID',
      timingStatus: 'ON_TIME',
      fineAmount: 0,
      color: 'GREEN',
    });
  });

  it('shows fully prepaid future months green across a year boundary', () => {
    expect(
      calculateDue(
        { ...due, allocations: [payment(600000, '2026-12-15T12:00:00Z')] },
        new Date('2026-12-20'),
      ),
    ).toMatchObject({
      paymentStatus: 'PAID',
      timingStatus: 'ON_TIME',
      paidInAdvance: true,
      color: 'GREEN',
    });
  });

  it('charges the full per-share fine once for partially paid principal', () => {
    const partial = {
      ...due,
      allocations: [payment(200000, '2026-12-15T12:00:00Z')],
    };
    expect(calculateDue(partial, new Date('2027-02-01'))).toMatchObject({
      fineAmount: 60000,
      remainingBalance: 460000,
      color: 'AMBER',
    });
    expect(calculateDue(partial, new Date('2029-02-01')).fineAmount).toBe(
      60000,
    );
  });

  it('keeps a settled late month green with late timing', () => {
    expect(
      calculateDue(
        {
          ...due,
          allocations: [payment(600000, '2027-01-02T12:00:00Z', 60000)],
        },
        new Date('2027-02-01'),
      ),
    ).toMatchObject({
      paymentStatus: 'PAID',
      timingStatus: 'LATE',
      fineAmount: 60000,
      remainingBalance: 0,
      color: 'GREEN',
    });
  });

  it('does not mark a month fully paid while its fine is outstanding', () => {
    expect(
      calculateDue(
        { ...due, allocations: [payment(600000, '2027-01-02T12:00:00Z')] },
        new Date('2027-02-01'),
      ),
    ).toMatchObject({
      paymentStatus: 'PARTIAL',
      remainingBalance: 60000,
      color: 'AMBER',
    });
  });

  it('excludes later payments from a historical preview', () => {
    expect(
      calculateDue(
        {
          ...due,
          allocations: [payment(600000, '2027-01-02T12:00:00Z', 60000)],
        },
        new Date('2026-12-31'),
      ),
    ).toMatchObject({
      paymentStatus: 'UNPAID',
      timingStatus: 'PENDING',
      amountPaid: 0,
    });
  });
});
