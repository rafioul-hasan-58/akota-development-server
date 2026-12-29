# Schema update: changed files and validation

Implemented across akota-server and sibling akota-client. This list includes the integrated concurrent Payment UI work. Your pre-existing prisma/schema.prisma change was read first and preserved; no schema fields were added.

## Behavior

- Payment overview, preview, atomic multi-month creation and admin correction APIs.
- Amounts in whole BDT, with shares exclusively from User.shares. Optional fine is a batch total allocated across selected late months.
- Cashier member/year selection, locked green paid months, selectable unpaid months, confirmation totals and corrections.
- Member dashboard reads Payment records; legacy accounting modules and mocks removed.
- Profile fields use address, nomineePhone and shares; status is non-null.
- Registration, login, password change and OTP recovery use the supplied models.
- Approved client-only logout and account termination replace revocation storage and account deletion.

## Validation

- Prisma Client generation succeeded.
- Server and client TypeScript checks passed with no errors.
- Server and Next.js production builds passed.
- Server: 14 regression suites, 129 tests passed.
- Client: 19 regression tests passed.
- Targeted production-source ESLint checks passed.
- Both Git diffs passed whitespace checks.
- Searches found no remaining references to removed schema models/fields in application source, tests, scripts or current API documentation.

Database-backed tests were added/updated but skipped because TEST_DATABASE_URL was absent. Unit/HTTP tests use database mocks. Live MongoDB transactions, index deployment, historical data migration, browser interaction and SMTP inbox delivery were not verified. No live database changes were made. See [rollout requirements](schema-update.md).

Existing JWTs require fresh login after deployment. Logout clears only the current client token. Reactivation may restore an unexpired token if the password is unchanged. Recovery still has expiry, attempt limits, resend cooldown and HTTP throttling, but no longer has the former persisted hourly per-account quota.

## Server files

- Updated: `AUTH_REVIEW.txt`
- Updated: `FRONTEND_AUTH_IMPLEMENTATION_GUIDE.txt`
- Updated: `README.md`
- Removed: `docs/deposits-api.md`
- Updated: `docs/users-api.md`
- Updated: `docs/users-client-guide.md`
- Updated: `src/app.controller.spec.ts`
- Updated: `src/app.module.ts`
- Updated: `src/auth/auth.controller.ts`
- Updated: `src/auth/auth.service.spec.ts`
- Updated: `src/auth/auth.service.ts`
- Updated: `src/auth/dto/update-profile.dto.spec.ts`
- Updated: `src/auth/dto/update-profile.dto.ts`
- Updated: `src/auth/recovery.constants.ts`
- Updated: `src/common/guards/auth.guard.spec.ts`
- Updated: `src/common/guards/auth.guard.ts`
- Removed: `src/modules/deposits/deposit-calculation.spec.ts`
- Removed: `src/modules/deposits/deposit-calculation.ts`
- Removed: `src/modules/deposits/deposit.dto.spec.ts`
- Removed: `src/modules/deposits/deposit.dto.ts`
- Removed: `src/modules/deposits/deposits.controller.spec.ts`
- Removed: `src/modules/deposits/deposits.controller.ts`
- Removed: `src/modules/deposits/deposits.module.ts`
- Removed: `src/modules/deposits/deposits.service.spec.ts`
- Removed: `src/modules/deposits/deposits.service.ts`
- Updated: `src/modules/users/membership-number.spec.ts`
- Updated: `src/modules/users/membership-number.ts`
- Updated: `src/modules/users/user-access.ts`
- Updated: `src/modules/users/user-management.dto.ts`
- Updated: `src/modules/users/user-status.spec.ts`
- Updated: `src/modules/users/users.controller.spec.ts`
- Updated: `src/modules/users/users.controller.ts`
- Updated: `src/modules/users/users.repository.ts`
- Updated: `src/modules/users/users.service.spec.ts`
- Updated: `src/modules/users/users.service.ts`
- Updated: `test/app.e2e-spec.ts`
- Added: `docs/payments-api.md`
- Added: `docs/schema-update-changes.md`
- Added: `docs/schema-update.md`
- Added: `src/auth/credential-tag.ts`
- Added: `src/auth/profile-fields.ts`
- Added: `src/modules/payments/payment-calculation.ts`
- Added: `src/modules/payments/payment.dto.ts`
- Added: `src/modules/payments/payments.controller.spec.ts`
- Added: `src/modules/payments/payments.controller.ts`
- Added: `src/modules/payments/payments.module.ts`
- Added: `src/modules/payments/payments.service.spec.ts`
- Added: `src/modules/payments/payments.service.ts`

## Client files

- Removed: `docs/monthly-deposits-api.md`
- Updated: `src/app/api/backend/[...path]/route.ts`
- Updated: `src/components/AdminDashboardClient.tsx`
- Updated: `src/components/AuthProvider.tsx`
- Updated: `src/components/DashboardClient.tsx`
- Removed: `src/components/DepositActivity.tsx`
- Updated: `src/components/ManagedUserDetails.tsx`
- Removed: `src/components/MonthlyDeposits.tsx`
- Updated: `src/components/ProfileEditor.tsx`
- Removed: `src/components/RelationshipSelect.tsx`
- Updated: `src/components/UserActions.tsx`
- Updated: `src/components/UserManagement.tsx`
- Updated: `src/lib/api.ts`
- Removed: `src/lib/deposits-mock.ts`
- Removed: `src/lib/deposits.ts`
- Updated: `src/lib/mock-data.ts`
- Updated: `src/lib/profile.ts`
- Updated: `src/lib/users.ts`
- Removed: `tests/deposits.test.mjs`
- Updated: `tests/profile.test.mjs`
- Updated: `tests/users.test.mjs`
- Added: `docs/add-payment.md`
- Added: `docs/payments-api.md`
- Added: `src/components/AddPayment.tsx`
- Added: `src/components/CashierPayments.tsx`
- Added: `src/components/MemberPayments.tsx`
- Added: `src/lib/payment-calculation.ts`
- Added: `src/lib/payments.ts`
- Added: `tests/payment-calculation.test.mjs`
