// Existing business rates, stored in whole BDT.
export const SHARE_PRICE = 2000;
export const FINE_PER_SHARE = 200;

export function monthlyDeadline(year: number, month: number): Date {
  const weekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const firstFriday = 1 + ((5 - weekday + 7) % 7);
  return new Date(Date.UTC(year, month - 1, firstFriday, 13));
}

// Allocate an edited total only across overdue months, preserving every whole taka.
export function allocateFines(
  shares: number,
  year: number,
  months: number[],
  paidOn: Date,
  total?: number,
) {
  const late = [...months]
    .sort((a, b) => a - b)
    .filter((month) => calculateFine(shares, year, month, paidOn) > 0);
  if (
    total !== undefined &&
    (!Number.isSafeInteger(total) || total < 0 || total > 2147483647)
  )
    throw new Error('Invalid total fine');
  if (!late.length && total)
    throw new Error('Only late months can have a fine');
  return new Map(
    months.map((month) => {
      const index = late.indexOf(month);
      const fine =
        index < 0
          ? 0
          : total === undefined
            ? shares * FINE_PER_SHARE
            : Math.floor(total / late.length) +
              (index < total % late.length ? 1 : 0);
      return [month, fine];
    }),
  );
}
export function calculateFine(
  shares: number,
  year: number,
  month: number,
  paidOn: Date,
) {
  return paidOn > monthlyDeadline(year, month) ? shares * FINE_PER_SHARE : 0;
}
