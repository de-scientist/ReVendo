# ReVendo Background Worker Operations

**Phase:** 7.4 — Production Readiness & Operational Hardening  
**Implementation:** `apps/api/src/worker.ts`, `apps/api/src/queue/queue.service.ts`, `apps/api/src/outbox/outbox-dispatcher.service.ts`, `apps/api/src/jobs/job-execution.service.ts`

## 1. Authoritative BullMQ Queues (9 Queues)

Defined in `packages/contracts/src/operations.ts` (`QUEUE_NAMES`):
1. `outbox-dispatch`
2. `notifications`
3. `payment-reconciliation`
4. `refund-reconciliation`
5. `settlement-reconciliation`
6. `fulfillment-monitoring`
7. `return-monitoring`
8. `dispute-monitoring`
9. `operational-alerts`

## 2. Process Separation & Startup

In production, run the HTTP API and background workers as separate processes:
- **API Process:** `node dist/main.js` with `PROCESS_ROLE=api` (sets `WORKERS_ENABLED=false` by default).
- **Worker Process:** `node dist/worker.js` with `PROCESS_ROLE=worker` (sets `WORKERS_ENABLED=true` and `REDIS_REQUIRED=true` in `NODE_ENV=production`).

## 3. Reliability, Idempotency & Retry Controls

- **Transactional Outbox:** Domain services write `OutboxEvent` rows inside the same PostgreSQL transaction as business state changes. `OutboxDispatcherService` claims batches using database leases (`lockedUntil`, `OUTBOX_LEASE_SECONDS=60`) and publishes to BullMQ with deterministic `jobId: outbox-${event.id}`.
- **Idempotent Execution:** `JobExecutionService.executeIdempotently()` enforces a PostgreSQL `JobExecution` state machine (`jobKey` unique constraint). Duplicate deliveries of `COMPLETED` jobs are skipped (`skippedDuplicate: true`); concurrent `PROCESSING` jobs are blocked unless the lock is stale (`2 * QUEUE_JOB_TIMEOUT_MS`).
- **Bounded Retries & Backoff:** `buildDefaultJobOptions()` configures `attempts: QUEUE_JOB_MAX_ATTEMPTS` (default `5`) and exponential backoff (`QUEUE_JOB_BACKOFF_MS`, default `2000 ms`). Exhausted jobs remain visible in `DEAD_LETTER` / `FAILED` state and trigger operational visibility—they are never silently discarded.
- **Graceful Shutdown:** `QueueService.onModuleDestroy()` closes all BullMQ `Worker` and `Queue` instances cleanly, and `RedisService.onModuleDestroy()` quits Redis connections. Configure container termination grace period `>= 35s` (exceeding `QUEUE_JOB_TIMEOUT_MS=30000`).
- **Manual Retry Controls:** Authorized admins (`ADMIN_OPERATIONS_MANAGE`) can requeue dead-lettered outbox events (`POST /api/v1/admin/operations/outbox/:id/requeue`) or retry failed job executions (`POST /api/v1/admin/operations/jobs/:id/retry`). Financial actions remain protected by idempotency and reconciliation checks.
