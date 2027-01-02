# ReVendo Alerting and Incident Thresholds

**Phase:** 7.4 — Production Readiness & Operational Hardening

## 1. Alert Categories & Proposed Thresholds

All numeric thresholds below are **proposed operational defaults**; formal SLOs and SLA commitments require owner approval (see [OWNER_DECISIONS_REGISTER.md](../production/OWNER_DECISIONS_REGISTER.md)).

| Alert Condition | Detection Source | Proposed Threshold (Configurable) | Severity |
| --- | --- | --- | --- |
| **API Unavailable** | External synthetic probe on `GET /api/v1/health/ready` | 2 consecutive failed probes (HTTP != 200 or timeout) | **SEV-1** |
| **Database Unavailable** | `GET /api/v1/health/ready` (`checks.database = error`) | Immediate on any readiness failure | **SEV-1** |
| **Redis Unavailable** | `GET /api/v1/health/ready` (`checks.redis = error`) | Immediate when `REDIS_REQUIRED=true` | **SEV-1 / SEV-2** |
| **Queue Backlog** | `GET /api/v1/admin/operations/health` (`queues[].waiting`) | `waiting > 100` for > 5 minutes (Owner configurable) | **SEV-2** |
| **Repeated Worker Failures** | `JobExecution` (`status = FAILED` or `DEAD_LETTER`) | `>= 5` failures in 15 minutes | **SEV-2** |
| **Dead-Letter Growth** | `OutboxEvent` (`status = DEAD_LETTER`) & `JobExecution` | Any new `DEAD_LETTER` in financial/fulfillment queues | **SEV-2** |
| **Outbox Delivery Delays** | `OutboxEvent` (`status = PENDING`, `createdAt` age) | Pending age > 60 seconds | **SEV-2** |
| **Payment / Refund / Settlement Discrepancy** | `FinancialReconciliationRecord` (`MISMATCH` / `RECONCILIATION_REQUIRED`) & `OperationalAlert` | Immediate on any financial mismatch | **SEV-1 / SEV-2** |
| **Inventory Integrity Violation** | `ProductOffer` (`reservedQuantity < 0` or `> stockQuantity`) | Immediate on any violation | **SEV-1** |
| **Suspicious Admin Activity** | `AuditLog` (`ADMIN_PERMISSIONS_UPDATED`, `ADMIN_ACCOUNT_SUSPENDED`, `AUTHORIZATION_DENIED`) | Unexpected permission grant or burst of `403` denials | **SEV-2** |

## 2. SLA Thresholds (Awaiting Owner Approval)

`SLA_FULFILLMENT_PREP_HOURS`, `SLA_FULFILLMENT_DELIVERY_HOURS`, `SLA_RETURN_INSPECTION_HOURS`, and `SLA_DISPUTE_RESPONSE_HOURS` are intentionally unset (`undefined`) in `env.ts` until approved by the business owner.
