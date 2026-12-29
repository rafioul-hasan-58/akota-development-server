# User screens

Use GET /users for the list, GET /users/:id for detail and PATCH /users/:id for admin edits. Send only changed editable fields. Use the single address input, nomineePhone, and non-null shares. Email and membership number remain read-only. Personal profile editing uses PATCH /auth/profile and cannot change shares.

Render status as ACTIVE or TERMINATED. Offer activation/termination through PATCH /users/:id/status. There is no account-delete action. Preserve financial history when terminating a member.

For the cashier selector, paginate GET /users?role=USER&status=ACTIVE&limit=100 until totalPages is reached. Use the member ID as the option value and name plus membership number as the label. Payment amounts are whole BDT; do not divide them by 100.

The sibling akota-client project implements these screens. Its same-origin API proxy keeps the JWT in an HttpOnly cookie and clears it locally on logout. It forwards only allowlisted routes and query parameters. Authentication errors clear the visible session.

See users-api.md and payments-api.md for route contracts.
