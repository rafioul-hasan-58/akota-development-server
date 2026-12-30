# Payment API

All paths below use `/api/v1` and the existing `{ success, statusCode, message, data, timestamp }` response envelope. Amounts are integer **BDT**, not paisa.

| Method | Path | Access |
| --- | --- | --- |
| GET | `/payments/me?year=2026` | Current member |
| GET | `/payments/recent?year=2027&page=1&limit=20` | ADMIN or SUPER_ADMIN |
| GET | `/payments/members/:userId?year=2026` | Same member, ADMIN or SUPER_ADMIN |
| POST | `/payments/preview` | ADMIN or SUPER_ADMIN |
| POST | `/payments` | ADMIN or SUPER_ADMIN |
| DELETE | `/payments/:id` | ADMIN or SUPER_ADMIN |

## Recent deposits

`GET /api/v1/payments/recent` returns envelope `data` containing
`{ items, total, page, limit, totalPages }`. Each item is one saved monthly
record with `id`, `userId`, `user: { id, name, membershipNumber }`, `year`,
`month`, `shares`, `amount`, `fine`, `method`, `paidOn`, `createdAt`, and
`receivedBy`. Membership number may be null for legacy members.

All recipient roles (USER, ADMIN, SUPER_ADMIN) and inactive recipients are
included. Optional `year` is the installment year, an integer from 1900 to
9999. `page` defaults to 1 (positive integer, at most 2147483647); `limit`
defaults to 20 (integer 1–100). Invalid query parameters return 400.
Rows sort by `createdAt DESC, id DESC`, independently of `paidOn`, which
remains the payment date entered by the administrator. Empty results have
`items: []`, `total: 0`, and `totalPages: 0`; pages beyond the last page have
empty items and retain the matching total. Offset pages can shift between
requests when payments are added or deleted.

### Deploying the timestamp and indexes (MongoDB)

MongoDB does not use Prisma SQL migrations. Before deploying this version:

1. Back up the Payment collection and pause payment writes from all old
   application instances. Test the script against a restored staging backup.
2. Run `npm run prisma:generate`, then `npm run payments:backfill-created-at`
   against the intended database. The script updates only missing/null
   `createdAt` values using MongoDB's `$toDate` conversion of `_id`, verifies
   every timestamp is a BSON date, and creates the two indexes declared in
   the schema. It is idempotent and can be rerun after a partial failure.
3. Deploy the new application and resume writes only after the script succeeds.
   New records receive `createdAt` from Prisma's `now()` default at creation.

Legacy save times were not recorded and cannot be recovered exactly. The
ObjectId generation timestamp is a second-resolution approximation, potentially
affected by client clocks or imported IDs; `id DESC` resolves ties consistently.
The backfill never substitutes `paidOn` or overwrites an existing timestamp.
Non-ObjectId IDs or malformed existing timestamps require investigation before
deployment. Do not serve this endpoint before backfill verification succeeds.
The indexes cover both unfiltered ordering and installment-year ordering;
queries fetch only a bounded page and a database count, without loading all
payments or filtering recipient roles/status. No production migration is run
automatically by the application.

## Year overview

Returns `user` (id, name, membershipNumber, current shares), `year`, `sharePrice`, `paidMonths`, `totalAmount`, `totalFine`, and exactly 12 `months` entries in January–December order. Each entry is `{ month, paid, payment }`; unpaid months have `payment: null`. Payment contains only the saved schema fields. Totals use saved payment amounts, not the member's current shares.

The response also includes `monthlyAmount` (current shares multiplied by
`sharePrice`) and `totalDeposits` (that member's lifetime sum of saved payment
principal, across all installment years). Fines are excluded from both
`totalAmount` and `totalDeposits`. Empty deposit totals are zero. Historical
payments retain their saved amounts when the member's shares change.

`totalFund` is the organization-wide sum of all saved `Payment.amount` values,
across every user and installment year, including payments from inactive users
and all roles. It excludes fines and profits and returns zero when there are no
payments. It is independent of the requested member and year. The frontend can
use `data.totalFund` for the current fund card without a separate fund request.

For example, an active member with two current shares, a previous-year payment
of 4,000 BDT, and a selected-year payment of 2,000 BDT plus a 200 BDT fine has
`monthlyAmount: 4000`, `totalDeposits: 6000`, `totalAmount: 2000`, and
`totalFine: 200`. The lower selected-year payment can represent a historical
one-share installment; it is not recomputed using the member's current shares.

Year is required, from 1900 through 9999. Invalid IDs or input return 400; missing members return 404. Members cannot read another member's payments.

## Preview and save

Both POST routes take the same body:

```json
{
  "userId": "507f1f77bcf86cd799439011",
  "year": 2026,
  "months": [1, 2, 3],
  "method": "CASH",
  "paidOn": "2026-02-06T19:01:00+06:00",
  "fine": 501
}
```

`months` must contain 1–12 distinct integers from 1 through 12. Methods are CASH, BKASH, NOGOD or BANK. `paidOn` is an ISO date/time; use an explicit timezone.

Shares always come from the member's current `User.shares`. Clients cannot send shares, amount or receivedBy. Each selected month saves `amount = shares × 2000`, its shares snapshot, the payment time and the authenticated cashier's ID. Only active USER accounts with at least one share can receive new payments.

`fine` is optional and represents the **total fine for the batch** in whole BDT. If omitted, each selected late month incurs `shares × 200`. The deadline is the first Friday of that month at 19:00 Asia/Dhaka; exactly at the deadline is on time. An explicit total is divided across selected late months in chronological order, with any remainder assigned one taka at a time to the earliest months. On-time months retain zero fine. `fine: 0` waives fines; a positive fine when no selected month is late is rejected.

Preview returns `{ items, total, sharePrice }` and writes nothing. Save returns `{ payments, total }`. `total` includes principal and fine. Preview is not a reservation: save reads shares and paid months again.

All monthly rows are inserted inside one MongoDB transaction. If any month is already paid, or the unique index rejects a concurrent duplicate, the whole batch fails with 409. No partial batch is committed. Refresh the grid after a 409 or an uncertain network result before submitting again. MongoDB must run as a replica set, and the schema's compound unique index must exist.

## Corrections and UI

DELETE permanently removes exactly one payment row and returns that row; an unknown ID returns 404. The cashier UI confirms deletion, reloads the year and unlocks that month. It does not change the member's share count or other monthly records.

The cashier screen loads members, selects a year, locks green paid months and permits selecting unpaid months. It shows a server preview before confirmation. The member dashboard uses the same yearly Payment data and renders all 12 months even for an empty year.
