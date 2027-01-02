# ReVendo Database Migration Policy

**Phase:** 7.4 — Production Readiness & Operational Hardening  
**Current Migration Count:** 19 migrations (up to `20261231120000_phase7_3_granular_admin_permissions`)

## 1. Release-Controlled Migration Rules

1. **No Unreviewed Schema Changes:** All schema changes must be authored as Prisma migrations (`prisma/migrations/*`) and reviewed in pull requests. `prisma db push` is strictly forbidden in staging and production.
2. **Pre-Migration Backup:** Before running `prisma migrate deploy` in staging or production, take a verified pre-migration snapshot/checkpoint and record the backup ID.
3. **Schema Compatibility (Expand-Contract):** Prefer backward-compatible additive migrations (nullable columns, new tables/indexes) so running application instances do not break during rolling deployments. Destructive column/table drops require a two-release deprecation cycle.
4. **Authorization:** Production migrations require explicit release authorization and must be executed from a controlled CI/CD job or bastion session—never ad-hoc from a developer laptop.

## 2. Execution & Post-Migration Verification

```bash
npx prisma migrate status --schema prisma/schema.prisma
npx prisma migrate deploy --schema prisma/schema.prisma
npx prisma migrate status --schema prisma/schema.prisma
```

After `migrate deploy`:
- Verify `Database schema is up to date!` with zero pending or failed migrations.
- Verify `GET /api/v1/health/ready` returns HTTP `200`.
- Verify custom PostgreSQL triggers/constraints (e.g., Phase 6.8 `JournalEntry`/`JournalLine` immutability) remain intact.

## 3. Failure Handling & Rollback Limitations

- **Prisma migrations are not automatically reversible.** Dropping tables/columns or altering enum values in PostgreSQL cannot be safely undone without data loss.
- **Forward Recovery Preferred:** If a migration fails mid-apply or introduces a bug post-deploy:
  1. Halt application traffic / roll back application code if backward-compatible.
  2. Author a **forward-fix migration** (or `prisma migrate resolve` only after manual DB inspection and repair).
  3. Only restore from the pre-migration backup if data corruption occurred and forward recovery is impossible (recognizing that transactions between the backup and failure would need reconciliation).
