# akota-development-server

NestJS API with MongoDB (Prisma), JWT authentication, validation, health checks, and Swagger.

## Run locally

1. Run `npm install` and `npm run prisma:generate`.
2. Copy `.env.example` to `.env` and configure MongoDB, the JWT secret, and SMTP credentials. The default port is `5069`.
3. Run `npm run membership:backfill` once before starting the updated server. It fills missing membership numbers and creates their unique index.
4. Run `npm run start:dev`.

- API: http://localhost:5069/api/v1
- Swagger: http://localhost:5069/api/docs
- OpenAPI JSON: http://localhost:5069/api/docs-json
- Database health: http://localhost:5069/api/v1/health

Register and login under `/api/v1/auth`; use Swagger's Authorize button with the returned access token for protected routes.

## Checks

- `npm run build`
- `npm test -- --runInBand`
- `npm run lint` (applies fixes)
- `npm run test:e2e -- --runInBand` (requires the configured database and creates a test user)

For production, build first and run `npm run start:prod`.

## Authentication and profiles

All routes below are prefixed with `/api/v1/auth`. Protected routes use `Authorization: Bearer <accessToken>`.

| Method | Route | Request / behavior |
| --- | --- | --- |
| POST | `/register` | `name`, `email`, `password`; returns basic account details |
| POST | `/login` | `email`, `password`; returns `accessToken`, `tokenType`, and basic user details |
| GET | `/me` | Get the current user's full profile (authenticated) |
| PATCH | `/profile` | Update personal and nominee fields (authenticated) |
| PATCH | `/users/:id/profile` | Update any member's profile, share count or installment amount (ADMIN only) |
| POST | `/change-password` | `currentPassword`, `newPassword` (authenticated) |
| POST | `/forgot-password` | `email`; request a recovery code |
| POST | `/send-otp` | `email`; send/resend a recovery code using the same account limits |
| POST | `/verify-otp` | `email`, `otp`; returns `resetToken` and `expiresInSeconds` |
| POST | `/reset-password` | `email`, `resetToken`, `newPassword` |
| POST | `/logout` | Revoke all current access tokens for the account (authenticated) |

Successful responses use the existing `{ success, statusCode, message, data, timestamp }` envelope. Account details and tokens are inside `data`.

Registration only accepts name, email, and password. It generates and returns a read-only `membershipNumber` (`ADG-SH-0001`, `ADG-SH-0002`, etc.). New passwords require at least 8 characters and at most 72 UTF-8 bytes. Email addresses are trimmed and lowercased. Email changes and role changes are not accepted through these profile endpoints.

Members can update `name`, `fatherName`, `motherName`, `permanentAddress`, `presentAddress`, `occupation`, `mobileNumber`, `nationalIdNumber`, `nomineeName`, `nomineeRelationship`, and `nomineeMobileNumber`. Optional fields can be cleared with `null`. Phone numbers accept 7–15 digits with an optional leading `+`; Bangladesh national ID numbers accept 10, 13, or 17 digits. Administrators can additionally update `purchasedShareCount` and `monthlyInstallmentAmount`. Monetary values use integer paisa (BDT 1 = 100 paisa).

Recovery flow: request a code, verify the emailed six-digit code, submit the returned reset token with a new password, then sign in again. Codes and reset tokens expire after 10 minutes and are single-use. Codes allow five incorrect attempts; sending has a 60-second cooldown and five requests per account per hour. These account limits are stored in MongoDB and shared by both sending routes. Request responses intentionally do not disclose whether an account exists. Only hashes of recovery secrets are stored; passwords, hashes, and recovery state are excluded from profiles.

Password changes/resets revoke all existing access tokens and outstanding recovery credentials. Logout signs out all devices. Tokens created before session-version support require a fresh login. New accounts default to USER; this API does not allow users to promote themselves to ADMIN.

Configure all SMTP values shown in `.env.example` using your provider's mailbox settings. `SMTP_USER` is the login; `SMTP_EMAIL_FROM` is the sender; `SMTP_NAME` is the display name. Port 465 uses TLS immediately, while other ports require STARTTLS. SMTP delivery failures invalidate the unsent code and log a generic error. Connection verification checks credentials, but inbox delivery requires an actual email send; see [Nodemailer's SMTP documentation](https://nodemailer.com/smtp).

After changing the schema, run `npm run prisma:generate` and `npx prisma db push` (MongoDB uses schema/index synchronization, not Prisma SQL migrations). Stop running Node processes for this project first if Windows reports a locked Prisma engine file. Never commit `.env`.

Auth routes also have per-IP request limits through [NestJS Throttler](https://docs.nestjs.com/security/rate-limiting). IP counters use process-local memory; multi-instance deployments should configure shared throttler storage or gateway limits. Configure trusted proxies deliberately at deployment so limits use the correct client IP.

`npm run test:e2e -- --runInBand` exercises the full authentication flow against the configured database, mocks outgoing email, and deletes its own temporary account afterward. Use a dedicated test database in CI. Unit tests do not require MongoDB or SMTP.

## Membership numbering

`MembershipCounter` stores an atomic sequence shared by all server instances.
Registration allocates the next value and saves it with the user. The minimum
suffix width is four digits; after `ADG-SH-9999` comes `ADG-SH-10000`.
Numbers are never based on user count or reused after deletion. A failed user
creation can leave a gap; the sequence guarantees increasing allocation, not
uninterrupted numbering. Membership numbers cannot be edited through profile
endpoints, including by admins.

For existing databases, run `npm run prisma:generate`, then
`npm run membership:backfill` before deploying the updated API or running
`prisma db push`. The command preserves existing nonblank numbers, assigns
missing numbers in creation-date/ID order, and installs only the unique
membership-number index. It is safe to rerun; it does not renumber members.
When the counter is first initialized, it starts above the highest existing
`ADG-SH-` numeric suffix. Do not reset/delete the counter or manually assign
numbers outside this allocator. Keep registration writes paused when rolling
out from an older API version that does not allocate membership numbers.
