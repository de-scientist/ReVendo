# ADR-012: Background Processing & Reconciliation

**Status:** Accepted (Phase 5)  
**Domain:** Reliability & Operations (Section 7)

## Context
Transactional commerce requires reservation expiry, asynchronous payment webhook processing, active payment status polling, settlement hold releases, and notifications.

## Problem
How should asynchronous and scheduled workloads be executed reliably without risking lost state or open DB transactions?

## Options Considered
1. **In-Process `setTimeout` / `node-cron` Only:** Run timers in NestJS HTTP process memory.
   - *Pros:* No extra infrastructure.
   - *Cons:* Lost on process restart/deploy; duplicates across multiple API replicas.
2. **Redis + BullMQ Workers Backed by PostgreSQL State:**
   - Redis + BullMQ handles job scheduling, exponential-backoff retries, concurrency, and DLQs.
   - Every job is **idempotent** and reads/writes authoritative state in PostgreSQL.
   - *Pros:* Survives restarts, scales horizontally, already available in `docker-compose.yml` (`Redis 7`).
   - *Cons:* Requires Redis availability; mitigated by DB-backed sweeper fallbacks.

## Recommended Decision
Adopt **Option 2: Redis + BullMQ Workers with PostgreSQL as Source of Truth**.

## Consequences & Risks
- Redis eviction or downtime cannot corrupt orders, stock, or ledger balances because all durable state and idempotency keys (`LedgerTransaction.sourceKey`, `PaymentEvent`) live in PostgreSQL.

## Future Migration Considerations
Workers can be split into a dedicated NestJS worker process (`apps/api` worker entrypoint) in production without changing queue contracts.
