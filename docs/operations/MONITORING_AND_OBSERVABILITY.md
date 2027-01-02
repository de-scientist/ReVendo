# ReVendo Monitoring and Observability

**Phase:** 7.4 — Production Readiness & Operational Hardening

## 1. Observability Architecture

| Signal | Implementation | Scope |
| --- | --- | --- |
| **Structured JSON Logs** | `formatStructuredLog()` & `logStructured()` (`apps/api/src/common/logging/structured-logger.ts`) | Emits `timestamp`, `level`, `service`, `environment`, `correlationId`, `requestId`, `event`, `module`, `outcome`, `durationMs` |
| **Correlation / Request IDs** | `correlationMiddleware` (`apps/api/src/common/logging/correlation.context.ts`) | Propagates `X-Correlation-Id` / `X-Request-Id` via `AsyncLocalStorage` across HTTP, Outbox, and BullMQ jobs |
| **Exception Reporting** | `AllExceptionsFilter` (`apps/api/src/common/filters/http-exception.filter.ts`) | Logs redacted exception context; returns sanitized error + `correlationId` to clients |
| **Liveness Probe** | `GET /api/v1/health` & `GET /api/v1/health/live` | Fast process check; no DB/Redis queries |
| **Readiness Probe** | `GET /api/v1/health/ready` | Verifies PostgreSQL (`SELECT 1`), Redis (`PING`), and BullMQ queue initialization (`200` vs `503`) |
| **Admin Operations API** | `GET /api/v1/admin/operations/health` (`ADMIN_OPERATIONS_READ`) | Exposes Postgres/Redis/worker status, 9 queue counts, outbox metrics, recent reconciliations, open alerts, SLA policies |
| **Admin Dashboard** | `GET /api/v1/admin/dashboard/summary` (`ADMIN_PLATFORM_READ`) | Platform, commercial, financial, and action-center visibility |

## 2. Financial & Operational Truthfulness

Operational metrics MUST NEVER be treated as proof of financial settlement:
- A queued `payment-reconciliation` or `outbox-dispatch` event is not proof of payment capture.
- A `COMPLETED` `JobExecution` record is not proof that a customer received a M-Pesa refund or a vendor received a B2C payout.
- Authoritative financial state resides exclusively in PostgreSQL `Payment`, `PaymentEvent`, `Refund`, `Settlement`, `PayoutInstruction`, and balanced `JournalEntry`/`JournalLine` records.
