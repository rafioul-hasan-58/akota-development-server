# Monthly deposits API

Base path: `/api/v1/deposits`. All endpoints require a Bearer token. Responses use the existing `{ success, statusCode, data, timestamp }` envelope. Swagger is at `/api/docs`.

## Rules and units

- All amounts are **integer paisa**: 100 paisa = ৳1. A share costs 200000 paisa (৳2,000) each month.
- Deadline: **first Friday of each month, 19:00 Asia/Dhaka** (13:00 UTC). Payment exactly at the deadline is on time.
- If any principal remains unpaid after that deadline, a one-time fine of 20000 paisa (৳200) per share applies to that month's installment. It does not compound, and the full fine applies to partial installments.
- Allocations pay the month's remaining principal first, then its fine. Partial payments are supported. The received total must equal the sum of allocations; unallocated credit is not supported.
- A settled month is GREEN even when paid late or in advance. Timing remains LATE after late settlement. Outstanding fines prevent PAID status.
- Monthly dues and fines are derived even if no payment record exists. No cron job is needed to make an unpaid month overdue. Stored dues snapshot shares, amounts, fine rate, and deadline; fine balances/statuses are calculated from payment timestamps.
- Annual totals group by **allocated month**, not receipt date. Future years and previous years work the same way. Annual outstanding totals include upcoming obligations; fines only apply after their deadlines.

## Enrollment and share history

1. Set the member's `purchasedShareCount` through the existing admin profile endpoint. Both ADMIN and SUPER_ADMIN can do this.
2. `POST /members/:userId/account` with `{ "effectiveMonth": "2027-01" }` enrolls them starting in January 2027, snapshotting their current purchasedShareCount. The valid range is 1–9761 shares, keeping individual monthly amounts within the database's integer limit. Months before enrollment are NOT_APPLICABLE. An unconfigured account returns HTTP 400 rather than inventing financial obligations.
3. For a later share change, update the profile count and call this account endpoint again with a future effective month. Historical periods are immutable. The effective month must follow the last period and must not overlap any month with an existing payment, including advance payments. A conflict leaves the deposit schedule unchanged; profile counts and deposit schedules are separate, so display the returned schedule when previewing dues.

The legacy profile `monthlyInstallmentAmount` is not used to price deposits. Monthly dues always follow the share schedule × ৳2,000. Changing profile fields alone never changes existing deposit obligations.

## Endpoints

| Method and path                           | Access                     | Purpose                                                                                            |
| ----------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------- |
| GET `/members?search=...&page=1&limit=20` | Admin/super admin          | Member selector; returns IDs, names, membership numbers, profile shares, account and share periods |
| POST `/members/:userId/account`           | Admin/super admin          | Enrollment or future share period                                                                  |
| POST `/members/:userId/preview`           | Admin/super admin          | Selected-month balances at payment time                                                            |
| POST `/`                                  | Admin/super admin          | Record deposit with allocations                                                                    |
| GET `/dues?month=2027-01&page=1&limit=20` | Admin/super admin          | Monthly list including unpaid virtual dues; optional `search`, `paymentStatus`, `timingStatus`     |
| GET `/members/:userId/overview?year=2027` | Admin/super admin          | Member yearly dashboard                                                                            |
| GET `/members/:userId/months/2027-01`     | Admin/super admin          | Member month detail and payment history                                                            |
| GET `/me/overview?year=2027`              | Authenticated              | Own yearly dashboard                                                                               |
| GET `/me/months/2027-01`                  | Authenticated              | Own month detail and payment history                                                               |
| GET `/:id`                                | Owner or admin/super admin | Receipt with member, receiving admin, allocations and payment details                              |

Years are supported from 2000 to 2100. Month strings must be zero-padded `YYYY-MM`. Member search matches name or membership number. Lists have a maximum page size of 100. A payment or preview can contain up to 120 distinct months.

## Preview

```json
{
  "months": ["2027-01", "2027-02", "2027-03"],
  "paidAt": "2026-12-29T18:00:00+06:00"
}
```

`paidAt` is optional for preview, defaults to now, and cannot be in the future. The response includes `months`, `totalBalance`, `paidAt`, `currency: "BDT"`, and `moneyUnit: "PAISA"`. Preview does not persist dues. Refresh after a 409 conflict.

## Record a payment

For a member with three shares paying January–March in advance:

```json
{
  "userId": "507f1f77bcf86cd799439011",
  "requestId": "19f08ecd-a31a-4a48-bef7-43da57bf82d1",
  "amount": 1800000,
  "paymentMethod": "CASH",
  "paidAt": "2026-12-29T18:00:00+06:00",
  "allocations": [
    { "month": "2027-01", "amount": 600000 },
    { "month": "2027-02", "amount": 600000 },
    { "month": "2027-03", "amount": 600000 }
  ],
  "reference": "Receipt 123",
  "notes": "Three months paid in advance"
}
```

Payment methods are `CASH`, `BKASH`, `NOGOD` (existing database spelling for Nagad), and `BANK`. Dates require an explicit timezone. `receivedBy` comes from authentication; client-supplied receiver, principal breakdown, fine or status fields are rejected.

Generate a UUID v4 once per payment. Reuse the same requestId and payload after a lost response; the same admin gets the existing receipt. Reusing it for different content returns 409. Payments and dues are written in one transaction; concurrent requests serialize on the member account and retry transaction conflicts up to three attempts.

Payments must be recorded chronologically **per member**. An actual paidAt earlier than that member's latest recorded payment returns 409. This prevents historical entries from retroactively invalidating already collected fines. Historical imports should be ordered by actual payment time. Corrections, refunds, fine waivers and reversals are not implemented by these endpoints.

## Yearly response

`months` always contains 12 entries. Applicable entries contain month, shares, principal due, fine, total due, principal paid, fine paid, total paid, remaining balance, deadline, paymentStatus, timingStatus, paidInAdvance and color.

- `paymentStatus`: UNPAID / PARTIAL / PAID.
- `timingStatus`: PENDING / ON_TIME / LATE.
- `color`: GREEN / AMBER / RED / GRAY. Non-applicable months use NONE and NOT_APPLICABLE statuses.
- `paidInAdvance`: true when all principal was paid before that month started.

`summary` contains totalDue, totalPaid, outstandingBalance, applicableMonths, paidMonths and yearFullyPaid. A year with zero applicable months is not marked fully paid. Month detail includes allocation payment IDs/timestamps for opening receipts.

## Database rollout

Prisma Client has to be regenerated after updating the schema. MongoDB must be a replica set (Atlas is suitable) for transactions. Use `npx prisma db push` to install the unique indexes; MongoDB does not use Prisma SQL migrations.

**Inspect any existing Deposit documents before pushing.** The earlier schema had only receivedBy, amount, method and expiresAt; it did not identify the paying member or allocation months. Existing records require a deliberate backfill of userId, paidAt, requestId, requestFingerprint and allocations from authoritative records. Those values cannot safely be inferred. Multiple legacy rows without requestId can prevent the new unique index from being created. Do not delete legacy data or use `--accept-data-loss` to bypass this.

The implementation does not automatically push the database or guess legacy membership dates/payments. Enroll existing members using their actual first applicable month and import historical payments chronologically before relying on outstanding totals.

The monthly admin list calculates statuses before pagination so virtual unpaid dues and status filters remain correct. It currently reads the month's account/dues set in memory; a large deployment should move this projection to a database aggregation or a maintained reporting collection.
