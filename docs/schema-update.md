# Simplified schema rollout

The supplied Prisma schema is unchanged by this implementation. Application code now uses User, Otp and Payment. Amounts and fines are whole BDT. No live database writes, collection deletion, data conversion or schema synchronization were performed during this update.

Before deployment:

1. Back up the database and pause writes while preparing existing records. Review existing users for required non-null status and shares. Preserve passwords, roles, membership numbers and account access restrictions. Resolve ambiguous old address values explicitly rather than choosing one silently.
2. Review historical financial data separately. The new schema represents one fully paid month per row and cannot faithfully represent every older partial-payment or allocation record. Do not drop historical collections or automatically reinterpret paisa as BDT. Convert and reconcile history only after agreeing on a mapping.
3. Use a MongoDB replica set: Prisma's multi-document transactions require one. Review index synchronization with `prisma db push` against the prepared database. Generation alone does not install indexes. In particular, Payment must have its unique `(userId, year, month)` index before accepting payments. Preserve the User email and membership-number unique indexes.
4. Run `npm run prisma:generate`, build and test the server. Set `TEST_DATABASE_URL` to an isolated database with the same indexes to run the database-backed auth and payment concurrency suite. It skips when that variable is absent.
5. Deploy the server and sibling client together. The client uses the Payment routes and revised profile fields. Existing JWTs need a fresh login because the token contract now binds credentials to the saved password.

Logout removes the current browser's HttpOnly cookie; it does not revoke tokens on other devices. Termination blocks authentication and preserves financial records. Reactivating an account can restore a still-valid token unless the password changed. Password change/reset invalidates previous access tokens.

Recovery retains email → OTP → reset-token → new-password behavior. Its state is encoded in the unchanged Otp string and expiry fields. Request throttling remains process-local by default, and the previous persisted hourly per-account quota is not available in this schema. Configure shared gateway throttling when deploying multiple instances.

The monthly rate remains the existing BDT 2,000 per share. The calculated late fine remains BDT 200 per share after the first Friday at 19:00 Asia/Dhaka. Saved payments retain their shares and amounts if a member's current shares change later.
