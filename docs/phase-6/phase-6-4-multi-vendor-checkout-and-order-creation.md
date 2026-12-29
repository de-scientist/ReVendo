# Phase 6.4 — Multi-Vendor Checkout, Inventory Reservation & Order Creation

**Status:** Implemented  
**Baseline:** Phase 6.3 Checkout Preparation (`main` @ `38c3ea5b9d54cccda6cfc060281216a54729ee69`)  
**Scope:** Transactional quote-to-order conversion, `CheckoutGroup` + `VendorOrder` + `OrderItem` + `OrderCommissionSnapshot` creation, PostgreSQL row-level (`FOR UPDATE`) inventory reservation engine, configurable provisional reservation TTL, idempotent order creation, buyer cancellation & reservation release, lazy & processor-based expiration + reconciliation, buyer `/orders` & `/orders/[checkoutGroupId]` views, read-only `/vendor/orders` portal, PostgreSQL integration tests, and Playwright E2E coverage.

---

## 1. Transactional Architecture

Phase 6.4 implements the two-tier order model from `ADR-002` inside a single all-or-nothing `prisma.$transaction`:

1. **`CheckoutGroup` (`RV-YYYY-XXXXXXXXXX`)**: One buyer-facing multi-vendor transaction anchored to `sourceQuoteId` (`@unique`, guaranteeing at most one `CheckoutGroup` per `CheckoutQuote`).
2. **`VendorOrder` (`RV-YYYY-XXXXXXXXXX-N`)**: One child order per participating `Shop` (`@@unique([checkoutGroupId, shopId])`), preserving vendor-specific merchandise subtotals, commission totals, and vendor proceeds totals.
3. **`OrderItem`**: Strictly immutable snapshot of product, brand, shop, SKU, condition, warranty, return policy, quantity, unit price, and line subtotal in `BigInt` minor units (`KES`).
4. **`OrderCommissionSnapshot`**: Immutable copy of the `CheckoutQuoteCommissionSnapshot` (`commissionRuleId`, `ruleScope`, `ruleVersion`, `rateBps`, `fixedFeeMinor`, `baseAmountMinor`, `commissionMinor`, `vendorProceedsMinor`, `roundingMode = 'HALF_UP'`).
5. **`InventoryReservation`**: Time-bounded stock hold (`RES-YYYY-XXXXXXXXXX`) linked to `productOfferId`, `checkoutGroupId`, `vendorOrderId`, and `orderItemId`.

If any validation, locking, or reservation step fails, the entire transaction rolls back—no partial `CheckoutGroup`, `VendorOrder`, `InventoryReservation`, or consumed `CheckoutQuote` is ever persisted.

---

## 2. Inventory Reservation Model & Concurrency Control

Per `ADR-004`, PostgreSQL is the final authority on inventory:

- **Physical stock (`ProductOffer.stockQuantity`)**: Physical units owned by the vendor. Reservation does **not** decrement `stockQuantity`.
- **Reserved stock (`ProductOffer.reservedQuantity`)**: Units held by `ACTIVE` `InventoryReservation` records.
- **Available stock**: `availableQuantity = stockQuantity - reservedQuantity`.
- **Sold stock**: Physical deduction belongs to a future Phase 6.5+ payment confirmation / fulfilment workflow.

### Database Constraints
PostgreSQL enforces at the schema level:
- `ProductOffer_stockQuantity_non_negative_check`: `"stockQuantity" >= 0`
- `ProductOffer_reservedQuantity_non_negative_check`: `"reservedQuantity" >= 0`
- `ProductOffer_reserved_lte_stock_check`: `"reservedQuantity" <= "stockQuantity"`
- `InventoryReservation_quantity_check`: `"quantity" > 0`

### Row-Level Locking
`InventoryService.lockOffersForUpdate` sorts all referenced `productOfferId`s lexicographically ascending and executes `SELECT ... FROM "ProductOffer" WHERE "id" = ANY(...) ORDER BY "id" ASC FOR UPDATE` to prevent deadlocks and concurrent overselling. Vendors are also blocked (`409 Conflict`) from reducing `stockQuantity` below `reservedQuantity`.

---

## 3. Quote Consumption, Readiness Gate & Idempotency

Before converting a `CheckoutQuote`, `OrdersService.convertQuoteToOrder` verifies inside the transaction:
- Quote exists, belongs to `buyerUserId`, and is in `READY` status with `expiresAt > now`.
- Quote has not been `CONVERTED`, `SUPERSEDED`, `CANCELLED`, or `INVALIDATED`.
- `pricingReady === true` and `commissionReady === true`, with `commissionSnapshot` present on every `CheckoutQuoteItem` (otherwise rejected with `COMMISSION_POLICY_UNAVAILABLE` / `COMMERCIAL_POLICY_UNRESOLVED`, preserving the quote).
- Delivery (`OD-01`, `OD-06`), tax (`LEG-02`, `LEG-03`), and payment method (`OD-02`) remain `UNRESOLVED` / `null` (never represented as `0`), and `paymentStatus` is explicitly `'UNPAID'` (`paymentProcessed: false`).
- All offers, shops, vendors, products, brands, and categories remain eligible (`evaluateOfferEligibility`), and live `ProductOffer.priceMinor` matches `CheckoutQuoteItem.unitPriceMinor` (price changes reject with `409 PRICE_CHANGED` and require quote refresh).
- `Idempotency-Key` is scoped to `CONVERT_QUOTE:<buyerUserId>:<key>` in `IdempotencyKey` (`ord:<sha256>`), returning cached responses on legitimate retries and `409 Conflict` on payload mismatch or in-flight duplicates. `CheckoutGroup.sourceQuoteId @unique` guarantees at most one conversion even across different keys.

---

## 4. Order Lifecycle, Cancellation & Reservation Expiration

- **Initial status**: `CheckoutGroup.status = AWAITING_PAYMENT`, `VendorOrder.status = AWAITING_PAYMENT`, `InventoryReservation.status = ACTIVE`.
- **Status history**: Recorded in `CheckoutGroupStatusHistory` and `OrderStatusHistory` with `previousStatus`, `newStatus`, `actorType`, `actorUserId`, and `reason`.
- **Buyer cancellation**:
  - `POST /api/v1/orders/:orderId/cancel` cancels an eligible unpaid `VendorOrder`, releases its `ACTIVE` reservations (`RELEASED`), decrements `ProductOffer.reservedQuantity` once, and recomputes the parent `CheckoutGroup` status (`CANCELLED` when no `AWAITING_PAYMENT` child orders remain and at least one is `CANCELLED`).
  - `POST /api/v1/orders/groups/:checkoutGroupId/cancel` cancels all `AWAITING_PAYMENT` child orders atomically.
  - Retrying cancellation is idempotent and never releases inventory twice.
- **Reservation TTL (`INVENTORY_RESERVATION_TTL_SECONDS`)**:
  - Configurable in `apps/api/src/config/env.ts` with a **provisional unapproved default of `900` seconds (15 minutes)** pending JB Mercantile owner approval (`OD-05`).
  - `ReservationExpirationService.expireDueReservations` uses `FOR UPDATE SKIP LOCKED` to idempotently transition expired `ACTIVE` reservations to `EXPIRED`, release `reservedQuantity`, and transition affected `VendorOrder`s and `CheckoutGroup`s to `EXPIRED`.
  - **Redis / BullMQ Dependency**: Redis (`127.0.0.1:6379`) and BullMQ are not currently installed/running in this environment. Accordingly, `ReservationExpirationService` explicitly reports `backgroundSchedulerOperational: false` and pairs with lazy expiration enforcement on order retrieval so expired reservations can never be used to authorize order processing.
  - **Reconciliation**: `InventoryService.reconcileReservedQuantities` detects `ProductOffer.reservedQuantity` drift against `SUM(ACTIVE InventoryReservation.quantity)`, logs discrepancies in `AuditLog`, applies deterministic safe corrections only when `activeReservationSum <= stockQuantity`, and flags unsafe mismatches for operator intervention.

---

## 5. API Endpoints, Contracts & Frontend Routes

- **API Endpoints**:
  - `POST /api/v1/checkout/quotes/:quoteId/convert` (`SessionAuthGuard`, `BUYER`, `CsrfGuard`, `Idempotency-Key`)
  - `GET /api/v1/orders` (paginated buyer `CheckoutGroupSummary` list)
  - `GET /api/v1/orders/groups/:checkoutGroupId` (buyer `CheckoutGroupDetail`)
  - `POST /api/v1/orders/groups/:checkoutGroupId/cancel` (`CsrfGuard`, full group cancellation)
  - `GET /api/v1/orders/:orderId` (buyer `BuyerVendorOrderResponse`)
  - `POST /api/v1/orders/:orderId/cancel` (`CsrfGuard`, single vendor order cancellation)
  - `GET /api/v1/vendors/me/orders` (`VENDOR` capability, strictly scoped to authenticated `SellerProfile`)
- **Shared Contracts**: `packages/contracts/src/orders.ts` (`CheckoutGroupDetailSchema` with `.superRefine()` subtotal reconciliation).
- **Frontend Routes**:
  - `/checkout`: Extended with `Place Unpaid Order & Reserve Inventory` action.
  - `/orders` and `/orders/[checkoutGroupId]`: Buyer order list and multi-vendor detail/cancellation views with explicit unpaid notice and no fake payment button.
  - `/vendor/orders`: Read-only vendor order list scoped to the authenticated vendor's shop.

---

## 6. Database Migration

Forward-only additive migration: `prisma/migrations/20261229200000_phase6_4_orders_and_inventory_reservations/migration.sql`
- Adds `CONVERTED` to `CheckoutQuoteStatus` and `convertedAt` to `CheckoutQuote`.
- Adds `reservedQuantity` (`DEFAULT 0`) and `CHECK` constraints to `ProductOffer`.
- Creates `CheckoutGroup`, `VendorOrder`, `OrderItem`, `OrderCommissionSnapshot`, `InventoryReservation`, `CheckoutGroupStatusHistory`, and `OrderStatusHistory` with `ON DELETE RESTRICT` foreign keys and `CHECK` constraints.

---

## 7. Phase 6.5 Integration Contract

Phase 6.5 (Payments & Ledger) will integrate on top of Phase 6.4 by:
1. Resolving `OD-01`, `OD-02`, `OD-05`, `OD-06`, `LEG-02`, and `LEG-03` before enabling live payment initiation.
2. Anchoring `PaymentIntent` to `CheckoutGroup.id` and `PaymentAllocation` to `VendorOrder.id`, verifying `CheckoutGroup.status === 'AWAITING_PAYMENT'` and `reservationExpiresAt > now` (or running atomic re-reservation per `ADR-004` on late callbacks).
3. Transitioning `InventoryReservation` from `ACTIVE` to `CONSUMED` and decrementing `stockQuantity` + `reservedQuantity` atomically upon confirmed payment.
