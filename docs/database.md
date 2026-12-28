# Database (Phase 1 + Phase 2.1 foundation)

## Schema scope

`prisma/schema.prisma` models: `User`, `SellerProfile`, `Shop`, `VendorApplication`, `Category`, `Brand`,
`CategoryAttributeDefinition`, `Product`, `ProductSpecificationValue`, `ProductOffer`, `Session`, `AccountToken`,
`AuditLog`, `IdempotencyKey`, `SystemSetting`.

Phase 3.4 additions (`20261228130500_phase3_4_vendor_product_offers`):
- Added `ProductOffer` (`ProductOfferCondition`, `ProductOfferStatus`, `WarrantyType`, `ReturnPolicyType`) with `ON DELETE RESTRICT` links to `SellerProfile`, `Shop`, and `Product`.
- Enforced `@@unique([sellerProfileId, vendorSku])`, partial unique index `ProductOffer_shopId_productId_condition_non_archived_key` (`WHERE "status" <> 'ARCHIVED'`), and check constraints `"priceMinor" > 0` and `"stockQuantity" >= 0`.
- See `docs/vendor-product-offers.md` for full offer lifecycle and commercial invariants.

Phase 3.3 additions (`20261228113000_phase3_3_categories_and_canonical_products`):
- Evolved `Category` (`CategoryStatus`: `DRAFT`, `ACTIVE`, `ARCHIVED`, `description`, `archivedAt`) and `Product` (`ProductStatus`: `DRAFT`, `ACTIVE`, `ARCHIVED`) from empty Phase 1 placeholders into the canonical catalogue foundation (no vendor/commercial fields on `Product`).
- Added `Brand` (`BrandStatus`: `ACTIVE`, `INACTIVE`), `CategoryAttributeDefinition` (`AttributeDataType`: `STRING`, `NUMBER`, `BOOLEAN`, `ENUM`), and `ProductSpecificationValue`.
- See `docs/product-catalogue.md` for full category hierarchy, canonical identity, and specification rules.

Phase 2.1 additions (`20261227062500_phase2_1_identity_foundation`):
- `UserStatus` enum (`PENDING_VERIFICATION`, `ACTIVE`, `SUSPENDED`, `DEACTIVATED`) and `SUPPORT` value on `UserRole`.
- `User` lifecycle fields: `status`, `suspendedAt`, `deactivatedAt`, `lastLoginAt`.
- `Session` tracking fields: `lastUsedAt`, `revokedReason`.
- `AccountToken` model and `AccountTokenPurpose` enum (`EMAIL_VERIFICATION`, `PASSWORD_RESET`) for hashed single-use verification and recovery tokens.
- See `docs/identity-architecture.md` for full identity and capability rules.

Deliberately deferred: addresses, carts, orders, payments, refunds, commission rules,
seller earnings, ledger entries, payout accounts/payouts, disputes, reviews, wishlists.
They are introduced incrementally with reviewed migrations (see `docs/architecture.md`).

## Conventions

- PostgreSQL 16+ (Docker/CI use `postgres:16-alpine`; Phase 1.3 runtime verification also passed on local PostgreSQL 18.6), UTF-8 encoding, all timestamps `TIMESTAMP(3)` treated as UTC.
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

- `User(email)`, `User(phone)`, `User(role, createdAt)`, `User(status, createdAt)`.
- `SellerProfile(userId UNIQUE)`, `(status, createdAt)`.
- `Category(slug UNIQUE)`, `(parentId, sortOrder)`.
- `Product(status, categoryId, createdAt)`, `(sellerId, status)`, `(status, priceMinor)`.
- `ProductImage(productId, position UNIQUE)`, `(productId)`.
- `Session(tokenHash UNIQUE)`, `(userId, expiresAt)`, `(userId, revokedAt, expiresAt)`.
- `AccountToken(tokenHash UNIQUE)`, `(userId, purpose, expiresAt)`, `(expiresAt)`.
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

## NestJS Prisma integration (Phase 1.2)

- **`PrismaService`** (`apps/api/src/database/prisma.service.ts`): Injectable NestJS service extending the generated `PrismaClient`. Implements `OnModuleInit` (`$connect()`) and `OnModuleDestroy` (`$disconnect()`). Connection and disconnection errors are sanitized via `sanitizeDatabaseError()` so PostgreSQL URLs and credential parameters are never leaked in logs or thrown messages.
- **`DatabaseModule`** (`apps/api/src/database/database.module.ts`): Registers and exports a single application-wide `PrismaService` instance. Imported by `AppModule` and explicitly imported by feature modules (such as `HealthModule`) that require database access. Future modules should inject `PrismaService` rather than instantiating `PrismaClient` directly.
- **Graceful shutdown**: `apps/api/src/main.ts` enables NestJS shutdown hooks (`app.enableShutdownHooks()`), ensuring `PrismaService.onModuleDestroy()` disconnects cleanly on process termination signals without conflicting custom signal handlers.
- **Readiness vs. liveness**: `HealthService` (`apps/api/src/health/health.service.ts`) injects `PrismaService` and runs `await this.prisma.$queryRaw\`SELECT 1\`` for `GET /api/v1/health/ready` (returning HTTP 200 when ready or HTTP 503 when PostgreSQL is unavailable, without exposing credentials or raw errors). `GET /api/v1/health` and `GET /api/v1/health/live` report process liveness independently of database availability.

## Transaction access pattern

Future transactional services should use Prisma's interactive transaction API with the transaction-scoped client `tx`:

```typescript
await this.prisma.$transaction(async (tx) => {
  // All related reads/writes that must succeed or fail together use `tx`, not `this.prisma`.
});
```

Guidelines for Phase 2+ modules (orders, payments, commission, ledger, payouts):

- Use transactions whenever multiple database writes must commit or roll back atomically (for example, recording a payment confirmation alongside order status and ledger entries).
- Always pass and use the transaction-scoped `tx` client inside the callback; calling `this.prisma` inside the callback runs outside the transaction.
- Never hold external network calls (such as M-Pesa Daraja requests, Cloudinary uploads, or SMTP delivery) open inside a database transaction; commit database state transitions first or coordinate via idempotency keys and background jobs.

## Environment separation & runtime verification (Phase 1.3)

| Environment | Database target | Credentials | Purpose |
|---|---|---|---|
| **Development** | Dedicated local PostgreSQL database (Docker `postgres:16-alpine` or local PostgreSQL service) | Local-only `.env` (gitignored) | Local API runtime & schema development |
| **Test (Unit)** | None (mocked `$connect`, `$disconnect`, `$queryRaw`) | N/A | Fast deterministic unit tests (`npm test`) |
| **Test (Integration)** | Dedicated disposable database (e.g. `revendo_phase13_test`) | Dedicated non-superuser role | Real PostgreSQL migration, readiness, outage/recovery, and shutdown tests (`npm run test:integration`) |
| **CI** | Ephemeral `postgres:16-alpine` service container (`revendo_ci`) | CI-only credentials in `.github/workflows/ci.yml` | Automated PR/push verification |
| **Production** | Managed PostgreSQL | Hosting secret manager only (never in `.env` or CI) | Production workloads (not deployed in Phase 1) |

### Safe database creation & migration verification

1. Create a dedicated role and empty database rather than reusing an existing or shared database:
   ```sql
   CREATE ROLE revendo WITH LOGIN PASSWORD '<local-only-password>';
   CREATE DATABASE revendo_phase13_test OWNER revendo ENCODING 'UTF8';
   ```
2. Generate Prisma Client and validate the schema:
   ```powershell
   npm run db:generate
   npx prisma validate --schema prisma/schema.prisma
   ```
3. Apply existing migrations without resetting history:
   ```powershell
   npx prisma migrate deploy --schema prisma/schema.prisma
   npx prisma migrate status --schema prisma/schema.prisma
   ```
4. Run PostgreSQL integration tests against the disposable database:
   ```powershell
   $env:DATABASE_URL = "postgresql://revendo:<local-only-password>@localhost:5432/revendo_phase13_test"
   npm run test:integration
   ```
5. Preserve data and volumes during routine stops (`docker compose down` without `-v`). Never run `prisma migrate reset` or `DROP DATABASE` against shared or production-like databases.

## Phase 2.5 verification note

No schema changes or new migrations were required in Phase 2.5. All 2 applied migrations (`20251012000000_phase1_foundation` and `20261227062500_phase2_1_identity_foundation`) remain forward-only and up to date.

## Phase 3.1 additions (`20261228085000_phase3_1_vendor_onboarding`)

- `VendorApplicationStatus` enum (`DRAFT`, `PENDING_REVIEW`, `APPROVED`, `REJECTED`, `SUSPENDED`, `WITHDRAWN`).
- `VendorApplication` model (`userId UNIQUE`, `businessName`, `businessDescription`, `businessLocation`, `county`, `town`, `businessEmail`, `businessPhone`, `businessRegistrationNumber`, `supportingDocuments`, `status`, review/rejection/suspension/withdrawal metadata) with `RESTRICT` on `userId` and `SET NULL` on `reviewedByUserId`.
- Indexes on `VendorApplication(status, createdAt)` and `VendorApplication(county, town)`.
- See `docs/vendor-onboarding.md` for state transitions, authorization rules, and compliance review notes.

## Phase 3.2 additions (`20261228093000_phase3_2_vendor_shops`)

- `ShopStatus` enum (`DRAFT`, `ACTIVE`, `SUSPENDED`, `CLOSED`).
- `Shop` model (`sellerProfileId UNIQUE`, `name`, `slug UNIQUE`, `shortDescription`, `description`, `logoMediaId`, `bannerMediaId`, `county`, `town`, `publicEmail`, `publicPhone`, `status`, `publishedAt`, `suspendedAt`, `suspendedByUserId`, `suspensionReason`, `closedAt`, `closedReason`) with `RESTRICT` on `sellerProfileId` and `SET NULL` on `suspendedByUserId`.
- Indexes on `Shop(status, createdAt)`, `Shop(status, county, town)`, and `Shop(status, name)`.
- See `docs/vendor-shops.md` for shop lifecycle, slug strategy, ownership, and discovery contracts.
