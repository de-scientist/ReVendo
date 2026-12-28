# Phase 3.3 — Categories and Canonical Product Architecture

## 1. Core Architectural Principle

ReVendo separates **canonical product identity** from **vendor commercial offers**:

> One canonical `Product` can have multiple `ProductOffer` records in subsequent phases. A vendor's price, stock, condition, warranty, fulfilment arrangements, and commercial terms must never be embedded in the canonical `Product` entity.

- `Category`, `Brand`, `CategoryAttributeDefinition`, `Product`, and `ProductSpecificationValue` are **platform-governed** entities managed exclusively by `ADMIN` users.
- `Product` has **no** `sellerId`, `shopId`, `priceMinor`, `stock`, `condition`, `warranty`, or `returnPolicy`.
- Commercial/vendor-specific specification keys (`price`, `stock`, `quantity`, `condition`, `warranty`, `return_policy`, `vendor`, `shop`, etc.) are explicitly rejected from `CategoryAttributeDefinition` and `ProductSpecificationValue`.

---

## 2. Category Architecture & Hierarchy Rules

### 2.1 Model (`Category` & `CategoryStatus`)

- `status`: `CategoryStatus` (`DRAFT`, `ACTIVE`, `ARCHIVED`), defaulting to `DRAFT`.
- `parentId`: nullable self-relation (`CategoryTree`) with `onDelete: Restrict`.
- `slug`: unique (`VARCHAR(140)`), lowercase alphanumeric with single hyphens.
- `sortOrder`: integer ordering within sibling groups.
- `archivedAt`: timestamp recorded when archived.
- Indexed on `(parentId, sortOrder)`, `(status, sortOrder)`, `(status, parentId, sortOrder)`, and `(name)`.

### 2.2 Hierarchy & Classification Policy

1. **Root & Child Categories**: Root categories have `parentId = null`; child categories reference an existing non-archived parent.
2. **Cycle Prevention**: Self-parenting (`parentId === id`) and circular ancestor chains are rejected with `400 BadRequestException`.
3. **Leaf-Category Placement Policy**: Canonical products may only be assigned to **ACTIVE leaf categories** (categories with `status = ACTIVE` and zero non-archived child categories). Conversely, a category that already contains products cannot become a parent of child categories.
4. **Non-Destructive Archival**:
   - Categories are never hard-deleted via the API.
   - Archiving is blocked (`409 ConflictException`) if the category has any non-archived child categories or non-archived products.
   - Archived categories cannot receive new products or be edited until reactivated (`POST /api/v1/admin/categories/:categoryId/reactivate`).
   - Reactivating a child category whose parent is `ARCHIVED` is blocked (`409 ConflictException`).

### 2.3 Idempotent Seed (`apps/api/prisma/seed.ts`)

`npm run db:seed` populates initial Kenya-first IT & computer equipment categories (Computers, Computer Components, Monitors and Displays, Networking, Peripherals and Accessories, Printers and Scanners, Servers and Storage, Software and Licensing, Power and Backup) and common IT brands only when their `slug` does not already exist. Subsequent seed runs never overwrite administrator-modified records.

---

## 3. Brand Representation Decision

ReVendo models `Brand` as a normalized entity (`Brand` + `BrandStatus`: `ACTIVE`, `INACTIVE`) rather than a free-text string on `Product`:

- Prevents casing/spelling fragmentation (`Lenovo` vs `lenovo` vs `LENOVO`) via unique `normalizedName` and unique `slug`.
- Supports `logoMediaId` (opaque `MediaReferenceIdSchema`), `description`, and `ACTIVE`/`INACTIVE` lifecycle.
- Enables composite `(brandId, normalizedMpn)` uniqueness and reliable `(brandId, normalizedModel)` duplicate detection.
- Emits `BRAND_CREATED` and `BRAND_UPDATED` audit events.
- Contains zero vendor or commercial fields.

---

## 4. Canonical Product Architecture & Identity

### 4.1 Lifecycle (`ProductStatus`)

- `DRAFT` (initial state for all newly created canonical products)
- `ACTIVE` (published by an `ADMIN`; eligible to receive vendor `ProductOffer` listings in Phase 3.4)
- `ARCHIVED` (soft-retired; cannot be edited or re-published; cannot receive new vendor offers in Phase 3.4)

### 4.2 Duplicate Detection & Uniqueness Rules

IT hardware often has multiple legitimate configurations of the same model name (e.g., *Lenovo ThinkPad T14 Gen 5* with Core Ultra 5 / 16 GB vs Core Ultra 7 / 32 GB), and not every accessory has a GTIN or MPN. Therefore:

1. `slug` is globally unique.
2. `gtin` (8, 12, 13, or 14 digits), when provided, is globally unique (`@unique` nullable column).
3. `(brandId, normalizedMpn)`, when `manufacturerPartNumber` is provided, is unique (`@@unique([brandId, normalizedMpn])`).
4. When **neither** `gtin` nor `manufacturerPartNumber` is provided, creating a second non-archived product with the same `(brandId, normalizedModel)` that also lacks `gtin` and `mpn` is rejected with `409 ConflictException`.

Ambiguous collisions always return `409 Conflict` rather than silently merging records.

---

## 5. Product Specification Architecture

ReVendo uses **normalized, category-scoped attribute definitions** (`CategoryAttributeDefinition`) paired with **typed specification values** (`ProductSpecificationValue`):

- **Supported `AttributeDataType` values**: `STRING`, `NUMBER`, `BOOLEAN`, `ENUM` (with `allowedValues: string[]`).
- **Trade-off**: Compared to an unvalidated JSON blob on `Product`, normalized definitions + typed value columns (`valueString`, `valueNumber`, `valueBoolean`) require one join on read, but provide strict type/enum validation, preserve units (`GB`, `in`, `Hz`, `W`), support indexed future filtering, and allow administrators to add new specifications per category at runtime without schema migrations.
- **Required Attributes**: Draft products can be saved incrementally, while `POST /api/v1/admin/products/:productId/publish` enforces that all `isRequired: true` attribute definitions on the product's category have values.

---

## 6. API Endpoints & Contracts

All contracts are defined in `packages/contracts/src/catalogue.ts` and exported from `@revendo/contracts`.

### 6.1 Admin Category Endpoints (`ADMIN` capability + `CsrfGuard` on mutations)

- `POST /api/v1/admin/categories` — Create category (`DRAFT` or `ACTIVE`).
- `GET /api/v1/admin/categories` — Paginated list (`parentId`, `rootOnly`, `status`, `search`, `sort`).
- `GET /api/v1/admin/categories/tree` — Hierarchical category tree (optional `status` filter).
- `GET /api/v1/admin/categories/:categoryId` — Category detail with counts and attribute definitions.
- `PATCH /api/v1/admin/categories/:categoryId` — Update name, slug, description, `parentId`, `sortOrder`.
- `POST /api/v1/admin/categories/:categoryId/activate` — Transition `DRAFT` -> `ACTIVE`.
- `POST /api/v1/admin/categories/:categoryId/archive` — Archive (blocked if non-archived children/products exist).
- `POST /api/v1/admin/categories/:categoryId/reactivate` — Reactivate `ARCHIVED` category.
- `POST /api/v1/admin/categories/:categoryId/attributes` — Add `CategoryAttributeDefinition`.
- `GET /api/v1/admin/categories/:categoryId/attributes` — List attribute definitions for category.

### 6.2 Minimal Public Category Endpoint

- `GET /api/v1/categories` — Read-only hierarchical tree of `ACTIVE` categories only. Provided for storefront navigation consistency; public product discovery and search remain out of scope until Phase 3.6.

### 6.3 Admin Brand Endpoints (`ADMIN` capability + `CsrfGuard` on mutations)

- `POST /api/v1/admin/brands` — Create brand.
- `GET /api/v1/admin/brands` — Paginated list (`status`, `search`).
- `GET /api/v1/admin/brands/:brandId` — Brand detail.
- `PATCH /api/v1/admin/brands/:brandId` — Update brand fields or status.

### 6.4 Admin Canonical Product Endpoints (`ADMIN` capability + `CsrfGuard` on mutations)

- `POST /api/v1/admin/products` — Create canonical product (always starts in `DRAFT`).
- `GET /api/v1/admin/products` — Paginated list (`categoryId`, `brandId`, `status`, `search`, `sort`).
- `GET /api/v1/admin/products/:productId` — Product detail with brand, category, and typed specifications.
- `PATCH /api/v1/admin/products/:productId` — Update product details, identity, or specifications (blocked if `ARCHIVED`).
- `POST /api/v1/admin/products/:productId/publish` — Transition `DRAFT` -> `ACTIVE` (validates active leaf category, active brand, and required specifications).
- `POST /api/v1/admin/products/:productId/archive` — Transition `DRAFT`/`ACTIVE` -> `ARCHIVED`.

---

## 7. Authorization & Audit Logging

- All `/api/v1/admin/*` endpoints use `SessionAuthGuard` + `CapabilitiesGuard` + `@RequireCapabilities('ADMIN')`, plus `CsrfGuard` on all state-changing routes.
- Ordinary buyers (`BUYER`), approved vendors (`VENDOR`), and support users (`SUPPORT`) receive `403 Forbidden`. Unauthenticated requests receive `401 Unauthorized`.
- All mutations execute atomically inside `prisma.$transaction` with `AuditLog` entries:
  - `CATEGORY_CREATED`, `CATEGORY_UPDATED`, `CATEGORY_REPARENTED`, `CATEGORY_ARCHIVED`, `CATEGORY_REACTIVATED`
  - `BRAND_CREATED`, `BRAND_UPDATED`
  - `PRODUCT_CREATED`, `PRODUCT_UPDATED`, `PRODUCT_IDENTITY_UPDATED`, `PRODUCT_PUBLISHED`, `PRODUCT_ARCHIVED`

---

## 8. Database Migration & Known Limitations

- Migration: `20261228113000_phase3_3_categories_and_canonical_products` (forward-only evolution of the empty Phase 1 `Category`/`Product` placeholders; drops unused `ProductImage` and `ProductCondition`; adds `Brand`, `CategoryAttributeDefinition`, `ProductSpecificationValue`, `CategoryStatus`, `BrandStatus`, `AttributeDataType`, and canonical `Product` columns).
- Local PostgreSQL role does not have `CREATEDB` permission for Prisma's shadow database (`P3014`), so migration SQL was generated via `prisma migrate diff` and applied with `prisma migrate deploy`.
- **Frontend UI**: No admin category/product management pages exist in `apps/web` yet; frontend administration surfaces are deferred to the admin UI phase.

---

## 9. Phase 3.4 Integration (`ProductOffer`)

In Phase 3.4, `ProductOffer` references:
- `productId` -> `Product.id` (must be `ProductStatus.ACTIVE`)
- `shopId` -> `Shop.id` (must be `ShopStatus.ACTIVE` and owned by an approved vendor)

`ProductOffer` holds all vendor-specific commercial attributes (`priceMinor`, `currency`, `stockQuantity`, `condition`, `warrantyType`/`warrantyDurationMonths`/`warrantyDescription`, `returnPolicyType`/`returnWindowDays`/`returnPolicyDescription`, `vendorSku`, and offer lifecycle status), leaving the canonical `Product` completely free of vendor commercial data. See [vendor-product-offers.md](vendor-product-offers.md).
