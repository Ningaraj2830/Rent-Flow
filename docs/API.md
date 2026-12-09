# RentFlow API Documentation (`/api/v1`)

All endpoints except `/api/v1/health`, `/api/v1/auth/login`, `/api/v1/auth/logout`, and `/api/v1/webhooks/whatsapp` require a valid `rf_session` HTTP-only cookie. Mutating requests (`POST`, `PATCH`, `DELETE`) also require the `X-CSRF-Token` header matching the session's `rf_csrf` token.

## Auth & Health
- `GET /api/v1/health` — Database connectivity & WhatsApp configuration check.
- `POST /api/v1/auth/login` — `{ email, password }` -> Sets `rf_session` and `rf_csrf` cookies.
- `POST /api/v1/auth/logout` — Revokes active session.
- `GET /api/v1/auth/me` — Returns current administrator and CSRF token.
- `POST /api/v1/auth/change-password` — `{ currentPassword, newPassword }`.

## Properties, Rooms & Rent
- `GET /api/v1/properties` (`?includeArchived=true`)
- `POST /api/v1/properties`
- `GET /api/v1/properties/:id`
- `PATCH /api/v1/properties/:id`
- `GET /api/v1/rooms` (`?propertyId=&status=`)
- `POST /api/v1/rooms`
- `GET /api/v1/rooms/:id` — Returns room + rent history + occupancy history + meter readings + bills + charges.
- `PATCH /api/v1/rooms/:id`
- `POST /api/v1/rooms/:id/rent` — `{ newRent, effectiveDate, policy, reason }`
- `GET /api/v1/rooms/:id/rent-history`

## Tenants & Occupancies
- `GET /api/v1/tenants` (`?search=&status=`)
- `POST /api/v1/tenants`
- `GET /api/v1/tenants/:id`
- `PATCH /api/v1/tenants/:id`
- `GET /api/v1/occupancies`
- `POST /api/v1/occupancies` — Move-in (`{ tenantId, roomId, moveInDate, agreedRent, securityDeposit }`)
- `POST /api/v1/occupancies/:id/move-out` — `{ moveOutDate, allowWithBalance, notes }`
- `POST /api/v1/occupancies/:id/transfer` — `{ targetRoomId, transferDate, agreedRent, notes }`

## Meter Readings, Charges & Billing
- `GET /api/v1/meter-readings` (`?billingPeriod=&propertyId=&roomId=`)
- `GET /api/v1/meter-readings/missing?billingPeriod=YYYY-MM`
- `POST /api/v1/meter-readings` / `POST /api/v1/meter-readings/bulk`
- `PATCH /api/v1/meter-readings/:id` (only while `RECORDED`)
- `GET /api/v1/charges` / `POST /api/v1/charges` / `PATCH /api/v1/charges/:id`
- `GET /api/v1/bills` / `GET /api/v1/bills/:id` / `POST /api/v1/bills` / `PATCH /api/v1/bills/:id`
- `GET /api/v1/bills/batch/preview?billingPeriod=YYYY-MM`
- `POST /api/v1/bills/batch/generate` — Idempotent draft generation.
- `POST /api/v1/bills/batch/approve` — `{ billIds: [] }`
- `POST /api/v1/bills/:id/review` | `approve` | `issue` | `void`

## Payments, Expenses, Reports & Dashboard
- `GET /api/v1/dashboard?month=YYYY-MM&propertyId=`
- `POST /api/v1/bills/:id/payments` — `{ amount, method, reference, notes, idempotencyKey }`
- `GET /api/v1/payments` / `POST /api/v1/payments/:id/reverse`
- `GET /api/v1/expenses` / `POST /api/v1/expenses` / `PATCH /api/v1/expenses/:id` / `DELETE /api/v1/expenses/:id`
- `GET /api/v1/reports/monthly?month=YYYY-MM&propertyId=`
- `GET /api/v1/reports/export.csv?month=YYYY-MM&propertyId=`

## Notifications, Audit, Settings, Jobs & Backups
- `GET /api/v1/bills/:id/message-preview?type=BILL_ISSUED`
- `POST /api/v1/bills/:id/notify` — `{ type, channel, useTemplate }`
- `GET /api/v1/notifications` / `POST /api/v1/notifications/:id/retry`
- `GET /api/v1/webhooks/whatsapp` & `POST /api/v1/webhooks/whatsapp`
- `GET /api/v1/audit`
- `GET /api/v1/settings` / `PATCH /api/v1/settings`
- `GET /api/v1/jobs` / `POST /api/v1/jobs/:jobKey/run` / `PATCH /api/v1/jobs/:jobKey`
- `GET /api/v1/backups` / `POST /api/v1/backups/snapshot` / `POST /api/v1/backups/validate` / `POST /api/v1/backups/restore`
