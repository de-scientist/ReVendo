# Phase 3.4 — Vendor Product Offers & Listing Management

> **Scope & Readiness Note:** Phase 3.4 establishes the vendor-owned `ProductOffer` domain, pricing/stock/condition/warranty/return-policy rules, offer lifecycle and admin moderation, public offer discovery, and vendor/shop suspension integration. Cart, checkout, orders, payments/M-Pesa, commission calculations, vendor ledgers, payouts, delivery/fulfilment, reviews, and frontend vendor/admin UI pages are **not** implemented in Phase 3.4.

---

## 1. Core Architectural Principle

ReVendo preserves a strict separation between the **platform-governed canonical catalogue** (`Product`) and **vendor-owned commercial listings** (`ProductOffer`):

```
SellerProfile (1) ──── (0..1) Shop (1) ──── (0..*) ProductOffer (*..1) ──── (1) Product
```

- One canonical `Product` can have many independent `ProductOffer` records from different approved vendors/shops.
- Every `ProductOffer` belongs to exactly one `SellerProfile`, one `Shop`, and one canonical `Product` (enforced via `ON DELETE RESTRICT` foreign keys and server-side ownership resolution).
- Canonical `Product` records contain **zero** vendor prices, stock, conditions, warranties, return policies, or SKUs.
- Creating or moderating an offer never modifies the canonical `Product`.

---

## 2. Ownership & Eligibility Invariants

- **Vendor ownership:** `sellerProfileId` and `shopId` are derived exclusively from the authenticated user (`auth.user.id`) via `SellerProfile` and `Shop`. Client-supplied `sellerProfileId`, `shopId`, or lifecycle fields are rejected with `400 Bad Request` via `.strict()` Zod schemas and `ValidationPipe`.
- **Creation & submission eligibility:** Requires `User.status = ACTIVE`, `SellerProfile.status = APPROVED`, `Shop.status = ACTIVE`, and `Product.status = ACTIVE`.
- **Cross-vendor isolation:** Vendors can only read, update, submit, or archive their own offers (`{ id, sellerProfileId }`); accessing another vendor's offer returns `404 Not Found`.

---

## 3. Money, Stock, Condition, Warranty & Return Policy

### 3.1 Money (`priceMinor` & `currency`)

- Persisted as `BIGINT` (`priceMinor`) in minor units (KES cents; e.g. `12500000` = KSh 125,000.00) and serialized as decimal strings at the JSON boundary (`PositiveMinorUnitsSchema`).
- Negative, zero, and floating-point prices are rejected (`400 Bad Request`), backed by a PostgreSQL check constraint (`"priceMinor" > 0`).
- `currency` defaults to `'KES'` (`CurrencySchema` enforces KES-only in Phase 3.4).
- Product price remains strictly separate from delivery charges, commissions, and payment calculations (deferred to later phases).

### 3.2 Stock (`stockQuantity`)

- Persisted as a non-negative integer (`INTEGER`, backed by `"stockQuantity" >= 0`).
- Negative and fractional stock quantities are rejected (`400 Bad Request`).
- `stockQuantity === 0` is permitted on vendor offers (out-of-stock), but **zero-stock offers are excluded from all public discovery endpoints** (`inStock` is `false` in vendor/admin views when `stockQuantity === 0`).
- No inventory reservation or order deduction is implemented in Phase 3.4.

### 3.3 Product Condition (`ProductOfferCondition`)

Controlled enum for IT & electronics hardware:

- `NEW`: Brand-new, unused, factory-sealed or original-packaging unit.
- `OPEN_BOX`: Unsealed/inspected unit with original accessories and no prior regular deployment.
- `REFURBISHED`: Professionally tested, restored, and verified working unit.
- `USED`: Pre-owned unit with normal prior use.

### 3.4 Warranty (`WarrantyType`)

- `MANUFACTURER`: Official OEM/manufacturer warranty; requires `warrantyDurationMonths` (`1..120`). Never implied unless explicitly declared by the vendor.
- `SELLER`: Vendor-backed warranty; requires `warrantyDurationMonths` (`1..120`).
- `NONE`: No warranty offered; `warrantyDurationMonths` must be `null`.
- `OTHER`: Custom warranty arrangement; requires `warrantyDescription`.

### 3.5 Return Policy (`ReturnPolicyType`)

- `ACCEPTED`: Returns accepted within `returnWindowDays` (`1..365`, required).
- `NOT_ACCEPTED`: Returns not accepted by vendor; `returnWindowDays` must be `null`.
- `CONDITIONAL`: Conditional returns accepted within `returnWindowDays` (`1..365`, required) and requires `returnPolicyDescription`.

> **Legal Compliance Note:** Vendor-declared return policies and warranty descriptions do not override mandatory Kenyan consumer-protection laws. Final policy wording and statutory compliance disclaimers require legal review before production launch.

---

## 4. Vendor SKU & Duplicate Offer Prevention

- **Vendor SKU (`vendorSku`):** Normalized via `normalizeVendorSku()` (trimmed, uppercased, whitespace collapsed to `-`, 2–80 chars). Enforced unique per vendor via `@@unique([sellerProfileId, vendorSku])`. Two different vendors may independently use the same `vendorSku`.
- **Duplicate Offer Prevention:** Enforced at the database level via a PostgreSQL partial unique index:
  ```sql
  CREATE UNIQUE INDEX "ProductOffer_shopId_productId_condition_non_archived_key"
  ON "ProductOffer" ("shopId", "productId", "condition")
  WHERE "status" <> 'ARCHIVED';
  ```
  - Allows a shop to list distinct conditions of the same canonical product (e.g., `NEW` and `REFURBISHED`).
  - Prevents duplicate non-archived offers for the same `(shopId, productId, condition)`, including under concurrent creation (`P2002` -> `409 Conflict`).
  - Archiving an offer frees the `(shopId, productId, condition)` slot for future creation while retaining SKU history.

---

## 5. Offer Lifecycle & Moderation

`ProductOfferStatus`: `DRAFT`, `PENDING_REVIEW`, `ACTIVE`, `REJECTED`, `SUSPENDED`, `ARCHIVED`.

1. **Creation:** Always starts as `DRAFT`.
2. **Submission (`POST /api/v1/vendors/me/offers/:offerId/submit`):** `DRAFT` or `REJECTED` -> `PENDING_REVIEW` (requires active vendor, active shop, active canonical product).
3. **Admin Approval (`POST /api/v1/admin/offers/:offerId/approve`):** `PENDING_REVIEW` -> `ACTIVE` (checks active user, approved seller, active shop, active product; blocks self-moderation).
4. **Admin Rejection (`POST /api/v1/admin/offers/:offerId/reject`):** `PENDING_REVIEW` -> `REJECTED` with mandatory `reason`. Vendors may fix and resubmit.
5. **Vendor Updates (`PATCH /api/v1/vendors/me/offers/:offerId`):**
   - Permitted in `DRAFT`, `REJECTED`, and `ACTIVE` states (blocked in `PENDING_REVIEW`, `SUSPENDED`, `ARCHIVED`).
   - Commercial-only updates (`priceMinor`, `stockQuantity`) on an `ACTIVE` offer keep it `ACTIVE` and record `OFFER_PRICE_UPDATED` / `OFFER_STOCK_UPDATED`.
   - Material changes (`vendorSku`, `condition`, `offerTitle`, `offerDescription`, `warranty*`, `returnPolicy*`) on an `ACTIVE` offer automatically transition it back to `PENDING_REVIEW` (`publishedAt = null`) for admin re-verification.
6. **Suspension & Reactivation:**
   - Admin `suspend` (`ACTIVE` or `PENDING_REVIEW` -> `SUSPENDED` with `reason`).
   - Admin `reactivate` (`SUSPENDED` -> `ACTIVE`, re-verifying user, seller, shop, and product eligibility).
   - Vendors cannot publish or reactivate `SUSPENDED` offers.
7. **Archival:** Vendor or admin `archive` transitions any non-archived offer -> `ARCHIVED` (terminal state).

---

## 6. Vendor & Shop Suspension Integration

- **Vendor suspension** (`VendorsService.suspendVendorAdmin`) and **approved vendor withdrawal** (`VendorsService.withdrawApplication`) atomically suspend the `SellerProfile`, any `DRAFT`/`ACTIVE` `Shop`, and any `ACTIVE`/`PENDING_REVIEW` `ProductOffer`s (`OFFER_SUSPENDED` in `AuditLog`).
- **Shop suspension** (`ShopsService.suspendShopAdmin`) atomically suspends any `ACTIVE`/`PENDING_REVIEW` `ProductOffer`s for that shop (`OFFER_SUSPENDED` in `AuditLog`).
- **No automatic republication:** Reinstating a vendor or reactivating a shop does **not** automatically reactivate `SUSPENDED` offers; an admin must explicitly review and reactivate each eligible offer via `POST /api/v1/admin/offers/:offerId/reactivate`.

---

## 7. API Endpoints (`/api/v1`)

### Vendor Endpoints (`@RequireCapabilities('VENDOR')` + `CsrfGuard` on mutations)

- `POST /api/v1/vendors/me/offers` — Create `DRAFT` offer (`201`).
- `GET /api/v1/vendors/me/offers` — Paginated list (`status`, `productId`, `condition`, `sort`).
- `GET /api/v1/vendors/me/offers/:offerId` — Get own offer detail.
- `PATCH /api/v1/vendors/me/offers/:offerId` — Update permitted fields.
- `POST /api/v1/vendors/me/offers/:offerId/submit` — Submit `DRAFT`/`REJECTED` offer for review.
- `POST /api/v1/vendors/me/offers/:offerId/archive` — Archive own offer.

### Admin Moderation Endpoints (`@RequireCapabilities('ADMIN')` + `CsrfGuard` on mutations)

- `GET /api/v1/admin/offers` — Paginated list (`status`, `productId`, `shopId`, `sellerProfileId`, `condition`, `search`, `sort`).
- `GET /api/v1/admin/offers/:offerId` — Full offer moderation detail.
- `POST /api/v1/admin/offers/:offerId/approve` — Approve `PENDING_REVIEW` -> `ACTIVE`.
- `POST /api/v1/admin/offers/:offerId/reject` — Reject `PENDING_REVIEW` -> `REJECTED` (requires `reason`).
- `POST /api/v1/admin/offers/:offerId/suspend` — Suspend `ACTIVE`/`PENDING_REVIEW` -> `SUSPENDED` (requires `reason`).
- `POST /api/v1/admin/offers/:offerId/reactivate` — Reactivate `SUSPENDED` -> `ACTIVE`.
- `POST /api/v1/admin/offers/:offerId/archive` — Archive offer.

### Public Read-Only Endpoints (Unauthenticated)

- `GET /api/v1/products/:productSlug/offers` — Paginated active offers for an `ACTIVE` canonical product (`condition`, `sort`: `price_asc` | `price_desc` | `newest`).
- `GET /api/v1/shops/:slug/products` — Paginated active offers for an `ACTIVE` shop (replaces the Phase 3.2 empty placeholder).

All public responses filter by `ProductOffer.status = ACTIVE`, `stockQuantity > 0`, `Product.status = ACTIVE`, `Shop.status = ACTIVE`, `SellerProfile.status = APPROVED`, and `User.status = ACTIVE`, and omit internal moderation reasons, reviewer/moderator IDs, and private seller contacts.

---

## 8. Audit Events

Persisted transactionally in `AuditLog` (`entityType: 'ProductOffer'`):

- `OFFER_CREATED`, `OFFER_UPDATED`, `OFFER_PRICE_UPDATED`, `OFFER_STOCK_UPDATED`
- `OFFER_SUBMITTED`, `OFFER_APPROVED`, `OFFER_REJECTED`
- `OFFER_SUSPENDED`, `OFFER_REACTIVATED`, `OFFER_ARCHIVED`

---

## 9. Frontend & Future Integration Boundaries

- **Frontend UI:** `apps/web` currently contains only the Next.js App Router scaffold shell with no vendor or admin UI dashboard; offer management UI is deferred to the storefront/dashboard UI phase.
- **Deferred commercial workflows:** Cart, checkout, order placement, M-Pesa/payment collection, commission math, vendor ledger, settlements/payouts, and fulfilment are **not** implemented in Phase 3.4. Future order/cart phases will reference `ProductOffer.id` and snapshot `priceMinor`, `currency`, `warranty*`, and `returnPolicy*` at checkout time.
