# Phase 5 — Cart & Multi-Vendor Checkout Architecture (Domains A & B)

---

## PART 1 — DOMAIN A: SHOPPING CART ARCHITECTURE

### 1. Core Model & Ownership
- **Canonical Product vs. Offer:** A `Product` is a catalogue specification and is **never** added to a cart. Every `CartItem` references a specific `ProductOffer` (which belongs to one `Shop`, one `SellerProfile`, and one `Product`).
- **Multiple Offers for Same Canonical Product:** If Shop A and Shop B both sell "HP EliteBook 840 G8", they have distinct `ProductOffer` IDs. A buyer can add both offers to the same cart as separate `CartItem` rows (`@@unique([cartId, offerId])`).
- **Multi-Vendor Carts:** A single `Cart` may contain `CartItem`s from multiple `Shop`s / `SellerProfile`s. At checkout, the system splits the cart by `shopId` into `1` `CheckoutGroup` and `N` `VendorOrder`s.

### 2. Guest vs. Authenticated Carts
| Aspect | Guest Cart | Authenticated Cart |
|---|---|---|
| **Ownership** | `guestTokenHash` (SHA-256 of opaque `HttpOnly` cookie `revendo_cart`) | `userId` (`@@unique([userId])` for `ACTIVE` cart) |
| **Persistence** | PostgreSQL `Cart` + `CartItem` | PostgreSQL `Cart` + `CartItem` |
| **Expiration** | `expiresAt = updatedAt + 14 days` (purged by BullMQ cleanup job) | `expiresAt = updatedAt + 90 days` (or no expiry while active) |
| **Security** | Cookie is `HttpOnly`, `SameSite=Lax`, `Secure` in prod; raw token never stored in DB | Protected by `SessionAuthGuard` + `CsrfGuard` + ownership check |

### 3. Cart Merging on Login
When a guest with a `revendo_cart` cookie logs in or registers:
1. Inside a `prisma.$transaction`, look up the guest `Cart` by `guestTokenHash` and the user's `ACTIVE` `Cart` by `userId`.
2. If no guest cart exists or it is empty, do nothing.
3. If the user has no active cart, reassign the guest cart (`userId = authUser.id`, `guestTokenHash = null`, extend `expiresAt`).
4. If both exist, merge each guest `CartItem` into the user's cart:
   - If `offerId` already exists in user's cart: `newQty = min(userQty + guestQty, offer.availableStock, MAX_ITEM_QTY)`.
   - Re-validate offer status (`ACTIVE`), shop status (`ACTIVE`), seller status (`APPROVED`), and currency (`KES`). Invalid/suspended offers are skipped and surfaced as merge warnings in the cart response.
   - Mark guest cart `MERGED` (or delete after merge) and clear the guest cookie.

### 4. Validation, Stale State & Concurrency
- **Adding / Updating Items:**
  - Validate `quantity` is integer `>= 1` and `<= min(availableStock, MAX_QTY_PER_LINE)` (proposed max: `50`).
  - Verify `offer.status === 'ACTIVE'`, `shop.status === 'ACTIVE'`, `sellerProfile.status === 'APPROVED'`, `product.status === 'ACTIVE'`.
  - Verify `offer.currency === cart.currency` (`KES`).
  - Self-purchase rule: A vendor **cannot** add their own shop's offer (`offer.sellerProfile.userId === userId`) to their cart (prevents wash-trading / self-commission manipulation).
- **Price Snapshots in Cart (`unitPriceSnapshotMinor`):**
  - `CartItem` stores `unitPriceSnapshotMinor` at the time the item was added/updated.
  - On every `GET /cart` and `POST /checkout/preview`, the server compares `CartItem.unitPriceSnapshotMinor` against live `ProductOffer.priceMinor`.
  - If the price changed, the cart is **not** silently charged at the old price; `GET /cart` returns a `priceChanged: true` flag with `previousPriceMinor` and `currentPriceMinor`, and requires buyer acknowledgment or cart refresh before checkout.
- **Suspension / Archival / Out-of-Stock While in Cart:**
  - If a `ProductOffer` is `ARCHIVED`, `SUSPENDED`, `REJECTED`, or its `Shop` is `SUSPENDED`/`CLOSED`, or `availableStock === 0`, the `CartItem` remains visible in `GET /cart` flagged as `unavailableReason` (`OFFER_UNAVAILABLE`, `SHOP_SUSPENDED`, `OUT_OF_STOCK`, `INSUFFICIENT_STOCK`) so the buyer sees *why* it cannot be checked out and can remove it.
- **Cart Concurrency:**
  - Cart mutations (`ADD`, `UPDATE`, `REMOVE`) use optimistic concurrency (`version` integer or `updatedAt`) or row-level `UPDATE` on `CartItem` with `Cart.version` increment so rapid double-clicks do not corrupt quantities.

---

## PART 2 — DOMAIN B: CHECKOUT AND ORDER ARCHITECTURE

### 1. Recommended Multi-Vendor Model: `CheckoutGroup` + `VendorOrder`
**Decision:** One buyer checkout creates:
- **1 `CheckoutGroup`** (buyer-facing order reference e.g. `RV-2026-000123`, aggregate totals, `PaymentIntent` anchor, overall status derived from child `VendorOrder`s).
- **N `VendorOrder`s** (one per distinct `Shop` in the checked-out items, e.g. `RV-2026-000123-1`, `RV-2026-000123-2`).

**Why not a single flat Order?**
1. Each vendor has independent inventory, fulfilment mode (Delivery vs. Shop Collection), delivery fees, dispatch timeline, and settlement hold.
2. Buyer may receive Vendor A's laptop tomorrow while Vendor B's monitor is cancelled and refunded—independent `VendorOrder` state machines handle partial fulfilment and partial refunds cleanly without corrupting the sibling vendor's order or settlement.

### 2. Checkout Validation Sequence (Server-Side)
Before creating `CheckoutGroup` / `VendorOrder`s, `POST /checkout` executes inside a PostgreSQL transaction:
1. **Idempotency Check:** Verify `Idempotency-Key` header (`IdempotencyKey` table scoped to `userId`). If already completed, return stored response.
2. **Cart & Item Selection:** Load buyer's `ACTIVE` cart items (or selected `cartItemIds` subset). Reject empty selection.
3. **Eligibility Revalidation:** For every item, verify `Product.status === 'ACTIVE'`, `ProductOffer.status === 'ACTIVE'`, `Shop.status === 'ACTIVE'`, `SellerProfile.status === 'APPROVED'`, and `sellerProfile.userId !== buyer.id`.
4. **Price Revalidation:** Compare client-submitted `expectedPriceMinor` (or `CartItem.unitPriceSnapshotMinor`) with live `ProductOffer.priceMinor`. If any mismatch, abort with `409 PRICE_CHANGED` and return updated quote.
5. **Fulfilment & Address Validation:**
   - For each `Shop` group, validate selected fulfilment mode (`DELIVERY` or `SHOP_COLLECTION`).
   - If `DELIVERY`: validate buyer's delivery address (county, town, street/landmark, recipient phone in `+254` E.164).
   - If `SHOP_COLLECTION`: verify `Shop.supportsCollection === true` and `Shop.status === 'ACTIVE'`.
6. **Delivery Fee Calculation:** Server-side calculation per `VendorOrder` (using shop delivery policy / county rate; `0` for `SHOP_COLLECTION`). Never trust client-supplied delivery fees.
7. **Commission Rule Resolution:** Resolve the active `CommissionRule` for each `OrderItem` (see Domain F) and compute `commissionMinor` and `vendorProceedsMinor` in `BigInt`.
8. **Atomic Inventory Reservation:** Lock `ProductOffer` rows in deterministic `offerId ASC` order (`SELECT ... FOR UPDATE`), verify `stockQuantity - reservedQuantity >= requestedQty`, increment `reservedQuantity`, and insert `InventoryReservation` rows (see Domain D).
9. **Persist Order & PaymentIntent:** Insert `CheckoutGroup`, `VendorOrder`s, `OrderItem`s, `CommissionSnapshot`s, `OrderAddressSnapshot`, `Fulfilment` shells, and `PaymentIntent` (`AWAITING_PAYMENT`). Clear/mark checked-out `CartItem`s.

### 3. Checkout & Order State Machine

```mermaid
stateDiagram-v2
    [*] --> AWAITING_PAYMENT : Checkout committed + stock reserved
    AWAITING_PAYMENT --> PAID : PaymentIntent CONFIRMED
    AWAITING_PAYMENT --> EXPIRED : Reservation / Payment TTL elapsed
    AWAITING_PAYMENT --> CANCELLED : Buyer cancels before payment
    PAID --> PROCESSING : Vendor acknowledges / prepares
    PROCESSING --> READY_FOR_COLLECTION : Shop Collection ready
    PROCESSING --> DISPATCHED : Delivery dispatched
    READY_FOR_COLLECTION --> COMPLETED : Staff verifies collection code
    DISPATCHED --> DELIVERED : Delivery confirmed
    DELIVERED --> COMPLETED : Buyer confirms or auto-confirm window
    PAID --> CANCELLED : Vendor/Admin cancels + full refund
    COMPLETED --> DISPUTED : Buyer opens dispute
```

### 4. Failed Checkout & Idempotency Recovery
- **Duplicate `POST /checkout`:** Protected by `IdempotencyKey` (`key` + `ownerId`). Concurrent duplicate requests return `409 IDEMPOTENCY_IN_PROGRESS` or the cached `201` response once complete.
- **Transient DB Error / Rollback:** Entire `prisma.$transaction` rolls back—no partial `VendorOrder`, no orphaned `InventoryReservation`, cart remains intact for retry.
- **Payment Failure / Timeout:** `CheckoutGroup` transitions to `EXPIRED` or `PAYMENT_FAILED`; `InventoryReservation` rows are released by the expiry worker or payment-failure handler. Buyer can initiate a fresh checkout from their order/cart.
