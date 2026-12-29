# Phase 6.9 — Background Processing, Notifications & Operational Reliability Architecture

## 1. Architecture Overview

Phase 6.9 extends ReVendo with durable asynchronous event processing, Redis/BullMQ queue infrastructure, a PostgreSQL-backed transactional outbox, idempotent background job execution, scheduled financial/operational reconciliation, configurable SLA monitoring, persistent in-app notifications, structured correlation-aware logging, and an authenticated Admin Operations & Reliability portal.

**Core Engineering Guarantee:** PostgreSQL remains the authoritative source of truth for all domain state and domain events. Redis and BullMQ are used strictly as asynchronous transport and worker orchestration layers.

## 2. Redis & BullMQ Setup

### Environment Variables
- `REDIS_URL`: Full connection URL (`redis://` or `rediss://`). Required in production unless `REDIS_HOST` is set.
- `REDIS_HOST` / `REDIS_PORT` (default `6379`): Host/port configuration.
- `REDIS_USERNAME` / `REDIS_PASSWORD`: Optional authentication credentials (never logged).
- `REDIS_TLS_ENABLED` (default `false`): Enable TLS for Redis connections.
- `REDIS_CONNECT_TIMEOUT_MS` (default `5000`): Connection timeout.
- `REDIS_MAX_RETRIES` (default `3`): Bounded retry attempts.
- `REDIS_KEY_PREFIX` (default `revendo`): BullMQ queue key prefix.
- `REDIS_REQUIRED` (default `true` in production, `false` in development/test): Controls whether readiness fails when Redis is unreachable.
- `WORKERS_ENABLED` (default `true` in production, `false` otherwise): Enables in-process BullMQ workers, outbox polling, and reconciliation schedules.
- `WORKER_CONCURRENCY` (default `5`): Worker concurrency per queue.
- `QUEUE_JOB_TIMEOUT_MS` (default `30000`): Lock duration / timeout per job.
- `QUEUE_JOB_MAX_ATTEMPTS` (default `5`): Bounded retry count.
- `QUEUE_JOB_BACKOFF_MS` (default `2000`): Base exponential backoff delay.

### Queue Definitions
All queues are managed by `QueueService` (`apps/api/src/queue/queue.service.ts`) with bounded retries (`attempts: 5`, exponential backoff) and bounded retention (`removeOnComplete: { count: 500, age: 86400 }`, `removeOnFail: { count: 1000, age: 604800 }`):
- `outbox-dispatch`
- `notifications`
- `payment-reconciliation`
- `refund-reconciliation`
- `settlement-reconciliation`
- `fulfillment-monitoring`
- `return-monitoring`
- `dispute-monitoring`
- `operational-alerts`

## 3. Transactional Outbox & Delivery Semantics

### Data Model (`OutboxEvent`)
- Statuses: `PENDING`, `PROCESSING`, `PUBLISHED`, `FAILED`, `DEAD_LETTER`.
- Atomic creation: Domain services (`OrdersService`, `PaymentAllocationService`, etc.) call `OutboxService.recordEvent(tx, ...)` inside the same PostgreSQL `$transaction` as the business mutation.
- Concurrency-safe claiming: `OutboxService.claimBatch()` uses `FOR UPDATE SKIP LOCKED` to claim `PENDING`/`FAILED` events (where `availableAt <= NOW()`) or expired `PROCESSING` leases (`leaseExpiresAt < NOW()`), releasing the DB lock before publishing to Redis/BullMQ.
- Dead-lettering: Events exhausting `maxAttempts` transition to `DEAD_LETTER` and upsert an `OperationalAlert` (`OUTBOX`).

### Delivery Semantics
ReVendo provides **durable at-least-once delivery with idempotent consumers** (not true exactly-once).
- BullMQ jobs use stable job IDs (`outbox-<outboxEventId>`).
- Consumers wrap execution in `JobExecutionService.executeIdempotently()`, backed by PostgreSQL `JobExecution.jobKey` uniqueness.
- Even if the dispatcher crashes after `queue.add()` and before `markPublished()`, re-dispatching the expired lease is deduplicated by BullMQ `jobId` and `JobExecution.jobKey`.

## 4. Reconciliation & SLA Monitoring

### Reconciliation Schedules
- `RECONCILIATION_PAYMENT_INTERVAL_MS` (default `300000` / 5 min)
- `RECONCILIATION_REFUND_INTERVAL_MS` (default `300000` / 5 min)
- `RECONCILIATION_SETTLEMENT_INTERVAL_MS` (default `900000` / 15 min)
- `SLA_MONITOR_INTERVAL_MS` (default `300000` / 5 min)

### Financial Safety Boundaries
- `PAYOUTS_LIVE_ENABLED=false` and `REFUNDS_LIVE_ENABLED=false` remain strictly enforced.
- Reconciliation jobs never modify posted `JournalEntry` rows, never approve or execute refunds, never authorize settlements, and never execute real payouts.
- Discrepancies create `OperationalAlert` records and admin notifications for human review.

### SLA Policies (Unconfigured by Default)
Pending owner decisions (OD-01 through OD-43), the following SLA thresholds are **unset (`UNCONFIGURED`)** by default:
- `SLA_FULFILLMENT_PREP_HOURS`
- `SLA_FULFILLMENT_DELIVERY_HOURS`
- `SLA_RETURN_INSPECTION_HOURS`
- `SLA_DISPUTE_RESPONSE_HOURS`

When unset, `SlaMonitorService` records `status: 'UNCONFIGURED'` and surfaces `UNCONFIGURED` honestly in `/admin/operations` without inventing arbitrary deadlines.

## 5. Notification Architecture

- Persistent `Notification` model with `dedupeKey` uniqueness (`@unique`) so retries never duplicate in-app notifications.
- In-app notifications are the primary dependable channel (`emailStatus` is tracked separately as `NOT_APPLICABLE` unless a verified SMTP provider is configured).
- Authenticated API endpoints (`/api/v1/notifications`, `/unread-count`, `/:id`, `/:id/read`, `/read-bulk`) strictly enforce `recipientUserId === auth.user.id`.
- UI integration:
  - Buyer: Header `NotificationBellLink` + `/notifications`
  - Vendor: `/vendor/notifications` in `VendorLayout`
  - Admin: `/admin/operations` in `AdminLayout`

## 6. Health Checks & Observability

- `GET /api/v1/health/live`: Process liveness only (no external dependency checks).
- `GET /api/v1/health/ready`: Checks PostgreSQL (`SELECT 1`), Redis (`ping()`), and queue initialization; returns `503` if PostgreSQL is down or if `REDIS_REQUIRED=true` and Redis is down.
- `GET /api/v1/admin/operations/health` (Admin-only): Full dependency status, queue metrics, outbox backlog/age, recent reconciliations, open alerts, and SLA policy states.
- `correlationMiddleware` propagates `X-Correlation-Id` and `X-Request-Id` via `AsyncLocalStorage` into HTTP logs, `OutboxEvent.correlationId`, and `JobExecution.correlationId`, with `redactSensitive()` filtering secrets.

## 7. Failure Recovery Runbook

1. **Redis unavailable**:
   - *Symptom*: `dependencies.redis === 'error'`, outbox events accumulate in `PENDING`/`FAILED`.
   - *Safe Operator Action*: Restore Redis connectivity (`docker compose up -d redis` locally or verify managed Redis). Outbox dispatcher automatically resumes publishing `PENDING`/`FAILED` events.
2. **Worker unavailable**:
   - *Symptom*: `dependencies.workers === 'inactive' | 'degraded'`, queue `waiting` count grows.
   - *Safe Operator Action*: Verify `WORKERS_ENABLED=true` on the worker/API process and restart the worker process.
3. **Outbox backlog growing**:
   - *Symptom*: `outbox.pendingCount` and `oldestPendingAgeSeconds` increasing.
   - *Safe Operator Action*: Check Redis health and `OUTBOX_BATCH_SIZE` / `OUTBOX_POLL_INTERVAL_MS`. Investigate `lastError` on `FAILED` events.
4. **Stuck processing lease**:
   - *Symptom*: `outbox.expiredLeaseCount > 0`.
   - *Safe Operator Action*: Dispatcher automatically reclaims rows where `leaseExpiresAt < NOW()` on the next poll cycle.
5. **Dead-letter event**:
   - *Symptom*: `outbox.deadLetterCount > 0` and `OUTBOX` `OperationalAlert` open.
   - *Safe Operator Action*: Inspect `lastError` in `/admin/operations`, resolve underlying cause, then click **Requeue** (audited).
6. **Failed payment reconciliation**:
   - *Symptom*: `ReconciliationRun` status `FAILED` or open `PaymentReconciliationRecord`.
   - *Authorization*: Operator may trigger a manual scan; resolving ledger/payment discrepancies requires Finance Admin review.
7. **Failed refund reconciliation**:
   - *Symptom*: Open `RefundReconciliationRecord` alert.
   - *Authorization*: Finance Admin review required. Never manually force-execute a refund.
8. **Failed settlement reconciliation**:
   - *Symptom*: `PayoutInstruction` in `FAILED` state.
   - *Authorization*: Finance Admin review required. Live payouts remain disabled.
9. **Notification delivery failure**:
   - *Symptom*: `JobExecution` in `FAILED`/`DEAD_LETTER` on `notifications` queue.
   - *Safe Operator Action*: Inspect `lastError` and click **Retry Job** in `/admin/operations`.
10. **Repeated job retries**:
    - *Symptom*: `JobExecution` `attemptCount` climbing or `QUEUE` `OperationalAlert` open.
    - *Safe Operator Action*: Inspect correlation ID in structured logs, fix root cause, and retry or requeue once safe.

## 8. Local Development & Testing

```powershell
# Start Postgres & Redis (when Docker is available)
docker compose up -d postgres redis

# Apply migrations & generate Prisma client
npx prisma migrate deploy --schema prisma/schema.prisma
npx prisma generate --schema prisma/schema.prisma

# Typecheck, lint, unit & integration tests
npm run typecheck
npm run lint
npm run test
npm run test:integration
```
