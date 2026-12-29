# Phase 5 — Delivery & Shop Collection Architecture (Domain H)

**Note:** No third-party logistics integration or live collection verification is implemented in Phase 5.

---

## 1. Fulfilment Model
Every `VendorOrder` has exactly one `Fulfilment` record (`mode: 'DELIVERY' | 'SHOP_COLLECTION'`). Different `VendorOrder`s within the same `CheckoutGroup` may use different fulfilment modes (e.g., Shop A via `DELIVERY`, Shop B via `SHOP_COLLECTION`).

---

## 2. Delivery Architecture
- **Delivery Address Snapshot:** Copied into `OrderAddressSnapshot` at checkout (recipient name, `+254` phone, county, town, street/building/landmark, delivery notes).
- **Delivery Fee:** Calculated server-side per `VendorOrder` at checkout (vendor-configured county/flat rate in MVP; `0n` for `SHOP_COLLECTION`).
- **Delivery Lifecycle (`Delivery`):**
  `PENDING` -> `PREPARING` -> `DISPATCHED` -> `DELIVERED` -> `CONFIRMED` (or `FAILED_DELIVERY` -> `RETURN_TO_VENDOR`).
- **Dispatch Evidence:** Vendor records dispatch timestamp, carrier/rider name & phone (optional), tracking/waybill reference, and optional dispatch photo (`MediaAsset`).
- **Buyer Confirmation:** Buyer explicitly confirms receipt (`POST /orders/vendor-orders/:id/confirm-receipt`), setting `Fulfilment.buyerConfirmedAt` and starting the 3-day settlement hold clock.
- **Sellers Cannot Confirm Receipt:** Vendors are strictly blocked from calling buyer-confirmation endpoints. If a buyer is unresponsive after `DELIVERED`, an admin-reviewed or configurable auto-confirmation rule (pending owner approval `OD-04`) is required.
- **Failed Delivery / Return-to-Vendor:** If delivery fails (e.g., unreachable buyer after N attempts), `Delivery.status` transitions to `FAILED_DELIVERY` / `RETURN_TO_VENDOR`, placing a hold on settlement and routing to refund/re-dispatch resolution.

---

## 3. Shop Collection Architecture (Secure Verification)
- **Eligibility:** A `Shop` must have `supportsCollection = true` and a valid physical location (`county`, `town`, collection instructions).
- **Selection ≠ Proof:** Selecting `SHOP_COLLECTION` at checkout does **not** prove collection occurred.
- **Collection Verification (`CollectionVerification`):**
  1. When `VendorOrder` transitions to `READY_FOR_COLLECTION`, the server generates a cryptographically random 8-character alphanumeric (or 6-digit + prefix) **Collection Code** (e.g., `RV-8K4M-29P`).
  2. Only the **SHA-256 hash** (`codeHash`) is stored in PostgreSQL; the plaintext code is shown **only to the authenticated buyer** in their order portal / notification.
  3. **Verification at Shop:** Buyer presents the code at the shop. Authorized shop staff (`SellerProfile` owner or future shop staff) enters the code into the Vendor Portal (`POST /vendor/orders/:id/verify-collection`).
  4. Server verifies:
     - Caller owns the `VendorOrder`'s `Shop` (or has `ADMIN` override capability).
     - `CollectionVerification.status === 'ACTIVE'` and `expiresAt > NOW()`.
     - `attemptCount < maxAttempts` (proposed max: `5`).
     - Constant-time hash comparison of submitted code vs. `codeHash`.
  5. **On Success:** `CollectionVerification` -> `VERIFIED` (`verifiedAt`, `verifiedByUserId`), `Fulfilment` -> `COMPLETED`, `buyerConfirmedAt = NOW()` (since buyer presented the secret token in person), starting the 3-day settlement hold.
  6. **Brute-Force Protection:** 5 failed attempts lock `CollectionVerification` (`LOCKED`), requiring buyer/vendor to request code regeneration (`POST /orders/vendor-orders/:id/regenerate-collection-code`) with audit logging.
