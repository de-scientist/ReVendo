# ReVendo Business Continuity Plan

**Phase:** 7.4 — Production Readiness & Operational Hardening

## 1. Continuity Objectives

ReVendo's critical business functions are: (1) PostgreSQL transactional & financial ledger integrity, (2) Order/inventory state consistency, (3) Background reconciliation & notification processing, and (4) Storefront/API availability.

## 2. Continuity & Recovery Posture

- **Database Loss / Corruption:** Recover via managed PITR or `pg_restore` into a clean instance (see [DATABASE_BACKUP_AND_RECOVERY.md](../production/DATABASE_BACKUP_AND_RECOVERY.md)). RPO and RTO targets await formal owner approval (`OD-04`).
- **Redis Outage:** API degrades gracefully for non-queue paths; `OutboxEvent` rows remain safely persisted in PostgreSQL until Redis recovers and `OutboxDispatcherService` resumes publishing.
- **Worker Outage:** Scale or restart `dist/worker.js`; `JobExecution` idempotency prevents duplicate financial/inventory side effects on replay.
- **Financial Anomaly:** Freeze settlement approvals and keep/revert `PAYMENTS_LIVE_ENABLED=false` / `PAYOUTS_LIVE_ENABLED=false` until `FinancialReconciliationRecord` mismatches are resolved.
