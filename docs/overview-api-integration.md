# Overview API integration guide

## Implementation status

The backend currently implements member payment totals through the existing
`GET /api/v1/payments/me?year=2026` endpoint. It now includes `totalDeposits`
and `monthlyAmount`, plus organization-wide `totalFund`. These changes are in the local source; deployment has
not been verified.

The separate six-month fund endpoint and chart integration are **not yet
implemented**. Their proposed contract is documented below. A query DTO and
temporary frontend drafts exist, but they do not register an API route or
change the running frontend. Do not call the proposed endpoint yet.

## Authentication and URLs

- Backend base path: `/api/v1`.
- Direct backend requests require `Authorization: Bearer <access-token>`.
- In the existing Next.js frontend, reuse `paymentsApi` and `api` from
  `src/lib/payments.ts` and `src/lib/api.ts`. The browser calls the same-origin
  `/api/backend/...` proxy, which forwards the HTTP-only session cookie as a
  bearer token. Do not store tokens in browser storage.
- Members can read their own payments. ADMIN and SUPER_ADMIN can also read
  another member using `/payments/members/:userId?year=2026`.
- Terminated accounts cannot authenticate.

```ts
import { paymentsApi } from "@/lib/payments";

const { data } = await paymentsApi.own(2026);
```

## Implemented member overview

```http
GET /api/v1/payments/me?year=2026
Authorization: Bearer <access-token>
```

`year` is required and must be an integer from 1900 to 9999. It selects the
**installment year**, not the year of the `paidOn` timestamp.

| Field in `data` | Meaning / calculation | Bengali UI |
| --- | --- | --- |
| `user.shares` | Current member share count | শেয়ার |
| `sharePrice` | Monthly amount per share, currently 2,000 whole BDT | প্রতি শেয়ারের মাসিক চাঁদা |
| `monthlyAmount` | `user.shares * sharePrice` | মাসিক জমা |
| `totalDeposits` | Sum of this member's saved `Payment.amount` across all years | মোট জমা |
| `totalFund` | Sum of all users' saved `Payment.amount` across all years, regardless of role or account status; excludes fines and profits | বর্তমান তহবিল |
| `totalAmount` | Sum of this member's saved `Payment.amount` for the requested installment year | এ বছরের পরিশোধ |
| `totalFine` | Sum of saved fines for that installment year | মোট জরিমানা |
| `paidMonths` | Number of saved monthly payment records in that year | পরিশোধিত মাস |
| `months` | Exactly 12 entries in January–December order | মাসিক জমার তালিকা |

Principal totals exclude fines. Empty sums are zero. Historical principal is
never recomputed using current shares. An unpaid month has `paid: false` and
`payment: null`; a saved payment has `paid: true`. The current payment creation
API accepts full monthly installments, not partial payments.

The frontend `PaymentOverview` type should include these fields:

```ts
monthlyAmount: number;
totalDeposits: number;
totalFund: number;
```

The complete response data type is:

```ts
type OverviewData = {
  user: {
    id: string;
    name: string;
    membershipNumber: string | null;
    shares: number;
  };
  year: number;
  sharePrice: number;
  monthlyAmount: number;
  totalDeposits: number;
  totalFund: number;
  totalAmount: number;
  totalFine: number;
  paidMonths: number;
  months: Array<{
    month: number;
    paid: boolean;
    payment: null | {
      id: string;
      userId: string;
      year: number;
      month: number;
      shares: number;
      amount: number;
      fine: number;
      method: "CASH" | "BKASH" | "NOGOD" | "BANK";
      paidOn: string;
      createdAt: string;
      receivedBy: string;
    };
  }>;
};
```

An empty-year success example:

```json
{
  "success": true,
  "statusCode": 200,
  "data": {
    "user": {
      "id": "507f1f77bcf86cd799439011",
      "name": "Sample Member",
      "membershipNumber": null,
      "shares": 2
    },
    "year": 2026,
    "sharePrice": 2000,
    "monthlyAmount": 4000,
    "totalDeposits": 0,
    "totalFund": 0,
    "totalAmount": 0,
    "totalFine": 0,
    "paidMonths": 0,
    "months": [
      { "month": 1, "paid": false, "payment": null },
      { "month": 2, "paid": false, "payment": null },
      { "month": 3, "paid": false, "payment": null },
      { "month": 4, "paid": false, "payment": null },
      { "month": 5, "paid": false, "payment": null },
      { "month": 6, "paid": false, "payment": null },
      { "month": 7, "paid": false, "payment": null },
      { "month": 8, "paid": false, "payment": null },
      { "month": 9, "paid": false, "payment": null },
      { "month": 10, "paid": false, "payment": null },
      { "month": 11, "paid": false, "payment": null },
      { "month": 12, "paid": false, "payment": null }
    ]
  },
  "timestamp": "2026-12-30T06:00:00.000Z"
}
```

The existing interceptor uses the `{ success, message, data, statusCode }`
convention and adds `timestamp`. In the current implementation, `message` is
omitted from JSON when the controller does not provide one. Errors omit `data`
and include `errorMessages`. Consumers must allow these fields to be absent.

## Errors and frontend states

| Status | Meaning |
| --- | --- |
| 400 | Missing/invalid year, invalid member ID, or unsupported query field |
| 401 | Missing/expired token or inactive account |
| 403 | Member attempted to read another member's payments |
| 404 | Requested member does not exist |

Example direct backend error:

```json
{
  "success": false,
  "statusCode": 403,
  "message": "Administrator access required",
  "errorMessages": [],
  "timestamp": "2026-12-30T06:00:00.000Z"
}
```

Use the existing API helper's error handling. The proxy may also return 502 or
503 when the upstream service is unavailable.

- While fetching, show `জমার তথ্য লোড হচ্ছে…`; do not temporarily show zero.
- When a successful response contains no payments, show `এ বছরে কোনো জমা নেই।`
  and render the real zero totals.
- On failure, show `জমার তথ্য লোড করা যায়নি।` with `আবার চেষ্টা করুন`.
- Discard stale responses when the signed-in member or selected year changes.
- Format BDT values with the existing `bdt` helper or `Intl.NumberFormat("bn-BD")`.
- Determine the current month/year in `Asia/Dhaka`. Do not hardcode December
  or use the browser's timezone to decide current-month payment status.
- Read account status from the existing authenticated profile. This payment
  response does not include account status or a next-payment schedule.
- Expected profit remains unavailable; do not display a fabricated zero or rate.

Use `data.totalFund` from the implemented payment overview for the current fund
card. It is independent of the selected year; no additional API call is needed.
For example, if the selected member has deposited 6,000 BDT and all other users
have deposited 18,000 BDT, `totalDeposits` is 6,000 and `totalFund` is 24,000.

## Proposed six-month fund API — not available yet

```http
GET /api/v1/payments/fund?startMonth=2026-07
```

Proposed behavior: authenticated members and admins receive organization-wide
aggregates without other members' individual payment records. The client sends
the first month of six consecutive months. `2026-07` selects July–December;
`2026-10` selects October 2026–March 2027.

| Proposed field | Meaning |
| --- | --- |
| `currency` | `BDT` |
| `startMonth`, `endMonth` | Inclusive range, `YYYY-MM` |
| `currentFund` | Sum of all members' saved donation/chanda principal, independent of the chart range |
| `openingBalance` | Cumulative fund before the selected range |
| `months[].month` | Month key, `YYYY-MM`, in chronological order |
| `months[].deposits` | Donation principal attributed to that month |
| `months[].totalFund` | Cumulative donation principal through that month |
| `growthPercentage` | Selected-period growth; comparison basis awaits confirmation |

For now, fund means saved monthly chanda principal from all users, excluding
fines. Profit is not included yet. Investments, loans, expenses, and estimated
returns must not be inferred from frontend mock data.

Two decisions still block the fund calculation:

1. Attribute donations to `Payment.year/month` (installment month) or `paidOn`
   (month received in Asia/Dhaka). Advance and late payments differ under
   these choices.
2. Compare the final month's cumulative balance against the opening balance
   before the range, or against the first displayed month's cumulative balance.

Proposed percentage formula, after choosing a baseline:
`(closingBalance - baseline) / baseline * 100`, rounded to two decimal places.
When the baseline is zero, return `null` and show `প্রযোজ্য নয়` rather than
infinity or a fabricated percentage. These are proposals, not implemented rules.

Implementation checklist after those choices are confirmed:

1. Add the authenticated fund controller route and database aggregations.
   Validate the start month and ensure all six months fit the supported range.
2. Return six entries, including months without deposits. Carry their cumulative
   balance forward. Include deposits preceding the selected range in the opening
   balance. Include all recipient roles and statuses in organization totals.
3. Add tests for cross-year ranges, empty data, zero baseline, late/advance
   payments, range boundaries, authentication, and invalid queries.
4. Allow `fund` in the frontend payment proxy GET allowlist and forward
   `startMonth`; the current proxy forwards only existing payment query fields.
5. Fetch the fund separately from `/payments/me?year=...`. Keep current fund
   independent of the chart's chosen range.
6. Replace the mock chart with cumulative `totalFund` bars. Scale each height
   against the largest returned balance, handle an all-zero series, and show
   exact values through accessible labels/tooltips. Preserve the Bengali design.
7. Add independent loading, empty, error, and retry states for fund data.

## Verification fixture for implemented member totals

Synthetic records, not production data:

| Installment | Saved shares | Principal | Fine |
| --- | --- | --- | --- |
| December 2025 | 2 | 4,000 | 0 |
| January 2026 | 1 | 2,000 | 200 |
| February 2026 | No payment | — | — |

For a member who currently owns two shares, requesting `year=2026` must yield:

```json
{
  "sharePrice": 2000,
  "monthlyAmount": 4000,
  "totalDeposits": 6000,
  "totalAmount": 2000,
  "totalFine": 200,
  "paidMonths": 1
}
```

January is paid; February is unpaid. The saved one-share January installment
remains 2,000 even though the member currently owns two shares.

All 23 payment-service tests and the backend build passed after adding
`totalFund`. The frontend current-fund card now reads `data.totalFund`, and
the frontend TypeScript check passed. The six-month fund history remains
unimplemented. Live deployment and browser verification have not been performed.

See [Payment API](./payments-api.md) for payment creation, fines, corrections,
and recent-deposit pagination.
