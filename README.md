# akota-development-server

NestJS API with MongoDB/Prisma, JWT authentication and monthly member payments.

## Run locally

1. Install dependencies with npm install.
2. Copy .env.example to .env and configure MongoDB, JWT and SMTP.
3. Run npm run prisma:generate.
4. Prepare a MongoDB replica set and review the rollout in docs/schema-update.md.
5. Run npm run start:dev. The default port is 5069.

API: http://localhost:5069/api/v1
Swagger: http://localhost:5069/api/docs
Health: http://localhost:5069/api/v1/health

## Authentication and profiles

Registration accepts name, email and password, assigns a membership number and
uses schema defaults for role, status and shares. Login returns accessToken and
basic user details. Protected routes use Authorization: Bearer <accessToken>.

Personal profiles use address and nomineePhone. Shares are admin-managed. Status
is ACTIVE or TERMINATED. See docs/users-api.md and FRONTEND_AUTH_IMPLEMENTATION_GUIDE.txt.
Logout removes the token on the current client. Password change/reset invalidates
existing access tokens. The unchanged Otp model holds hashed recovery credentials.

## Payments

GET /payments/me?year=2026 and GET /payments/members/:userId?year=2026 return all
twelve months. Members may read only their own payments. ADMIN and SUPER_ADMIN
can preview, create and delete payments. POST /payments creates one row per
selected month in a single transaction; any duplicate aborts the entire batch.
Amounts and fines use whole BDT. See docs/payments-api.md for the complete contract.

The sibling akota-client project contains the cashier and member screens.

## Membership numbers

The allocator proposes one greater than the highest existing ADG-SH numeric
suffix, with a minimum four-digit width. The unique User index arbitrates races;
registration retries collisions. Existing numbers stay unchanged. The optional
npm run membership:backfill command fills missing numbers and installs that index.
Pause registration during a backfill. There is no additional sequence model.

## Verification

- npm run prisma:generate
- npm run build
- npx tsc --noEmit --incremental false
- npm test -- --runInBand
- npm run test:e2e -- --runInBand (requires TEST_DATABASE_URL for an isolated replica-set database with schema indexes; otherwise skipped)

Unit and HTTP tests mock database/email operations. E2E tests create and clean up
their own accounts and payments only. Never point TEST_DATABASE_URL at production.
SMTP inbox delivery is not part of these tests. Keep .env out of version control.

For production: npm run build, then npm run start:prod. MongoDB uses prisma db push
for reviewed index synchronization, not SQL Prisma migrations. Generation alone
does not update database indexes or convert existing documents.
