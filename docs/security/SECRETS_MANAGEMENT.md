# ReVendo Secrets Management Policy

**Phase:** 7.4 — Production Readiness & Operational Hardening

## 1. Classification of Sensitive Configuration

The following environment variables contain credentials, signing keys, or connection strings and MUST be stored exclusively in the hosting platform's secret manager (never in Git, `.env` files committed to source control, Docker image layers, or `NEXT_PUBLIC_*` variables):

- `DATABASE_URL` (PostgreSQL credentials)
- `REDIS_URL`, `REDIS_PASSWORD` (Redis credentials)
- `SESSION_SECRET` (HMAC/token signing secret; minimum 32 bytes / 256 bits of CSPRNG entropy)
- `SMTP_PASSWORD` (Transactional email credentials)
- `CLOUDINARY_API_SECRET` (Media upload signature secret)
- `MPESA_SANDBOX_CONSUMER_SECRET`, `MPESA_SANDBOX_PASSKEY` (Sandbox payment credentials)
- `DARAJA_CONSUMER_SECRET`, `DARAJA_PASSKEY` (Production payment credentials — currently unset/disabled)

## 2. Secret Handling Controls in Codebase

1. **Startup Validation Redaction (`apps/api/src/config/env.ts`):** `loadEnv()` formats only Zod issue paths and static messages; raw environment values are never included in thrown errors.
2. **Environment Map Redaction (`redactedEnv()`):** Replaces all keys in `SECRET_KEYS` with `'[redacted]'`.
3. **Log Redaction (`apps/api/src/common/logging/redact.util.ts`):** `redactSensitive()` recursively masks keys matching `secret`, `passkey`, `password`, `token`, `authorization`, `cookie`, `daraja`, `mpesa_sandbox_`, and `cloudinary.*secret`, and strips embedded `postgresql://` and `redis://` credentials.
4. **Frontend Isolation (`apps/web`):** Next.js uses zero `NEXT_PUBLIC_*` secrets. Browser requests call relative `/api/v1/*` paths, which Next.js rewrites server-side to `API_BASE_URL`.
5. **Repository Hygiene (`.gitignore`):** `.env` and `.env.*` (except `!.env.example`) are ignored by Git.

## 3. Rotation & Lifecycle Procedures

- **`SESSION_SECRET`:** Rotating `SESSION_SECRET` invalidates active signed tokens/sessions if not dual-verified; schedule during a maintenance window or revoke sessions cleanly via `Session` table.
- **`DATABASE_URL` / `REDIS_PASSWORD`:** Rotate credentials in the managed database/Redis provider first (dual-user/overlapping password if supported), update the secret manager, perform a rolling restart of API and Worker instances, and revoke the old credential.
- **`CLOUDINARY_API_SECRET` / `SMTP_PASSWORD`:** Generate a new key/password in the provider console, update the secret manager, restart API/Worker instances, and revoke the old key.
- **Compromise Response:** Follow [INCIDENT_RESPONSE_PLAN.md](../operations/INCIDENT_RESPONSE_PLAN.md) immediately upon suspected exposure.
