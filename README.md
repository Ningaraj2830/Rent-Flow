# RentFlow

RentFlow is a full-stack property, occupancy, billing, payment, expense, and tenant communication platform designed for multi-property landlords and property administrators.

## Key Capabilities

- **PostgreSQL + Drizzle ORM**: Relational schema with foreign keys, partial unique indexes, check constraints, and SQL migrations (`backend/drizzle/`).
- **Safe Legacy Migration**: Idempotent importer (`npm --prefix backend run db:import-legacy`) that backs up `backend/data/rentflow.json` before importing into PostgreSQL without deleting the original file.
- **Integer Minor-Unit Monetary Arithmetic**: All rent, electricity, charges, discounts, bills, payments, and expenses are computed and stored in integer minor units (paise/cents) to eliminate floating-point rounding drift.
- **End-to-End Rental Workflow**:
  `Property -> Room -> Tenant & Occupancy -> Rent History & Meter Readings -> Batch/Draft Billing -> Review & Approve -> Issue -> WhatsApp / Manual Notification -> Partial & Full Payments -> Reporting`
- **Security & Auditing**: Cookie-based revocable sessions (`HttpOnly`), CSRF double-submit header verification, bcrypt password hashing, rate limiting, Helmet security headers, and immutable audit logging.
- **Official WhatsApp Business Cloud API Integration**: Server-side Meta Graph API integration with template/text dispatch, HMAC-SHA256 webhook status updates, opt-in consent enforcement, retry handling, and manual fallback.

## Quick Start (Windows / VS Code)

### 1. Prerequisites
- Node.js 20+ (verified on Node v26.3.0)
- Docker Desktop (for PostgreSQL 16 via Docker Compose) or a local PostgreSQL 16 server

### 2. Configure Environment Variables
Copy `.env.example` to `.env` at the repository root and update secrets before production use:

```powershell
Copy-Item .env.example .env
Copy-Item frontend\.env.example frontend\.env
```

See [docs/OPERATIONS.md](docs/OPERATIONS.md) for all environment variables.

### 3. Start PostgreSQL & Run Migrations

```powershell
docker compose up -d
npm --prefix backend run db:migrate
```

Optional: import existing JSON data (creates a timestamped backup in `backups/` first):

```powershell
npm --prefix backend run db:import-legacy
```

### 4. Start Backend & Frontend

```powershell
# Terminal 1 - Backend API (http://localhost:5000)
npm --prefix backend run dev

# Terminal 2 - Frontend UI (http://localhost:5173)
npm --prefix frontend run dev
```

Sign in using the configured `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env` (default local dev credentials in `.env.example`: `admin@rentflow.local` / `ChangeMe123!`). Change the password immediately via **Settings -> Change Administrator Password**.

## Testing & Verification

```powershell
# Backend unit & PostgreSQL integration tests
npm --prefix backend test

# Frontend lint & production build
npm --prefix frontend run lint
npm --prefix frontend run build
```

## Documentation Index

- [Architecture & Database Design](docs/ARCHITECTURE.md)
- [API Reference (`/api/v1`)](docs/API.md)
- [Operations, Backup, Restore, Messaging & Deployment](docs/OPERATIONS.md)
