# Database (Phase 1 foundation)

## Schema scope

`prisma/schema.prisma` models: `User`, `SellerProfile`, `Category`, `Product`,
`ProductImage`, `Session`, `AuditLog`, `IdempotencyKey`, `SystemSetting`.

Deliberately deferred: addresses, carts, orders, payments, refunds, commission rules,
seller earnings, ledger entries, payout accounts/payouts, disputes, reviews, wishlists.
They are introduced incrementally with reviewed migrations (see `docs/architecture.md`).

## Conventions

- PostgreSQL 16+, UTF-8 encoding, all timestamps `TIMESTAMP(3)` treated as UTC.
- IDs `cuid()` `VARCHAR(30)`; opaque and non-sequential.
- Money: `BIGINT` minor units + `currency CHAR(3) DEFAULT 'KES'`. App enforces KES-only
  in Phase 1 (`CurrencySchema`). No floats anywhere in the money path.
- Product archive via `status = ARCHIVED`; no hard delete after a sale. Images cascade
  with their product (cleanup scope); everything else uses `Restrict`/`SetNull` so
  financial and audit history cannot vanish via cascade.
- Plain unique constraints + indexes in the foundation baseline. Partial unique indexes
  (e.g., one primary image per product) and PostgreSQL `tsvector` + GIN full-text search
  indexes are deferred to the Catalog phase.

## Key indexes

- `User(email)`, `User(phone)`, `User(role, createdAt)`.
- `SellerProfile(userId UNIQUE)`, `(status, createdAt)`.
- `Category(slug UNIQUE)`, `(parentId, sortOrder)`.
- `Product(status, categoryId, createdAt)`, `(sellerId, status)`, `(status, priceMinor)`.
- `ProductImage(productId, position UNIQUE)`, `(productId)`.
- `Session(tokenHash UNIQUE)`, `(userId, expiresAt)`.
- `AuditLog(entityType, entityId)`, `(actorId, createdAt)`.
- `IdempotencyKey(expiresAt)`, `(ownerType, ownerId)`.

## Migration workflow

1. Edit `prisma/schema.prisma`.
2. Review SQL: `npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script` (no DB needed) or `npm run db:migrate` against local PostgreSQL.
3. Inspect migration status: `npx prisma migrate status --schema prisma/schema.prisma`.
4. Commit `prisma/migrations/<name>/migration.sql` — never edit an already-applied migration.
5. `npm run db:generate` + `npx prisma validate --schema prisma/schema.prisma`.

**Phase 1.1 transition note:** The initial MySQL baseline (`20251012000000_phase1_foundation`) was confirmed unapplied (no live MySQL database or data existed) and was replaced in-place with a PostgreSQL-compatible baseline. Never reset or drop persistent PostgreSQL volumes (`revendo_postgres_data`) in shared or production-like environments.

Seed (`apps/api/prisma/seed.ts`) stays empty in Phase 1: no fake users, secrets, or transactions.
