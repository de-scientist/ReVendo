# Phase 5 — Order Data Integrity & Inventory Reservation (Domains C & D)

---

## PART 1 — DOMAIN C: ORDER DATA AND PRICE INTEGRITY

### 1. Four-Layer Data Separation
ReVendo strictly separates live catalogue data from transactional history:

| Layer | Purpose | Mutability | Examples |
|---|---|---|---|
| **1. Live Catalogue** | Current vendor listings & specs | Mutable by Vendor/Admin | `Product`, `ProductOffer`, `Shop`, `CommissionRule` |
| **2. Checkout Quote** | Ephemeral preview before commit | Ephemeral (not persisted as order) | `POST /checkout/preview` response |
| **3. Order Snapshot** | Legal & commercial record at purchase | **Strictly Immutable** | `CheckoutGroup`, `VendorOrder`, `OrderItem`, `CommissionSnapshot`, `OrderAddressSnapshot` |
| **4. Financial Ledger** | Accounting truth of money movement | **Append-Only** | `LedgerTransaction`, `LedgerEntry` |

### 2. Mandatory Immutable Fields on `OrderItem`
When a `VendorOrder` is created, `OrderItem` must copy and freeze:
- **Identities:** `productId`, `offerId`, `vendorId` (`sellerProfileId`), `shopId`, `vendorSku`.
- **Product & Offer Snapshot:** `productName`, `brandName`, `model`, `manufacturerPartNumber`, `condition` (`ProductOfferCondition`), `offerTitle`, `primaryImageAssetId`.
- **Commercial Terms:** `unitPriceMinor` (`BigInt`), `quantity` (`Int`), `lineSubtotalMinor` (`BigInt`), `currency` (`CHAR(3)`).
- **Warranty & Return Snapshot:** `warrantyType`, `warrantyDurationMonths`, `warrantyDescription`, `returnPolicyType`, `returnWindowDays`, `returnPolicyDescription`.
- **Commission Snapshot (`CommissionSnapshot`):** `commissionRuleId`, `ruleVersion`, `ruleScope`, `rateBps`, `fixedFeeMinor`, `commissionMinor`, `vendorProceedsMinor`, `roundingMode`.
- **Delivery Allocation:** `VendorOrder.deliveryFeeMinor` (`BigInt`), `VendorOrder.deliveryCommissionMinor` (`BigInt`, default `0`).

**Guarantee:** If a vendor later changes `ProductOffer.priceMinor`, edits `warrantyDescription`, archives the offer, or an admin updates `CommissionRule`, existing `OrderItem` and `CommissionSnapshot` rows are **never** affected.

---

## PART 2 — DOMAIN D: INVENTORY AND RESERVATION ARCHITECTURE

### 1. Inventory Accounting Model
Because vendors retain physical inventory ownership, `ProductOffer` tracks:
- `stockQuantity` (existing `Int` column on `ProductOffer`): Total physical units the vendor claims to have in stock (excluding already-sold units deducted on confirmation, or tracked alongside `reservedQuantity`).
- `reservedQuantity` (new `Int` column on `ProductOffer`, default `0`): Units currently held by active `InventoryReservation` records (`ACTIVE` status).
- **Derived Available Stock:**
  $$\text{availableQuantity} = \text{stockQuantity} - \text{reservedQuantity}$$

**Alternative Evaluated:** Tracking `soldQuantity` separately vs. decrementing `stockQuantity` on payment confirmation.
**Recommended Model:**
- On **checkout creation**: `reservedQuantity += qty` (and create `InventoryReservation` with `status = ACTIVE`, `expiresAt`). `stockQuantity` is unchanged.
- On **payment confirmation**: Inside the same DB transaction, transition `InventoryReservation` to `CONFIRMED`, decrement `reservedQuantity -= qty`, and decrement `stockQuantity -= qty` (and optionally increment `soldCount` for analytics).
- On **reservation expiry / pre-payment cancellation**: Transition `InventoryReservation` to `RELEASED` or `EXPIRED`, decrement `reservedQuantity -= qty`.
- On **paid order cancellation (before dispatch)**: If vendor/admin cancels and policy allows restocking, create an `InventoryAdjustmentLog` entry (`RESTOCK_ON_CANCEL`) and increment `stockQuantity += qty` (unless cancelled due to vendor out-of-stock).

### 2. The Oversell-Prevention Invariant
PostgreSQL enforces at the database level via `CHECK` constraints:
```sql
CHECK ("stockQuantity" >= 0)
CHECK ("reservedQuantity" >= 0)
CHECK ("reservedQuantity" <= "stockQuantity")
```
This guarantees mathematically that **reserved + sold quantities can never exceed available inventory**, even if application code has a bug.

### 3. Concurrency Control (Preventing Race Conditions)
Never use read-then-write (`const offer = await prisma.productOffer.findUnique(...)` followed by `update`) for stock reservation.

**Required Pattern (Inside `prisma.$transaction`):**
1. Sort requested `offerId`s lexicographically (`offerIds.sort()`) to prevent deadlocks when two concurrent checkouts share overlapping offers.
2. Execute a conditional atomic update or `SELECT ... FOR UPDATE` in sorted order:
   ```sql
   SELECT id, "stockQuantity", "reservedQuantity", status
   FROM "ProductOffer"
   WHERE id = ANY($1)
   ORDER BY id ASC
   FOR UPDATE;
   ```
3. Verify `stockQuantity - reservedQuantity >= requestedQty` for every item. If any fails, throw `InsufficientStockError` (rolls back entire transaction).
4. Update `reservedQuantity = reservedQuantity + requestedQty` and insert `InventoryReservation` rows.

### 4. Worked Example (Concurrent Checkouts)
Suppose `ProductOffer` `off_1` has `stockQuantity = 2`, `reservedQuantity = 0` (`available = 2`).
- **T1:** Buyer A and Buyer B simultaneously submit checkout for `qty = 2` of `off_1`.
- **T2:** Buyer A's transaction acquires `FOR UPDATE` row lock on `off_1`. Buyer B's transaction blocks waiting for the lock.
- **T3:** Buyer A sees `available = 2 >= 2`. Sets `reservedQuantity = 2`, inserts `InventoryReservation(qty=2, status=ACTIVE, expiresAt=T+15m)`, and commits.
- **T4:** Buyer B's transaction acquires the lock, reads `stockQuantity = 2, reservedQuantity = 2` (`available = 0 < 2`). Buyer B fails cleanly with `409 INSUFFICIENT_STOCK`. Zero overselling.

### 5. Delayed Payment & Expiry Edge Cases
- **Reservation Expiry Job:** A BullMQ repeatable job runs every 60 seconds, finding `InventoryReservation` rows where `status = 'ACTIVE' AND expiresAt <= NOW()`. For each (locked `FOR UPDATE SKIP LOCKED`), it marks the reservation `EXPIRED`, decrements `ProductOffer.reservedQuantity`, and transitions `CheckoutGroup` to `EXPIRED` if still `AWAITING_PAYMENT`.
- **Late Payment After Reservation Expiry:** If a slow M-Pesa callback arrives *after* the reservation expired:
  1. Payment is **still recorded** as `PaymentEvent` / `PaymentAttempt = SUCCEEDED` (we never discard received money!).
  2. The order confirmation handler checks if `InventoryReservation` is `EXPIRED`.
  3. It attempts to **re-reserve** `stockQuantity - reservedQuantity >= qty` atomically.
  4. **If stock is still available:** Re-reserve and immediately confirm (`CONFIRMED`), fulfilling the order normally.
  5. **If stock is no longer available:** Transition `VendorOrder` to `CANCELLED_STOCK_EXHAUSTED` and automatically trigger a `Refund` workflow + buyer/admin notification.
- **Administrative Stock Adjustments:** Vendors reducing `stockQuantity` via `/vendors/me/offers/:id` cannot reduce `stockQuantity` below `reservedQuantity` (enforced by DB `CHECK ("reservedQuantity" <= "stockQuantity")` and API validation returning `409 STOCK_BELOW_RESERVED`).
