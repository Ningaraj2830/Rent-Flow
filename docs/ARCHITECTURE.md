# RentFlow Architecture Overview

## Stack
- **Frontend**: React 19, Vite 8, Lucide Icons, CSS custom property design system (`light` and `dark` themes).
- **Backend**: Node.js, Express 5, Zod, bcryptjs, Helmet, express-rate-limit, cookie-parser.
- **Database**: PostgreSQL 16 with Drizzle ORM (`drizzle-orm/node-postgres`) and SQL migrations (`drizzle-kit`).

## Backend Structure (`backend/src/`)
- `config/env.js`: Zod-validated environment configuration.
- `db/schema.js`: 20-table relational PostgreSQL schema with constraints and partial unique indexes.
- `db/migrate.js` & `db/seed.js`: Executes SQL migrations and ensures bootstrap settings, scheduled job rows, and initial admin user.
- `db/import-legacy.js`: Safe, idempotent importer from `backend/data/rentflow.json` with automatic pre-import backup.
- `utils/money.js`: Exact integer minor-unit arithmetic (`toMinorUnits`, `calculateElectricityMinor`, `prorateMinor`, `calculateBillTotals`).
- `utils/dates.js`: Strict calendar date and `YYYY-MM` period helpers.
- `middleware/auth.js`: HTTP-only session authentication, CSRF verification, role checks, and PostgreSQL error mapping.
- `services/`: Modular domain services (`authService`, `propertyService`, `rentService`, `tenantService`, `meterService`, `chargeService`, `billingService`, `paymentService`, `notificationService`, `expenseService`, `reportService`, `backupService`, `schedulerService`, `auditService`, `settingsService`).
- `routes/`: Versioned `/api/v1` Express routers (`authRoutes`, `propertyRoutes`, `tenantRoutes`, `billingRoutes`, `financeRoutes`, `systemRoutes`, `webhookRoutes`).

## Key Database Invariants
1. **No overlapping active occupancies**: Partial unique index `occupancies_one_active_per_room` on `occupancies (room_id) WHERE status = 'ACTIVE'`.
2. **No duplicate bills per occupancy and period**: Partial unique index `bills_occupancy_period_active_unique` on `bills (occupancy_id, billing_period) WHERE status NOT IN ('VOID', 'CANCELLED')`.
3. **No duplicate active meter readings**: Partial unique index on `meter_readings (room_id, billing_period) WHERE status <> 'VOID'` and check `current_reading >= previous_reading`.
4. **Row-level locking for payments**: `SELECT ... FOR UPDATE` on `bills` during payment recording and reversal prevents concurrent overpayment races.
5. **Single-use one-time charges**: `charges.included_in_bill_id` tracks inclusion; voiding a bill releases linked one-time charges cleanly.
