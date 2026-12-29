# User API

Routes use /api/v1 and the existing response envelope. All /users routes require ADMIN or SUPER_ADMIN. Administrators can manage members and their own profile; super admins can manage admins. Another super admin cannot be edited.

| Method | Route | Behavior |
| --- | --- | --- |
| GET | /users | Paginated list with search, role, status, page and limit |
| GET | /users/:id | Safe profile |
| PATCH | /users/:id | Update personal fields and shares |
| PATCH | /users/:id/status | ACTIVE or TERMINATED |

Status defaults to ACTIVE in the list; ALL includes active and terminated accounts. Limit is 1–100. Search matches name, email, membership number and mobile number.

Personal fields: name, fatherName, motherName, address, occupation, mobileNumber, nationalIdNumber, nomineeName, nomineePhone. Optional text can be cleared with null. Name cannot be null. Admins may also edit shares, an integer from 0 through 2147483647; null is invalid. Payments require at least one share and an amount within Prisma Int bounds.

Responses contain id, name, email, role, status, membershipNumber, the personal fields, shares and createdAt. Password and OTP are never returned. Email, role and membershipNumber are read-only here. Status is non-null and changed only through its dedicated route.

There is no user-delete endpoint. Termination preserves the account and financial history and blocks authentication. Self-status changes and super-admin status changes are forbidden. Status changes clear recovery codes. With no persisted session revocation state, reactivation can make an unexpired token usable again; a password change invalidates it permanently.
