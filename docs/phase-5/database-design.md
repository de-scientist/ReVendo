# Phase 5 — Data Model & Database Design (PostgreSQL + Prisma)

**Baseline Reviewed:** `prisma/schema.prisma` (581 lines, 8 applied migrations through `20261228190000_phase3_6_public_catalogue_indexes`).  
**Migration Principle:** **Strictly Additive.** No destructive migrations, no dropping existing columns/tables, and no production DB operations in Phase 5.

---

## 1. Conventions & Cross-Cutting Standards

- **Primary Keys:** `String @id @default(cuid()) @db.VarChar(30)` (matching existing Phase 1–4 convention).
- **Monetary Amounts:** `BigInt` (PostgreSQL `BIGINT`) in integer minor units (KES cents: `125000` = `KSh 1,250.00`). Never `Float`.
- **Rates / Percentages:** `Int` in basis points (`1000` = `10.00%`). `Decimal` is avoided unless an explicit non-bps tax/FX rate requires it in a future phase.
- **Currency:** `String @default("KES") @db.VarChar(3)` on every monetary table.
- **Timestamps:** `DateTime` (PostgreSQL `TIMESTAMP(3)`), always treated as **UTC** by application and database.
- **Deletion & Retention:** All financial, order, payment, ledger, and settlement foreign keys use `onDelete: Restrict`. Only ephemeral `CartItem`s (`Cart` -> `CartItem`) may use `onDelete: Cascade`. Financial records are retained >= 7 years (KRA statutory retention); user deletion anonymizes PII on `User` without deleting `CheckoutGroup` / `LedgerEntry`.

---

## 2. Additive Changes to Existing Models (Phase 6+)

| Existing Model | Additive Change | Migration Safety |
|---|---|---|
| `ProductOffer` | Add `reservedQuantity Int @default(0)` + `CHECK ("reservedQuantity" >= 0 AND "reservedQuantity" <= "stockQuantity")` | Additive with default `0`; zero downtime, non-blocking |
| `Shop` | Add `supportsCollection Boolean @default(false)`, `collectionInstructions String? @db.Text`, `defaultDeliveryFeeMinor BigInt?` | Additive nullable/defaulted columns |
| `User`, `SellerProfile`, `Shop`, `Product`, `ProductOffer`, `Category` | Add reverse relation fields for new transactional models | Schema-level only; zero SQL DDL impact |

---

## 3. Proposed Transactional Models

### 3.1 Cart Domain
- **`Cart`**
  - *Purpose:* Stores active or merged shopping cart for a buyer or guest.
  - *Ownership & Relationships:* Optional `userId` (`User`, `Restrict`), `items` (`CartItem[]`).
  - *Required Fields:* `id`, `status` (`ACTIVE | MERGED | CONVERTED | EXPIRED`), `currency` (`KES`), `version` (`Int @default(1)`), `expiresAt`.
  - *Unique Constraints:* Partial unique index on `(userId) WHERE status = 'ACTIVE'`; `guestTokenHash @unique`.
  - *Indexes:* `(status, expiresAt)`.
  - *Security:* Never store raw guest cart token; store SHA-256 `guestTokenHash`.
- **`CartItem`**
  - *Purpose:* Line item referencing a `ProductOffer`.
  - *Relationships:* `cartId` (`Cart`, `Cascade`), `offerId` (`ProductOffer`, `Restrict`).
  - *Required Fields:* `id`, `cartId`, `offerId`, `quantity` (`Int`), `unitPriceSnapshotMinor` (`BigInt`), `currency`.
  - *Unique Constraints:* `@@unique([cartId, offerId])`.
  - *State / Immutability:* Mutable while cart is `ACTIVE`; deleted or frozen on checkout.

### 3.2 Checkout & Order Domain
- **`CheckoutGroup`**
  - *Purpose:* Parent buyer-facing order group & payment anchor (`orderNumber` e.g. `RV-2026-000123`).
  - *Ownership & Relationships:* `buyerUserId` (`User`, `Restrict`), `vendorOrders` (`VendorOrder[]`), `paymentIntents` (`PaymentIntent[]`).
  - *Required Fields:* `id`, `orderNumber @unique`, `buyerUserId`, `status` (`AWAITING_PAYMENT | PARTIALLY_PAID | PAID | PARTIALLY_COMPLETED | COMPLETED | CANCELLED | EXPIRED`), `currency`, `merchandiseSubtotalMinor`, `deliveryTotalMinor`, `grandTotalMinor`.
  - *Indexes:* `(buyerUserId, createdAt)`, `(status, createdAt)`.
  - *Immutability:* Monetary totals and `buyerUserId` are immutable after creation.
- **`VendorOrder`**
  - *Purpose:* Single-shop fulfilment & settlement unit within a `CheckoutGroup`.
  - *Ownership & Relationships:* `checkoutGroupId` (`CheckoutGroup`, `Restrict`), `sellerProfileId` (`SellerProfile`, `Restrict`), `shopId` (`Shop`, `Restrict`), `items` (`OrderItem[]`), `fulfilment` (`Fulfilment?`).
  - *Required Fields:* `id`, `vendorOrderNumber @unique`, `checkoutGroupId`, `sellerProfileId`, `shopId`, `status`, `fulfilmentMode` (`DELIVERY | SHOP_COLLECTION`), `currency`, `merchandiseSubtotalMinor`, `deliveryFeeMinor`, `deliveryCommissionMinor`, `commissionTotalMinor`, `vendorProceedsMinor`, `totalMinor`.
  - *Indexes:* `(checkoutGroupId)`, `(sellerProfileId, status, createdAt)`, `(shopId, status, createdAt)`.
  - *Immutability:* All monetary fields and ownership IDs are immutable after creation.
- **`OrderItem`**
  - *Purpose:* Immutable commercial snapshot of a purchased `ProductOffer`.
  - *Relationships:* `vendorOrderId` (`VendorOrder`, `Restrict`), `productId` (`Product`, `Restrict`), `offerId` (`ProductOffer`, `Restrict`), `commissionSnapshot` (`CommissionSnapshot?`).
  - *Required Fields:* `id`, `vendorOrderId`, `productId`, `offerId`, `vendorSku`, `productName`, `brandName`, `model`, `condition`, `unitPriceMinor`, `quantity`, `lineSubtotalMinor`, `currency`, `warrantyType`, `returnPolicyType`.
  - *Immutability:* **100% immutable** after insert.
- **`OrderAddressSnapshot`**
  - *Purpose:* Immutable delivery address captured at checkout.
  - *Relationships:* `checkoutGroupId` (`CheckoutGroup`, `Restrict`), optional `vendorOrderId`.
  - *Required Fields:* `recipientName`, `recipientPhone` (`+254` E.164), `county`, `town`, `streetAddress`, `landmark?`, `deliveryNotes?`.

### 3.3 Inventory Reservation Domain
- **`InventoryReservation`**
  - *Purpose:* Time-bounded stock hold per `VendorOrder` + `ProductOffer`.
  - *Relationships:* `offerId` (`ProductOffer`, `Restrict`), `vendorOrderId` (`VendorOrder`, `Restrict`), `orderItemId` (`OrderItem`, `Restrict`).
  - *Required Fields:* `id`, `offerId`, `vendorOrderId`, `orderItemId`, `quantity` (`Int`), `status` (`ACTIVE | CONFIRMED | RELEASED | EXPIRED`), `expiresAt`.
  - *Indexes:* `(status, expiresAt)`, `(offerId, status)`, `(vendorOrderId)`.
  - *Check Constraints:* `quantity > 0`.

### 3.4 Payment Domain
- **`PaymentIntent`**
  - *Purpose:* Tracks buyer's payment obligation for a `CheckoutGroup`.
  - *Relationships:* `checkoutGroupId` (`CheckoutGroup`, `Restrict`), `buyerUserId` (`User`, `Restrict`).
  - *Required Fields:* `id`, `checkoutGroupId`, `buyerUserId`, `referenceCode @unique` (e.g. Paybill `BillRefNumber`), `expectedAmountMinor`, `confirmedAmountMinor`, `currency`, `status` (`CREATED | PENDING_PROVIDER | AUTHORIZED_UNCONFIRMED | SUCCEEDED | FAILED | EXPIRED | PARTIALLY_REFUNDED | REFUNDED | REVERSED | RECONCILIATION_REQUIRED`).
  - *Indexes:* `(checkoutGroupId)`, `(status, createdAt)`.
- **`PaymentAttempt`**
  - *Purpose:* Single provider attempt (`MPESA_STK`, `MPESA_PAYBILL`, `BANK_TRANSFER`).
  - *Relationships:* `paymentIntentId` (`PaymentIntent`, `Restrict`).
  - *Required Fields:* `id`, `paymentIntentId`, `rail`, `idempotencyKey @unique`, `providerCheckoutId?`, `providerReceiptNumber?`, `amountMinor`, `currency`, `status`, `initiatedAt`, `confirmedAt?`.
  - *Unique Constraints:* `@@unique([rail, providerReceiptNumber])` (nullable-safe in PG).
- **`PaymentEvent`**
  - *Purpose:* Append-only inbound webhook/poll/bank verification payload.
  - *Required Fields:* `id`, `paymentIntentId?`, `paymentAttemptId?`, `provider`, `providerEventId`, `eventType`, `amountMinor?`, `currency?`, `rawPayload` (`Json`, redacted of secrets), `processingStatus` (`RECEIVED | PROCESSED | IGNORED_DUPLICATE | FAILED`), `receivedAt`, `processedAt?`.
  - *Unique Constraints:* `@@unique([provider, providerEventId])`.
- **`PaymentAllocation`**
  - *Purpose:* Allocates confirmed `PaymentIntent` amount to each `VendorOrder`.
  - *Unique Constraints:* `@@unique([paymentIntentId, vendorOrderId])`.

### 3.5 Commission & Financial Ledger Domain
- **`CommissionRule`**
  - *Purpose:* Versioned, effective-dated commission configuration.
  - *Required Fields:* `id`, `scope` (`GLOBAL_DEFAULT | CATEGORY | VENDOR | VENDOR_CATEGORY`), `sellerProfileId?`, `categoryId?`, `rateBps` (`Int`), `fixedFeeMinor` (`BigInt`), `applyToDelivery` (`Boolean`), `currency`, `version`, `priority`, `effectiveFrom`, `effectiveTo?`, `isActive`, `createdByUserId`.
  - *Indexes:* `(isActive, scope, effectiveFrom, effectiveTo)`.
- **`CommissionSnapshot`**
  - *Purpose:* Immutable commission calculation record per `OrderItem`.
  - *Relationships:* `orderItemId @unique` (`OrderItem`, `Restrict`), `commissionRuleId` (`CommissionRule`, `Restrict`).
  - *Required Fields:* `id`, `orderItemId`, `commissionRuleId`, `ruleVersion`, `ruleScope`, `rateBps`, `fixedFeeMinor`, `baseAmountMinor`, `commissionMinor`, `vendorProceedsMinor`, `currency`, `roundingMode` (`HALF_UP`).
- **`FinancialAccount`**
  - *Purpose:* Ledger account in the Chart of Accounts.
  - *Required Fields:* `id`, `code @unique` (e.g. `PLATFORM_CLEARING_RECEIVABLE` or `VENDOR_PENDING:<sellerProfileId>`), `accountType`, `normalBalance` (`DEBIT | CREDIT`), `sellerProfileId?`, `currency`.
- **`LedgerTransaction`**
  - *Purpose:* Atomic balanced journal header.
  - *Required Fields:* `id`, `sourceKey @unique`, `eventType`, `referenceType`, `referenceId`, `currency`, `reversesTransactionId?`, `postedAt`.
  - *Immutability:* Strictly append-only.
- **`LedgerEntry`**
  - *Purpose:* Individual `DEBIT` or `CREDIT` line in a `LedgerTransaction`.
  - *Relationships:* `ledgerTransactionId` (`LedgerTransaction`, `Restrict`), `financialAccountId` (`FinancialAccount`, `Restrict`).
  - *Required Fields:* `id`, `ledgerTransactionId`, `financialAccountId`, `direction` (`DEBIT | CREDIT`), `amountMinor` (`BigInt` > 0), `currency`, `createdAt`.
  - *Indexes:* `(financialAccountId, createdAt)`, `(ledgerTransactionId)`.

### 3.6 Settlement & Payout Domain
- **`VendorPayoutAccount`:** `sellerProfileId`, `rail` (`MPESA_B2C | BANK_ACCOUNT`), masked/encrypted account ref, `status` (`PENDING_VERIFICATION | VERIFIED | SUSPENDED`).
- **`VendorSettlement`:** `sellerProfileId`, `settlementNumber @unique`, `status` (`DRAFT | ELIGIBLE | PAYOUT_PROCESSING | SETTLED | FAILED`), `grossProceedsMinor`, `adjustmentsMinor`, `netPayoutMinor`, `currency`.
- **`SettlementItem`:** `vendorSettlementId`, `vendorOrderId @unique` (prevents double-settlement of an order!), `netAmountMinor`, `ledgerTransactionId`.
- **`PayoutAttempt`:** `vendorSettlementId`, `idempotencyKey @unique`, `providerRef?`, `amountMinor`, `status`, `initiatedAt`, `completedAt?`.

### 3.7 Fulfilment, Returns & Disputes Domain
- **`Fulfilment`:** `vendorOrderId @unique`, `mode` (`DELIVERY | SHOP_COLLECTION`), `status`, `buyerConfirmedAt?`, `settlementEligibleAt?`.
- **`Delivery`:** `fulfilmentId @unique`, `addressSnapshotId`, `carrierName?`, `trackingRef?`, `dispatchedAt?`, `deliveredAt?`, `status`.
- **`CollectionVerification`:** `fulfilmentId @unique`, `codeHash` (SHA-256, never plaintext), `status` (`ACTIVE | VERIFIED | LOCKED | EXPIRED`), `attemptCount`, `maxAttempts`, `expiresAt`, `verifiedAt?`, `verifiedByUserId?`.
- **`ReturnRequest`:** `vendorOrderId`, `buyerUserId`, `reason`, `status`, `requestedAt`, `resolvedAt?`.
- **`Refund`:** `vendorOrderId`, `paymentIntentId`, `amountMinor`, `currency`, `reason`, `status`, `idempotencyKey @unique`, `authorizedByUserId`.
- **`Dispute`:** `vendorOrderId`, `openedByUserId`, `status`, `resolution?`, `resolvedByUserId?`, `openedAt`, `resolvedAt?`.
- **`SettlementHold`:** `vendorOrderId?`, `sellerProfileId`, `reason` (`DISPUTE | REFUND | FRAUD_REVIEW | RECONCILIATION | ADMIN_HOLD`), `status` (`ACTIVE | RELEASED`), `placedByUserId?`, `releasedByUserId?`.
