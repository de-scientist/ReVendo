# ReVendo Logging and Data Retention Policy

**Phase:** 7.4 — Production Readiness & Operational Hardening

## 1. Sensitive-Data Redaction Rules

All structured logs (`logStructured`) and exception logs (`AllExceptionsFilter`) pass through `redactSensitive()` (`apps/api/src/common/logging/redact.util.ts`), `sanitizeDatabaseError()`, and `sanitizeRedisError()`.

Logs MUST NEVER contain:
- Passwords, `SESSION_SECRET`, `CSRF` tokens, `X-Upload-Token`, API keys, or private keys.
- `DATABASE_URL` or `REDIS_URL` credentials.
- `SMTP_PASSWORD`, `CLOUDINARY_API_SECRET`, `DARAJA_*` / `MPESA_SANDBOX_*` secrets.
- Unmasked Kenyan phone numbers (`+2547...` is masked to `+2547***678`).
- Raw payment-provider callback payloads containing credentials or PII.

## 2. Log & Operational Data Retention (Proposed — Subject to Legal Review)

| Data Category | Storage | Proposed Retention | Notes |
| --- | --- | --- | --- |
| Application & Access Logs | Central Log Aggregator | 30–90 days hot; 1 year archive | Owner decision |
| `AuditLog` (Admin & Security Actions) | PostgreSQL (`AuditLog`) | >= 7 years (immutable append-only) | Subject to Kenyan legal/tax review |
| Financial Ledger (`JournalEntry`, `JournalLine`) | PostgreSQL | Permanent / >= 7 years | Immutable; never purged |
| `JobExecution` & `OutboxEvent` (Completed) | PostgreSQL | 30–90 days before archival | Keep failed/dead-lettered until resolved |
| BullMQ `completed` / `failed` jobs | Redis (`queue.constants.ts`) | Completed: max 500 / 24h; Failed: max 1000 / 7d | Bounded in `buildDefaultJobOptions()` |
