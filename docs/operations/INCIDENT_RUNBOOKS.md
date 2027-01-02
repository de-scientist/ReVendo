# ReVendo Incident Runbooks

**Phase:** 7.4 — Production Readiness & Operational Hardening

Each scenario below follows **Detection -> Severity -> Containment -> Evidence -> Investigation -> Recovery -> Verification -> Escalation/Closure** (see [INCIDENT_RESPONSE_PLAN.md](./INCIDENT_RESPONSE_PLAN.md)).

1. **API Outage (SEV-1):** Detected via `/api/v1/health/ready` != 200. Check process logs, recent deploy, and dependency health; roll back or restart API instances; verify `200` on `/health/ready`.
2. **Database Outage (SEV-1):** Detected via `checks.database = error`. Halt writes/workers, inspect managed Postgres status and connections, fail over or restore to new instance if corrupted, verify `19` migrations & ledger invariants.
3. **Redis Outage (SEV-1/2):** Detected via `checks.redis = error`. `OutboxEvent` buffers safely in Postgres. Restore Redis (`noeviction`), verify `PING`, confirm `OutboxDispatcherService` drains backlog.
4. **Background Worker Failure (SEV-2):** Detected via `workers = inactive/degraded` or `JobExecution` failures. Inspect `GET /admin/operations/jobs` and logs, fix root cause, restart `dist/worker.js`, retry safe failed jobs via `POST /admin/operations/jobs/:id/retry`.
5. **Suspected Account Compromise (SEV-1/2):** Suspend user (`POST /admin/accounts/:id/suspend`), revoke all sessions (`POST /admin/accounts/:id/revoke-sessions`), preserve `AuditLog`, notify user after verification.
6. **Administrator Privilege Abuse (SEV-1):** Independent admin suspends actor and revokes sessions, audits `AuditLog` (`ADMIN_PERMISSIONS_UPDATED`, financial approvals), reviews all recent actions, escalates to owner/legal.
7. **Payment Reconciliation Discrepancy (SEV-1/2):** Detected via `payment-reconciliation` / `OperationalAlert`. Freeze affected order/settlement, inspect `PaymentEvent` vs provider status, resolve via `FinancialReconciliationRecord`, never manually forge `JournalEntry`.
8. **Refund Reconciliation Discrepancy (SEV-1/2):** Freeze settlement/payouts for affected order, compare `Refund` vs provider evidence, reconcile before any re-execution.
9. **Settlement Discrepancy (SEV-1):** Block `Settlement` batch, audit `JournalLine` vs `PayoutInstruction`, require dual finance maker/checker review.
10. **Inventory Inconsistency (SEV-1):** Query `ProductOffer` where `reservedQuantity < 0 OR reservedQuantity > stockQuantity` and `InventoryReservation`; halt affected offer if needed and reconcile against active orders.
11. **Suspected Data Breach (SEV-1):** Isolate compromised host/credentials, rotate secrets (`SECRETS_MANAGEMENT.md`), preserve logs/`AuditLog`, escalate immediately to owner and **Kenyan legal counsel** (`LEG-01`).
12. **Failed Deployment (SEV-1/2):** Execute [ROLLBACK_AND_RECOVERY_RUNBOOK.md](../production/ROLLBACK_AND_RECOVERY_RUNBOOK.md), verify `/health/ready`, inspect logs.
13. **Database Migration Failure (SEV-1):** Stop deploy immediately, preserve DB state, assess forward-fix vs pre-migration restore (`DATABASE_MIGRATION_POLICY.md`).
