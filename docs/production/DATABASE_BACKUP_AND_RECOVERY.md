# ReVendo Database Backup and Recovery Strategy

**Phase:** 7.4 — Production Readiness & Operational Hardening  
**Database Engine:** PostgreSQL 16+ (Prisma 6 ORM, 19 migrations)

## 1. Automated Backup Expectations

Production PostgreSQL must run on a managed service (or hardened dedicated host) with two complementary backup layers:
1. **Continuous WAL Archiving / Point-in-Time Recovery (PITR):** Enables recovery to any second within the retention window to minimize data loss during logical corruption or accidental mutation.
2. **Scheduled Logical/Physical Snapshots:** Automated daily full snapshots (`pg_dump -Fc` or managed volume snapshots) stored in a separate failure domain / object-storage bucket.

## 2. Proposed Backup Frequency & Retention (Owner Decisions Required)

| Parameter | Recommended Baseline | High-Volume Financial Option | Status |
| --- | --- | --- | --- |
| Full Snapshot Frequency | Daily (02:00 EAT / 23:00 UTC) | Every 6–12 hours | Proposed (Owner Decision) |
| WAL / PITR Granularity | Continuous (5-minute archive timeout) | Continuous (1-minute archive timeout) | Proposed (Owner Decision) |
| Hot / PITR Retention | 7–14 days | 30 days | Proposed (Owner Decision) |
| Monthly / Cold Archive | 1 year | 7 years (for financial ledger & audit logs) | Proposed (Kenyan Tax/Legal Review) |
| **RPO (Recovery Point Objective)** | <= 5 minutes (PITR) | <= 1 minute (PITR) | **Unapproved — Owner Decision** |
| **RTO (Recovery Time Objective)** | <= 60 minutes | <= 30 minutes | **Unapproved — Owner Decision** |

## 3. Encryption & Access Restrictions

- **At Rest:** AES-256 encryption for database volumes, WAL archives, and `pg_dump` artifacts using managed KMS keys.
- **In Transit:** TLS (`sslmode=require` or `verify-full`) for all client, backup, and replication connections.
- **Access Control:** Backup storage must be write-once/immutable (Object Lock / retention lock) where supported. Production database credentials and backup decryption keys must be restricted to authorized operations personnel with MFA and audit logging.

## 4. Recovery & Verification Procedures

1. **Never restore over an active production database.** Provision a new target instance or temporary verification database.
2. **Restore:** Use managed PITR restore to target timestamp, or `pg_restore --no-owner --no-privileges -d <target_db> <dump_file>`.
3. **Verify:**
   - Confirm all Prisma migrations in `_prisma_migrations` have `finished_at IS NOT NULL AND rolled_back_at IS NULL`.
   - Verify financial ledger balance invariant (`SUM(debitMinor) = SUM(creditMinor)` per `JournalEntry`).
   - Verify inventory reservation invariant (`0 <= reservedStock <= physicalStock` on `ProductOffer`).
   - Verify `OutboxEvent` and `AuditLog` continuity.
4. **Automated Non-Production Verification Utility:** `scripts/verify-db-recovery.mjs` performs end-to-end `pg_dump` -> `CREATE DATABASE` -> `pg_restore` -> invariant verification against local non-production databases and refuses `NODE_ENV=production` or non-local targets.
