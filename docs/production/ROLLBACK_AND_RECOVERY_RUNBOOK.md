# ReVendo Rollback and Recovery Runbook

**Phase:** 7.4 — Production Readiness & Operational Hardening

## 1. Application Rollback

1. **Web / API / Worker:** Re-deploy the previous known-good container/build artifact for `@revendo/web`, `@revendo/api` (`main.js`), and `@revendo/api` (`worker.js`).
2. **Verify Readiness:** Confirm `GET /api/v1/health/ready` returns HTTP `200` and BullMQ workers reconnect cleanly to Redis.
3. **Financial Safety:** If a release caused anomalous payment, refund, or payout behavior, immediately disable affected operational triggers or revert `PAYMENT_PRODUCTION_AUTHORIZED=false` / `PAYMENTS_LIVE_ENABLED=false` (if ever enabled) and freeze settlement approvals.

## 2. Database Migration Rollback Limitations

- **Do NOT blindly run `down` SQL scripts against production.** Prisma migrations are forward-only; destructive rollbacks risk irreversible data loss.
- **Backward-Compatible Schema:** If the failed release only added nullable columns or new tables, roll back the application binaries first while leaving the schema intact.
- **Forward Recovery:** Author and deploy a tested forward-fix migration.
- **Point-in-Time Restore (Last Resort):** If data corruption occurred, place the platform in maintenance mode, restore the pre-migration backup to a **new** PostgreSQL instance, reconcile any interim outbox/payment events, and cut over `DATABASE_URL`.
