# Phase 6.2 — Cart Validation & Commercial Integrity

**Status:** Implemented  
**Baseline:** Phase 6.1 Cart Foundation (`main` @ `e9b0cc31322967ea776f63d8ba3c96a539974c80`)  
**Scope:** Authoritative cart validation, 7-link offer/vendor/shop eligibility checks, price change detection & race-safe buyer acknowledgement, stock validation, eligible merchandise subtotal semantics, shared contracts, Next.js `/cart` UX, PostgreSQL integration tests, and Playwright E2E coverage.

---

## 1. Validation Architecture

Cart validation is implemented in `apps/api/src/cart/cart-validation.service.ts` (`CartValidationService`) and `apps/api/src/cart/cart.mapper.ts`, integrated into every cart read and mutation:
- `GET /api/v1/cart`
- `POST /api/v1/cart/validate`
- `POST /api/v1/cart/items`
- `PATCH /api/v1/cart/items/:itemId`
- `POST /api/v1/cart/items/:itemId/acknowledge-price`
- `DELETE /api/v1/cart/items/:itemId`
- `DELETE /api/v1/cart/items`

All cart queries load the cart and its full offer/product/brand/category/shop/seller/user graph in a single joined Prisma query (`CART_WITH_ITEMS_INCLUDE`), avoiding N+1 per-item database queries.

---

## 2. Eligibility Rules & Reuse

Public offer eligibility is defined once in `apps/api/src/offers/offers.visibility.ts`:
- `ACTIVE_PUBLIC_OFFER_WHERE` (Prisma query predicate)
- `evaluateOfferEligibility(offer)` (in-memory 7-link chain evaluator)

The 7-link visibility chain checks:
1. `ProductOffer.status === ACTIVE`
2. `Product.status === ACTIVE`
3. `Brand.status === ACTIVE`
4. `Category.status === ACTIVE`
5. `Shop.status === ACTIVE`
6. `SellerProfile.status === APPROVED`
7. `User.status === ACTIVE` (vendor account)

Additionally, `CartValidationService` checks:
- Cart expiration (`cart.status === EXPIRED || cart.expiresAt <= now`)
- Buyer account status (`cart.user.status !== ACTIVE`)
- Stock availability (`stockQuantity <= 0` -> `OUT_OF_STOCK`, `quantity > stockQuantity` -> `INSUFFICIENT_STOCK`)

Internal moderation notes and private vendor details are never exposed in buyer-facing messages.

---

## 3. Price Observation & Acknowledgement Policy

### 3.1 Price Observation
`CartItem` records:
- `observedUnitPriceMinor` (`BigInt?`, backfilled for existing rows, set to `offer.priceMinor` on item creation)
- `priceObservedAt` (`DateTime?`)
- `priceAcknowledgedAt` (`DateTime?`)

`observedUnitPriceMinor` is informational only and is **never** an enforceable price lock.

### 3.2 Price Change Detection
During validation, `CartValidationService` compares `observedUnitPriceMinor` with live `ProductOffer.priceMinor` using `BigInt` arithmetic (no floating point):
- **Price Increase** (`current > observed`): flagged with `PRICE_INCREASED`, `priceChangeDirection: 'INCREASED'`, `requiresPriceAcknowledgement: true`.
- **Price Decrease** (`current < observed`): flagged with `PRICE_DECREASED`, `priceChangeDirection: 'DECREASED'`, `requiresPriceAcknowledgement: true`.
- **Repeated Changes:** Updating `observedUnitPriceMinor` only upon explicit buyer acknowledgement ensures that any subsequent price change automatically invalidates the prior acknowledgement.
- Adding more quantity to an existing item (`POST /api/v1/cart/items`) preserves the existing `observedUnitPriceMinor` so a pending price change is never silently overwritten.

### 3.3 Race-Safe Buyer Acknowledgement
`POST /api/v1/cart/items/:itemId/acknowledge-price`:
1. Enforces `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard('BUYER')`, and cart ownership.
2. Locks the `Cart` row (`FOR UPDATE`) and the `ProductOffer` row (`FOR SHARE`) inside `prisma.$transaction`.
3. Re-verifies offer eligibility (`ACTIVE_PUBLIC_OFFER_WHERE`) and `stockQuantity > 0`. Unavailable or out-of-stock offers cannot be acknowledged (`409 Conflict`).
4. Optionally validates `expectedUnitPriceMinor` as an optimistic concurrency guard—if the server price changed since the buyer viewed the page, the request fails with `409 Conflict`. The server **never** trusts a client-supplied price as authoritative.
5. Sets `observedUnitPriceMinor = offer.priceMinor`, `priceObservedAt = now`, and `priceAcknowledgedAt = now`. Repeated acknowledgement of the same price is idempotent (`200 OK`).

---

## 4. Validation Statuses & Subtotal Semantics

Each item returns:
- Primary `validationStatus`: `VALID | PRICE_CHANGED | INSUFFICIENT_STOCK | OUT_OF_STOCK | OFFER_UNAVAILABLE | PRODUCT_UNAVAILABLE | VENDOR_UNAVAILABLE | SHOP_UNAVAILABLE | CART_EXPIRED`
- Complete `issueCodes` and `issues` list (multiple issues are reported simultaneously without hiding secondary problems)
- `actionRequired`: `NONE | ACKNOWLEDGE_PRICE | REDUCE_QUANTITY | REMOVE_ITEM`
- `isEligibleForCheckout`: `true` only when `validationStatus === 'VALID'`

**Eligible Merchandise Subtotal (`eligibleMerchandiseSubtotalMinor`):**
- Calculated with `BigInt` arithmetic as `sum(currentUnitPriceMinor * quantity)` **only** for items where `isEligibleForCheckout === true`.
- Excludes unavailable, out-of-stock, insufficient-stock, expired, and unacknowledged price-changed items.
- Does not include delivery fees, payment fees, commissions, or taxes.
- Remains informational only; inventory is not reserved and prices are not locked.

---

## 5. Database Changes

Forward-only additive migration: `prisma/migrations/20261229160000_phase6_2_cart_validation/migration.sql`
- Adds `observedUnitPriceMinor BIGINT`, `priceObservedAt TIMESTAMP(3)`, `priceAcknowledgedAt TIMESTAMP(3)` to `"CartItem"`.
- Backfills `observedUnitPriceMinor` and `priceObservedAt` from `"ProductOffer"."priceMinor"` for existing rows.
- Adds `CHECK ("observedUnitPriceMinor" IS NULL OR "observedUnitPriceMinor" >= 0)`.

---

## 6. Shared Contracts & Frontend

- **Contracts (`packages/contracts/src/cart.ts`):** Added `CartItemValidationStatusSchema`, `CartValidationIssueCodeSchema`, `PriceChangeDirectionSchema`, `CartItemActionRequiredSchema`, `AcknowledgeCartItemPriceRequestSchema`, `CartValidationResponseSchema`, and extended `CartItemResponseSchema` / `CartResponseSchema` with strict decimal integer string validation.
- **Frontend (`apps/web/src/components/CartView.tsx`):** Displays per-item validation badges, previous vs. current prices, multi-issue explanations, explicit `Accept New Price` action, `Set to N` quantity correction for insufficient stock, `Revalidate Cart` action, eligible vs. excluded item counts, and `eligibleMerchandiseSubtotalMinor`.

---

## 7. Security & Testing

- **Security:** Ownership enforced via `OwnershipService` (`404` on non-owned items), `BUYER` capability required, `CsrfGuard` enforced on `POST /cart/validate` and `POST /cart/items/:itemId/acknowledge-price`, and `FOR UPDATE` + `FOR SHARE` row locking prevents concurrent price acknowledgement races.
- **Tests:**
  - Contract tests (`packages/contracts/src/cart.spec.ts`)
  - API unit tests (`apps/api/src/cart/cart.service.spec.ts`)
  - PostgreSQL + HTTP integration tests (`apps/api/test/cart.integration.spec.ts`)
  - Frontend component tests (`apps/web/src/components/CartView.spec.tsx`)
  - Playwright E2E tests (`apps/web/e2e/phase6-cart.spec.ts`)

---

## 8. Known Limitations & Future Checkout Integration

- **No inventory reservation or stock decrement:** Concurrent stock depletion between cart validation and checkout will be handled by Phase 6.3+ `InventoryReservation` locking.
- **Future Checkout:** Checkout will call `CartValidationService` inside the checkout transaction, require `isCartValid === true`, lock `ProductOffer` rows, create `InventoryReservation` records, and capture immutable `OrderItem` commercial snapshots.
