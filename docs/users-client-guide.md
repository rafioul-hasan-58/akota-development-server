# Client implementation: user detail, editing and status

Use the client's existing auth, API wrapper, routing, form and notification components. Base URL below is `/api/v1`; attach `Authorization: Bearer <accessToken>` to every request. Request bodies are JSON.

## Endpoints

| Purpose           | Request                                                     |
| ----------------- | ----------------------------------------------------------- |
| Paginated list    | `GET /api/v1/users?page=1&limit=20&status=ALL`              |
| Search and filter | `GET /api/v1/users?search=rafi&status=TERMINATED&role=USER` |
| User detail       | `GET /api/v1/users/:id`                                     |
| Edit profile      | `PATCH /api/v1/users/:id`                                   |
| Change status     | `PATCH /api/v1/users/:id/status`                            |
| Soft-delete       | `DELETE /api/v1/users/:id`                                  |

Valid account statuses are **ACTIVE** and **TERMINATED**, case-sensitive. INACTIVE is not supported. The list's `status` filter also accepts DELETED and ALL. The default list filter is ACTIVE. These extra filter values are not valid for the status-update request.

## User detail page

1. Read the member ID from the route and request `GET /api/v1/users/:id`.
2. Read the member from `response.data`; do not treat the entire response envelope as the user.
3. Render personal information, nominee information, share count and monthly amount. Show money as `monthlyInstallmentAmount / 100` BDT; all API amounts use integer paisa.
4. Render Deleted when `deletedAt` is non-null; otherwise use `status` for the Active/Terminated badge. Deletion takes precedence over account status.
5. Provide an Edit profile form and a separate Change status action. A status update does not belong in the profile form submission.
6. Use loading and retry states. Do not render an editable empty profile after a failed fetch. Clear stale user data when navigating to a different ID.

The detail includes: id, name, email, role, status, membershipNumber, fatherName, motherName, permanentAddress, presentAddress, occupation, mobileNumber, nationalIdNumber, nomineeName, nomineeRelationship, nomineeMobileNumber, purchasedShareCount, monthlyInstallmentAmount, createdAt, updatedAt, deletedAt and deletedBy. Optional profile fields may be null. No passwords, OTPs, reset tokens or session versions are returned.

## Profile update

```http
PATCH /api/v1/users/507f1f77bcf86cd799439011
Content-Type: application/json
Authorization: Bearer <accessToken>
```

```json
{
  "name": "Updated Member",
  "mobileNumber": "+8801712345678",
  "nomineeName": "Nominee Name",
  "purchasedShareCount": 3,
  "monthlyInstallmentAmount": 600000
}
```

Only send changed fields, not the full GET response. At least one field is required. The editable fields are name, fatherName, motherName, permanentAddress, presentAddress, occupation, mobileNumber, nationalIdNumber, nomineeName, nomineeRelationship, nomineeMobileNumber, purchasedShareCount and monthlyInstallmentAmount.

Name must contain 2–100 characters and cannot be null. Optional personal/nominee text fields accept null to clear; addresses allow up to 500 characters and other text fields up to 100. Mobile fields accept an optional + followed by 7–15 digits. NID accepts 10, 13 or 17 digits. Shares and installment amount accept nonnegative integers or null. Financial values must fit a 32-bit signed integer. See Swagger for the full DTO constraints.

Keep email, role, membership number, status and timestamps read-only in this form. Do not send `id`, `deletedAt`, `deletedBy`, passwords or nested records. Unknown fields return 400. A successful PATCH returns the updated profile in `data`; update the detail view and invalidate the list cache.

Share changes here do not modify the monthly deposit schedule. Use the separate deposit-account API for an effective-month change; see [deposits-api.md](deposits-api.md).

## Status update

To terminate access:

```http
PATCH /api/v1/users/507f1f77bcf86cd799439011/status
Content-Type: application/json
Authorization: Bearer <accessToken>
```

```json
{ "status": "TERMINATED" }
```

To reactivate:

```json
{ "status": "ACTIVE" }
```

Both requests return HTTP 200 with the full updated profile in `data`:

```ts
type AccountStatus = 'ACTIVE' | 'TERMINATED';
type Role = 'USER' | 'ADMIN' | 'SUPER_ADMIN';

interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: AccountStatus;
  membershipNumber: string | null;
  fatherName: string | null;
  motherName: string | null;
  permanentAddress: string | null;
  presentAddress: string | null;
  occupation: string | null;
  mobileNumber: string | null;
  nationalIdNumber: string | null;
  nomineeName: string | null;
  nomineeRelationship: string | null;
  nomineeMobileNumber: string | null;
  purchasedShareCount: number | null;
  monthlyInstallmentAmount: number | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  deletedBy: string | null;
}

interface ApiResponse<T> {
  success: true;
  statusCode: number;
  message?: string;
  data: T;
  timestamp: string;
}
```

Example using fetch; integrate with the project's existing API/error handling:

```ts
class ApiError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

async function userRequest<T>(
  apiOrigin: string,
  token: string,
  path: string,
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const response = await fetch(`${apiOrigin}/api/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok || !result.success) {
    throw new ApiError(response.status, result.message ?? 'Request failed');
  }
  return (result as ApiResponse<T>).data;
}

const user = await userRequest<UserProfile>(
  API_ORIGIN,
  accessToken,
  `/users/${encodeURIComponent(userId)}`,
);

const updated = await userRequest<UserProfile>(
  API_ORIGIN,
  accessToken,
  `/users/${encodeURIComponent(userId)}/status`,
  'PATCH',
  { status: 'TERMINATED' },
);
```

### Status control behavior

- Show “Terminate access” for ACTIVE users and “Reactivate access” for TERMINATED users.
- Ask for confirmation before termination: “This user will be signed out and cannot sign in until reactivated. Financial records will be preserved.”
- Disable the action while saving. Only update the badge after success; retain the previous value on failure.
- Replace the cached detail with the returned profile and invalidate all user-list queries. If the current list filter no longer matches, the member should disappear from that list.
- On 409, reload the detail and let the admin review the current state before retrying. Do not silently overwrite a conflicting change.
- A repeated request for the current status is a no-op and returns the current profile.
- Termination blocks login, authenticated requests, OTP recovery and password reset. Both termination and reactivation invalidate old sessions/recovery credentials; a reactivated member must sign in again.
- Termination is an account-access restriction. It does not cancel deposit membership, stop dues, waive fines or erase payments. Deleted accounts cannot be reactivated here.

## Permissions and visibility

Use the authenticated profile's current role and ID to decide which actions to display. The backend enforces these rules regardless of UI visibility.

| Actor       | Allowed status targets  |
| ----------- | ----------------------- |
| ADMIN       | USER accounts           |
| SUPER_ADMIN | USER and ADMIN accounts |
| USER        | None                    |

Hide status controls for self, every SUPER_ADMIN target and deleted accounts. Ordinary admins cannot read/manage other admins or super admins through the user-management APIs. Their own profile remains readable/editable, but their own status cannot be changed. Super admins can read every profile but cannot edit another super admin.

The list's `data` contains `{ items, total, page, limit, totalPages }`. List items contain summary fields, including status and deletedAt; fetch detail before opening the full edit form. Use `status=ALL` if the screen should show active, terminated and deleted accounts together.

## Error handling

| HTTP        | Client behavior                                                            |
| ----------- | -------------------------------------------------------------------------- |
| 400         | Show `message`; fix payload, field values or invalid ID                    |
| 401         | Clear the invalid session and send the current actor to login              |
| 403         | Show permission error and refresh available actions                        |
| 404         | Show user not found and a return-to-list link                              |
| 409         | Refresh the profile; deleted accounts cannot be reactivated through status |
| Network/5xx | Preserve form values and offer retry                                       |

The standard error body is `{ success: false, statusCode, message, errorMessages, timestamp }`. Do not assume field errors always appear in errorMessages: class-validator messages may be combined in message.

## Backend rollout note

Existing MongoDB users with missing/null status are treated as ACTIVE. The database field is nullable for compatibility; user-management responses normalize it to ACTIVE and the status DTO rejects null. No live database migration is executed by this change.

If `npx prisma generate` reports EPERM while replacing `query_engine-windows.dll.node`, stop the local server/process holding Prisma, run `npx prisma generate`, then restart the server.
