# RentFlow Operations, Messaging & Deployment Guide

## Environment Variables

| Variable | Purpose | Default (Dev) |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection URI | `postgresql://rentflow:rentflow_dev_password@localhost:5432/rentflow` |
| `PORT` | Backend HTTP port | `5000` |
| `CORS_ORIGIN` | Allowed frontend origin(s), comma-separated | `http://localhost:5173` |
| `SESSION_SECRET` | HMAC secret for session token hashing (required in prod) | dev fallback only |
| `COOKIE_SECURE` | Set `true` behind HTTPS in production | `false` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Initial administrator bootstrap account | `admin@rentflow.local` |
| `WHATSAPP_PHONE_NUMBER_ID` | Meta WhatsApp Cloud API phone number ID | empty |
| `WHATSAPP_ACCESS_TOKEN` | Meta Graph API bearer token (server-only) | empty |
| `WHATSAPP_VERIFY_TOKEN` | Webhook challenge verification token | empty |
| `WHATSAPP_APP_SECRET` | Meta App Secret for `X-Hub-Signature-256` verification | empty |
| `WHATSAPP_DEFAULT_COUNTRY_CODE` | Default country dialing prefix for 10-digit numbers | `91` |

## Backup & Restore Procedures

### Application-Level Verified Snapshot
1. Open **Backup & Restore** in RentFlow and click **Create & Download Backup** (or `POST /api/v1/backups/snapshot`).
2. RentFlow exports all 17 domain tables in `json-v2` format with a SHA-256 checksum, writes a copy to `backups/`, and records metadata in `backup_records`.
3. To restore: upload the `.json` file under **Validate & Restore Backup**. RentFlow validates the SHA-256 checksum and displays record counts before enabling restore. Restoring automatically creates a pre-restore safety snapshot first and runs inside a PostgreSQL transaction.

### PostgreSQL Native Backup (`pg_dump` via Docker)
```powershell
docker exec rentflow-postgres pg_dump -U rentflow -Fc rentflow > backups\rentflow.dump
```
Restore:
```powershell
Get-Content backups\rentflow.dump -Raw | docker exec -i rentflow-postgres pg_restore -U rentflow -d rentflow --clean --if-exists
```

## WhatsApp Business Cloud API Setup
1. Create a Meta App with the **WhatsApp** product in the Meta Developer Portal.
2. Copy your **Phone Number ID** (`WHATSAPP_PHONE_NUMBER_ID`), permanent System User **Access Token** (`WHATSAPP_ACCESS_TOKEN`), and **App Secret** (`WHATSAPP_APP_SECRET`) into `.env`.
3. Configure your Webhook URL to `https://<your-domain>/api/v1/webhooks/whatsapp` using `WHATSAPP_VERIFY_TOKEN` and subscribe to `messages` status updates (`sent`, `delivered`, `read`, `failed`).
4. Without these credentials, RentFlow blocks live WhatsApp sends honestly with HTTP 503 (`PROVIDER_NOT_CONFIGURED`) and supports **Manual Dispatch** recording instead.

## Production Deployment Checklist
- Set `NODE_ENV=production`, `COOKIE_SECURE=true`, `TRUST_PROXY=true` (if behind Nginx/Caddy/ALB), and a strong random `SESSION_SECRET`.
- Change the default admin password immediately on first login.
- Restrict `CORS_ORIGIN` to your HTTPS frontend domain.
- Schedule automated daily `pg_dump` backups to off-host encrypted storage.
