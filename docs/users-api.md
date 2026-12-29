# Admin user management

Base URL: `/api/v1/users`. Requires a Bearer token and an ADMIN or SUPER_ADMIN role. Swagger: `/api/docs`. Responses follow the existing `{ success, statusCode, message?, data, timestamp }` envelope.

| Method | Path                                               | Behavior                                                          |
| ------ | -------------------------------------------------- | ----------------------------------------------------------------- |
| GET    | `/users?page=1&limit=20&search=rafi&status=ACTIVE` | Paginated list; search name, email, mobile or membership number   |
| GET    | `/users/:id`                                       | Complete member profile, including nominee/share/deletion details |
| PATCH  | `/users/:id`                                       | Update personal, nominee, share count and installment fields      |
| PATCH  | `/users/:id/status`                                | Set ACTIVE or TERMINATED; invalidate existing sessions            |
| DELETE | `/users/:id`                                       | Soft-delete/deactivate; retain user and financial records         |

The paths in the table are relative to `/api/v1`. List query parameters: `page` (default 1), `limit` (default 20, maximum 100), `search`, `role` (USER/ADMIN/SUPER_ADMIN) and `status` (ACTIVE/TERMINATED/DELETED/ALL, default ACTIVE). `data` contains `items`, `total`, `page`, `limit`, and `totalPages`. Filtering by role never expands the caller's permissions.

For status changes, send `{ "status": "TERMINATED" }` or `{ "status": "ACTIVE" }` to the dedicated status endpoint. Admins can change members; super admins can also change admins. Self-status changes, super-admin status changes and changes to deleted accounts are forbidden. Termination blocks access; reactivation requires a new login. Both preserve financial records. The full updated profile is returned in `data`. See [the client integration guide](users-client-guide.md) for UI behavior, TypeScript examples and error handling.

Admins can list, read and update ordinary members and their own profile, and delete ordinary members. Super admins can list/read all users, update members/admins and their own profile, and delete members/admins. Neither role can delete itself or a super admin. Editing another super admin is forbidden. Ordinary users have no access to these endpoints.

Example update:

```json
{
  "name": "Updated Member",
  "mobileNumber": "+8801712345678",
  "nomineeName": "Nominee Name",
  "purchasedShareCount": 3,
  "monthlyInstallmentAmount": 600000
}
```

The existing `AdminUpdateProfileDto` defines supported fields. Optional nullable fields can be cleared with null; name cannot be null. Empty updates are rejected. Money is in paisa. Updating profile shares does not change deposit schedules: use the deposit account endpoint to schedule an effective month, as documented in [deposits-api.md](deposits-api.md).

Email, role, password, membership number and deletion fields cannot be assigned through PATCH. Password hashes, recovery credentials, OTPs and session versions are never included in these responses. The older `PATCH /api/v1/auth/users/:id/profile` endpoint remains available and follows the same target-role/deletion restrictions.

DELETE returns `{ id, deletedAt, deletedBy }` inside `data`. Repeating deletion returns the original details. Deletion immediately blocks new logins and authenticated requests, rotates sessionVersion and clears recovery credentials. Email and membership number remain reserved. Deleted users are excluded from the default user list and deposit member selector, but can be found with status=DELETED or ALL and read by authorized admins.

Deactivation revokes account access; it does not cancel the deposit contract, waive outstanding dues, stop future obligations, erase receipts or remove admin access to financial history. No restore or hard-delete endpoint is included.

The nullable `deletedAt` and `deletedBy` fields are backward compatible with existing MongoDB documents: missing deletedAt is treated as active. Regenerate Prisma Client after schema updates. The live database has not been altered by this implementation. Follow the deposit rollout guide before pushing the combined schema, especially if legacy deposits exist.
