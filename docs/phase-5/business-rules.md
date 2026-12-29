# Phase 5 — Commercial & Transactional Business Rules

This document distinguishes **Confirmed Rules** (established by JB Mercantile / ReVendo), **Architectural Recommendations** (proposed engineering defaults), and **Rules Requiring Owner/Legal/Provider Approval** before Phase 6+ implementation.

---

## 1. Confirmed Business Rules (Preserved)

### 1.1 Marketplace Ownership & Roles
- **Operator:** ReVendo is owned and operated by **JB Mercantile**.
- **Inventory Ownership:** Independent approved vendors (`SellerProfile` + `Shop`) retain ownership of their physical inventory. ReVendo does not take title to vendor inventory.
- **Catalogue vs. Offer Separation:** A canonical `Product` is a shared catalogue specification and is **never directly purchasable**. Buyers always purchase a specific vendor's `ProductOffer` belonging to an `ACTIVE` `Shop` and `APPROVED` `SellerProfile`.

### 1.2 Geography, Currency & Monetary Precision
- **Initial Market:** Kenya.
- **Default Currency:** `KES` (Kenyan Shillings).
- **Integer Minor Units:** All monetary values are stored and calculated in integer minor units (KES cents: `KSh 1.00 = 100` minor units; `KSh 100,000.00 = 10,000,000` minor units).
- **No Floating-Point Arithmetic:** Floating-point numbers (`number` floats, `FLOAT`, `DOUBLE`) are strictly prohibited in pricing, commission, tax, ledger, refund, and settlement calculations.
- **Multi-Currency Readiness:** Every monetary table carries an explicit `currency` field (`CHAR(3)`, default `'KES'`). Future currencies can be enabled without rewriting ledger or order schemas, provided cross-currency carts/settlements are explicitly governed.

### 1.3 Commission Rules
- **Initial Default Commission Rate:** **10%** (`1000` basis points) of product merchandise subtotal.
- **Not Hardcoded:** Commission rates must be stored in versioned, effective-dated `CommissionRule` records—never hardcoded in application code.
- **Supported Rule Scopes:**
  - Global default rule.
  - Category-specific rules (including category hierarchy inheritance).
  - Vendor-specific (`SellerProfile`) overrides.
  - Time-bounded promotional or contractual rules (`effectiveFrom`, `effectiveTo`).
- **Worked Example (10% Default):**
  - Product subtotal: `KSh 100,000.00` (`10,000,000` minor units)
  - Commission rate: `10%` (`1000` bps)
  - Platform commission: `KSh 10,000.00` (`1,000,000` minor units)
  - Vendor proceeds (before other applicable adjustments): `KSh 90,000.00` (`9,000,000` minor units)
- **Delivery Charge Exclusion:** Delivery charges do **not** automatically become commissionable. By default, delivery fees have `0%` platform commission unless an explicit, versioned delivery-commission configuration is approved and enabled.
- **Immutability:** Existing orders never have their commission recalculated if a `CommissionRule` is subsequently edited or superseded.

### 1.4 Payment Processing Fees
- **Initial Commercial Intention:** **JB Mercantile absorbs payment processing fees** (e.g., M-Pesa transaction charges, bank transfer fees).
- **No Silent Deduction:** Payment processing fees must never be silently subtracted from vendor proceeds.
- **Configurable Policy:** The ledger and fee-allocation engine must support an explicit `FeeAllocationPolicy` (`PLATFORM_ABSORBED` initially, with future support for `VENDOR_ABSORBED` or `SPLIT` if commercial terms change), audited and recorded in separate ledger accounts.

### 1.5 Payment Methods
- **Intended Rails:**
  1. M-Pesa STK Push (Daraja)
  2. M-Pesa Paybill (Customer-initiated / C2B with reconciliation)
  3. Bank Transfer (Manual/verified reference in MVP, extensible to automated bank APIs)
- **Provider-Agnostic Design:** No provider credentials or live integrations exist in Phase 5. All provider interactions sit behind a strict adapter interface.

### 1.6 Fulfilment & Collection
- **Supported Modes:**
  1. **Delivery** to buyer's delivery address.
  2. **Shop Collection** from the vendor's physical shop (where the shop supports collection).
- **Collection Verification:** A buyer selecting "Shop Collection" at checkout is **not** proof of collection. Collection requires server-side verification using a secure collection code/token verified by authorized vendor/shop staff (or admin override with audit trail).

### 1.7 Vendor Settlements & Holds
- **Eligibility:** Vendors earn proceeds from completed, paid, and fulfilled orders, net of platform commission and applicable adjustments/refunds.
- **Minimum Settlement Hold:** At least **3 days (72 hours)** after buyer confirmation of delivery/collection (configurable via `SystemSetting` / settlement policy).
- **Hold Overrides:** Open disputes, pending/approved refunds, return requests, fraud investigations, failed payment reconciliation, or explicit administrative holds automatically block or delay settlement beyond the 3-day minimum.
- **Payout vs. Request:** A `VendorSettlement` or `PayoutAttempt` request is **not** proof of payout completion; only confirmed provider/bank settlement evidence transitions a payout to `COMPLETED`.
- **Traceability:** Every settlement line item must link directly to its underlying `VendorOrder` and `LedgerTransaction` records.

---

## 2. Architectural Recommendations (Proposed Defaults)

| Area | Proposed Rule | Rationale |
|---|---|---|
| **Cart Currency** | Single currency per cart (`KES` in Phase 6). Mixed-currency items are rejected. | Prevents ambiguous checkout totals and FX liability without an FX engine. |
| **Multi-Vendor Cart** | Buyers may add offers from multiple vendors/shops into one cart. Checkout splits them into one `CheckoutGroup` and `N` `VendorOrder`s (one per `Shop`). | Standard marketplace UX; allows independent vendor fulfilment, delivery fees, and settlement. |
| **Guest Carts** | Guest carts are permitted using an `HttpOnly` signed/opaque cart token cookie, expiring after 14 days of inactivity, and merged into the user's authenticated cart on login. | Improves conversion while keeping PostgreSQL as source of truth. |
| **Reservation TTL** | Inventory reservations created at checkout expire after **15 minutes** for STK Push / instant rails, or a configurable extended window (e.g., **24 hours**) for manual Bank Transfer / Paybill, subject to stock policy. | Balances oversell protection against locking vendor stock indefinitely on abandoned checkouts. |
| **Commission Rounding** | Integer `HALF_UP` rounding at the `OrderItem` level: `commissionMinor = (lineSubtotalMinor * rateBps + 5000n) / 10000n`. | Deterministic, reproducible across TypeScript (`BigInt`) and SQL, and avoids penny drift across items. |
| **Refund Allocation** | On full/partial refund, platform commission is reversed proportionally to the refunded merchandise amount unless policy dictates non-refundable commission. | Fair to vendors on cancelled/defective orders; configurable per refund reason. |
| **Collection Code TTL** | Shop collection verification codes expire after **7 days** (configurable) from `READY_FOR_COLLECTION`, with max **5** failed verification attempts before lock/regeneration. | Prevents brute-force guessing and stale uncollected orders. |
| **Auto-Confirmation Window** | If a vendor marks an order `DELIVERED` with dispatch/delivery evidence and the buyer neither confirms nor disputes within **X days** (proposed: 7 days), the system may auto-confirm eligibility—*requires owner & legal sign-off*. | Prevents indefinite settlement starvation if a buyer never clicks "Confirm Receipt". |

---

## 3. Rules Requiring Owner, Legal, or Provider Approval

1. **Kenya VAT / Digital Marketplace Supply (DMS) & Withholding Tax:** Whether JB Mercantile must collect/remit VAT on commissions or gross merchandise value, and whether ETIMS invoicing is required.
2. **CBK / National Payment System Act Compliance:** Holding buyer funds for 3+ days before vendor settlement may trigger Payment Service Provider (PSP) or escrow/trust-account requirements under Central Bank of Kenya regulations.
3. **Auto-Confirmation Timeout:** Exact number of days after `DELIVERED` before buyer confirmation is deemed accepted, and acceptable proof-of-delivery standards.
4. **Return Window & Consumer Protection:** Alignment of vendor-defined `ReturnPolicyType` / `returnWindowDays` with Kenya's Consumer Protection Act (e.g., defective IT equipment, DOA electronics).
5. **M-Pesa Daraja Tariffs & Settlement Fees:** Exact Safaricom C2B/STK Push and B2C disbursement fees to validate JB Mercantile's fee-absorption budget.
6. **Bank Transfer Verification SLA:** Operational SLA for finance/admin staff to verify manual bank transfers before reservation expiry.
