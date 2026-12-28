# Transactional mail

Import `MailModule` in the feature module and inject `MailService`.

- `sendWelcomeEmail(email, name)` sends the account-created message.
- `sendPasswordResetOtp(email, otp, expiresInMinutes)` sends the password recovery code. Auth owns code creation, hashing, expiry, attempt limits and resend limits.
- Templates live in `mail.templates.ts`; each supplies a subject, plain text and escaped HTML with inline styles.

Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_EMAIL_FROM` and `SMTP_NAME`. The login and sender can differ. Port 465 uses implicit TLS; other ports require STARTTLS. Use a sender authorized by your SMTP provider.

The auth flow uses a 10-minute OTP, a 60-second resend cooldown and a maximum of five requests per account per hour. Database updates atomically claim the request before sending. Only hashes are stored. Failed delivery invalidates only the matching code, preserving a newer request. Logs omit recipients, codes, credentials and raw SMTP errors.

Delivery currently runs within the request with bounded SMTP timeouts. Welcome failure does not undo registration. SMTP acceptance is not proof of inbox delivery. There is no durable queue or automatic retry; for higher throughput or guaranteed retry processing, introduce an outbox and worker with expiry-aware OTP handling before changing this contract.

The Prisma User schema includes optional recovery and session fields used by auth. Run `npm run prisma:generate` during deployment. Existing MongoDB documents can omit these fields; the first request handles missing and null timestamps. This change does not use or remove the legacy Otp collection. No database push or data migration is performed by this change.
