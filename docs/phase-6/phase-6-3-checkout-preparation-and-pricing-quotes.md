# Phase 6.3 — Checkout Preparation & Authoritative Pricing Quotes

**Status:** Implemented  
**Baseline:** Phase 6.2 Cart Validation (`main` @ `004f4265efd2df7df231f900910b448e39b1b0c2`)  
**Scope:** Authoritative server-calculated checkout quotes, immutable item/vendor/commission snapshots, multi-vendor shop grouping, configurable commission rule precedence (`HALF_UP` `BigInt`), explicit unresolved policy reporting (delivery, tax, payment fees, quote TTL), idempotency, concurrency locking, shared contracts, Next.js `/checkout` UX, PostgreSQL integration tests, and Playwright E2E coverage.

---

## 1. Architecture & Quote Lifecycle

Checkout preparation is implemented in:
- `apps/api/src/commission/` (`CommissionModule`, `CommissionService`)
- `apps/api/src/checkout/` (`CheckoutModule`, `CheckoutController`, `CheckoutService`, `CheckoutRepository`, `checkout.mapper.ts`)

### Quote Lifecycle (`CheckoutQuoteStatus`)
- **`READY`**: Authoritative snapshot generated from a validated cart within the validity window (`expiresAt > now`).
- **`EXPIRED`**: Enforced server-side when `expiresAt <= now`. Historical snapshots remain readable, cannot be treated as current or cancelled, and can be refreshed.
- **`SUPERSEDED`**: Marked when refreshed into a newer quote (`supersedesQuoteId` chain). Historical pricing snapshots are never mutated.
- **`CANCELLED`**: Explicitly cancelled by the owning buyer while `READY`.
- **`INVALIDATED`**: Reserved for quotes invalidated by external state changes.

A quote **never** transitions from `EXPIRED`, `INVALIDATED`, `CANCELLED`, or `SUPERSEDED` back to `READY`. Refreshing always creates a new `CheckoutQuote` from current cart and catalogue state.

---

## 2. Ownership, Security & Concurrency

- **Ownership:** Every quote is bound to `buyerUserId` from the authenticated `SessionAuthGuard` session (`BUYER` capability). Cross-buyer reads, refreshes, and cancellations return `404 Not Found`.
- **Guards:** `SessionAuthGuard`, `CapabilitiesGuard('BUYER')`, `CsrfGuard` on all mutations (`POST /checkout/quotes`, `POST /checkout/quotes/:quoteId/refresh`, `POST /checkout/quotes/:quoteId/cancel`), plus `@Throttle` rate limiting.
- **Server-Authoritative Pricing:** Client-submitted prices, totals, discounts, commissions, or buyer IDs are rejected by strict DTOs and Zod `.strict()` schemas.
- **Concurrency:** Inside `prisma.$transaction`, the buyer's `ACTIVE` cart is locked `FOR UPDATE`, referenced `ProductOffer` rows are locked `FOR SHARE` in deterministic `offerId ASC` order to prevent deadlocks, and cart items are re-read after locking.

---

## 3. Immutable Snapshots & Monetary Integrity

All monetary values use PostgreSQL `BIGINT` / JavaScript `BigInt` in integer minor units (`KES` cents) and serialize as decimal integer strings (`MinorUnitsSchema`).

Each quote persists:
- **`CheckoutQuote`**: Aggregate merchandise subtotal, readiness flags, policy snapshot, quote-level issues, and lifecycle timestamps.
- **`CheckoutVendorGroup`**: One group per distinct `Shop` (`shopId`, `sellerProfileId`, `shopName`, `shopSlug`, `shopCounty`, `shopTown`, `merchandiseSubtotalMinor`, delivery/commercial policy status, estimated commission/proceeds).
- **`CheckoutQuoteItem`**: Immutable snapshot of `productId`, `productOfferId`, `shopId`, `sellerProfileId`, `categoryId`, `productName`, `productSlug`, `productModel`, `brandName`, `shopName`, `vendorSku`, `condition`, `warrantyType`, `warrantyDurationMonths`, `returnPolicyType`, `returnWindowDays`, `quantity`, `unitPriceMinor`, `lineSubtotalMinor`, `priceObservedAt`, `priceAcknowledgedAt`, and `availableStockAtQuote`.
- **`CheckoutQuoteCommissionSnapshot`**: Immutable per-item commission calculation (`commissionRuleId`, `ruleScope`, `ruleVersion`, `rateBps`, `fixedFeeMinor`, `applyToDelivery`, `baseAmountMinor`, `commissionMinor`, `vendorProceedsMinor`, `roundingMode = 'HALF_UP'`, `calculatedAt`).

---

## 4. Commission Engine Integration

`CommissionService` resolves active `CommissionRule` rows at quote time `now` using ADR-007 precedence:
1. `VENDOR_CATEGORY` (nearest category ancestor depth first)
2. `VENDOR`
3. `CATEGORY` (nearest category ancestor depth first)
4. `GLOBAL_DEFAULT` (initial seeded default: `1000` bps = 10%, `applyToDelivery = false`)

Rounding uses integer `BigInt` `HALF_UP`:
`(baseAmountMinor * BigInt(rateBps) + 5000n) / 10000n`.

If no active rule is found, `CommissionService` returns `null` (no hardcoded fallback) and the quote records `COMMISSION_POLICY_UNAVAILABLE` with `readiness.commissionReady = false`. Quote commission calculations are informational only and do **not** post ledger entries or vendor balances.

---

## 5. Unresolved Commercial Policies & Readiness

Per `docs/phase-5/open-decisions-and-compliance.md`:
- **Delivery (`OD-01`, `OD-06`):** Marked `UNRESOLVED`; `deliveryTotalMinor = null`; `deliveryPricingReady = false`. Merchandise subtotal is never presented as a delivered total.
- **Tax / VAT (`LEG-02`, `LEG-03`):** Marked `UNRESOLVED`; `taxTotalMinor = null`; `taxPricingReady = false`.
- **Payment Processing (`OD-02`):** Expected `PLATFORM_ABSORBED_EXPECTED`; `paymentMethodReady = false` (no M-Pesa/Paybill/Bank integration in Phase 6.3).
- **Quote TTL:** Configurable via `CHECKOUT_QUOTE_TTL_SECONDS` (default `900` seconds / 15 minutes), explicitly flagged `quoteTtlOwnerApproved = false` (`QUOTE_TTL_UNAPPROVED_DEFAULT`).
- **Order Readiness:** `readiness.readyForOrderCreation = false` while any required commercial component is unresolved; `reservesStock: false` and `createsOrder: false` are explicitly returned.

---

## 6. Idempotency

`POST /api/v1/checkout/quotes` and `POST /api/v1/checkout/quotes/:quoteId/refresh` support the `Idempotency-Key` header:
- Scoped by operation, `buyerUserId`, and SHA-256 key hash in `IdempotencyKey` (`cq:<sha256>`).
- Request fingerprint excludes client-supplied monetary fields.
- Same key + same fingerprint returns the cached response; same key + different fingerprint returns `409 Conflict`; concurrent in-flight duplicate returns `409 Conflict`; failed transactions roll back `IdempotencyKey` cleanly.

---

## 7. API Endpoints

- `POST /api/v1/checkout/quotes` — Create authoritative quote from validated cart.
- `GET /api/v1/checkout/quotes` — Paginated list of buyer's quotes.
- `GET /api/v1/checkout/quotes/:quoteId` — Retrieve buyer's quote (enforces expiry).
- `POST /api/v1/checkout/quotes/:quoteId/refresh` — Revalidate cart and create superseding quote.
- `POST /api/v1/checkout/quotes/:quoteId/cancel` — Cancel an active `READY` quote.

---

## 8. Database Migration

Forward-only additive migration: `prisma/migrations/20261229180000_phase6_3_checkout_quotes/migration.sql`
- Creates `CommissionRuleScope` and `CheckoutQuoteStatus` enums.
- Creates `CommissionRule`, `CheckoutQuote`, `CheckoutVendorGroup`, `CheckoutQuoteItem`, and `CheckoutQuoteCommissionSnapshot` tables with `CHECK` constraints, `ON DELETE RESTRICT` catalogue/financial FKs, and buyer/status/expiry indexes.
- Seeds initial `GLOBAL_DEFAULT` rule `cr_global_default_kes_v1` (`1000` bps, `KES`, `applyToDelivery = false`).

---

## 9. Phase 6.4 Integration Contract

Before Phase 6.4 creates `CheckoutGroup`, `VendorOrder`, `OrderItem`, and `InventoryReservation` records from a `CheckoutQuote`, it must verify inside the order-creation transaction:
1. Quote exists, belongs to `buyerUserId`, has `status === 'READY'`, and `expiresAt > now`.
2. `quote.readiness.readyForOrderCreation === true` (requiring delivery, tax, and payment policies to be resolved in Phase 6.4+).
3. Cart and quote ownership match and cart items remain eligible and price-acknowledged.
4. `ProductOffer` rows are locked `FOR UPDATE` in `offerId ASC` order and `stockQuantity - reservedQuantity >= quantity` before creating `InventoryReservation` records.
