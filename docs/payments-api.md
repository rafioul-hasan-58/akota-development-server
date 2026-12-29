# Payment API

All paths below use `/api/v1` and the existing `{ success, statusCode, message, data, timestamp }` response envelope. Amounts are integer **BDT**, not paisa.

| Method | Path | Access |
| --- | --- | --- |
| GET | `/payments/me?year=2026` | Current member |
| GET | `/payments/members/:userId?year=2026` | Same member, ADMIN or SUPER_ADMIN |
| POST | `/payments/preview` | ADMIN or SUPER_ADMIN |
| POST | `/payments` | ADMIN or SUPER_ADMIN |
| DELETE | `/payments/:id` | ADMIN or SUPER_ADMIN |

## Year overview

Returns `user` (id, name, membershipNumber, current shares), `year`, `sharePrice`, `paidMonths`, `totalAmount`, `totalFine`, and exactly 12 `months` entries in January–December order. Each entry is `{ month, paid, payment }`; unpaid months have `payment: null`. Payment contains only the saved schema fields. Totals use saved payment amounts, not the member's current shares.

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
