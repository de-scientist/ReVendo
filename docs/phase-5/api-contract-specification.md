# Phase 5 — API & Contract Architecture (`/api/v1`)

All contracts follow existing `@revendo/contracts` conventions: Zod schemas as single source of truth, `MinorUnitsSchema` (decimal strings) for `BigInt` money, `KenyaPhoneSchema` (`+254...`), and `paginatedResponse()`.

**Legend:** `CSRF` = `CsrfGuard` required on cookie-auth mutations. `Idem` = `Idempotency-Key` header required.

---

## 1. Buyer Endpoints

| Method | Route | Auth / Capability | Idem | Purpose & Key Contracts |
|---|---|---|---|---|
| `GET` | `/cart` | Guest cookie or `BUYER` | No | Returns `CartResponseSchema` (items grouped by `shopId`, live price-diff flags, availability warnings, `version`). |
| `POST` | `/cart/items` | Guest or `BUYER` (+CSRF) | No | Body: `{ offerId, quantity }`. Validates active offer/shop/stock & non-self-purchase. |
| `PATCH` | `/cart/items/:itemId` | Guest or `BUYER` (+CSRF) | No | Body: `{ quantity, expectedCartVersion }`. Updates quantity or returns `409 CART_VERSION_CONFLICT`. |
| `DELETE` | `/cart/items/:itemId` | Guest or `BUYER` (+CSRF) | No | Removes item from cart. |
| `POST` | `/checkout/preview` | `BUYER` (+CSRF) | No | Body: `{ cartItemIds?, selectionsByShop: [{ shopId, fulfilmentMode, addressId? }] }`. Returns ephemeral quote (totals, delivery fees, price/stock errors). |
| `POST` | `/checkout` | `BUYER` (+CSRF) | **Yes** | Body: `{ cartItemIds?, selectionsByShop, expectedGrandTotalMinor }`. Atomically creates `CheckoutGroup`, `VendorOrder`s, `InventoryReservation`s, `PaymentIntent`. Returns `201` or `409 PRICE_CHANGED / INSUFFICIENT_STOCK`. |
| `GET` | `/orders` | `BUYER` | No | Paginated list of buyer's `CheckoutGroup`s (`BuyerOrderSummarySchema`). |
| `GET` | `/orders/:checkoutGroupId` | `BUYER` (owner) | No | Full `CheckoutGroup` + child `VendorOrder`s + collection code (if `READY_FOR_COLLECTION`). |
| `POST` | `/orders/vendor-orders/:id/confirm-receipt` | `BUYER` (owner, +CSRF) | **Yes** | Buyer confirms delivery receipt; sets `buyerConfirmedAt` and schedules 3-day hold expiry. |
| `POST` | `/orders/vendor-orders/:id/cancel` | `BUYER` (owner, +CSRF) | **Yes** | Allowed only while `AWAITING_PAYMENT` (or pre-dispatch per policy). |
| `POST` | `/orders/vendor-orders/:id/returns` | `BUYER` (owner, +CSRF) | **Yes** | Opens `ReturnRequest` + automatic `SettlementHold`. |
| `POST` | `/orders/vendor-orders/:id/disputes` | `BUYER` (owner, +CSRF) | **Yes** | Opens `Dispute` + automatic `SettlementHold`. |
| `POST` | `/payments/intents/:id/attempts` | `BUYER` (owner, +CSRF) | **Yes** | Body: `{ rail: 'MPESA_STK' | 'MPESA_PAYBILL' | 'BANK_TRANSFER', mpesaPhone? }`. Initiates payment attempt. |
| `GET` | `/payments/intents/:id` | `BUYER` (owner) | No | Polls current `PaymentIntent` status (sanitized; no provider secrets). |

---

## 2. Vendor Endpoints

| Method | Route | Auth / Capability | Idem | Purpose & Key Contracts |
|---|---|---|---|---|
| `GET` | `/vendor/orders` | `VENDOR` | No | Paginated `VendorOrder`s owned by `auth.user.sellerProfileId`. |
| `GET` | `/vendor/orders/:vendorOrderId` | `VENDOR` (owner) | No | Order detail + masked buyer phone + delivery address (never full buyer account PII). |
| `POST` | `/vendor/orders/:id/acknowledge` | `VENDOR` (owner, +CSRF) | No | Transitions `PAID` -> `PROCESSING`. |
| `POST` | `/vendor/orders/:id/dispatch` | `VENDOR` (owner, +CSRF) | **Yes** | Body: `{ carrierName?, trackingRef?, dispatchMediaId? }`. Transitions to `DISPATCHED`. |
| `POST` | `/vendor/orders/:id/ready-for-collection` | `VENDOR` (owner, +CSRF) | **Yes** | Generates `CollectionVerification` (`codeHash`), notifies buyer, transitions to `READY_FOR_COLLECTION`. |
| `POST` | `/vendor/orders/:id/verify-collection` | `VENDOR` (owner, +CSRF) | **Yes** | Body: `{ collectionCode }`. Verifies code hash; max 5 attempts; marks `COMPLETED`. |
| `GET` | `/vendor/ledger/statement` | `VENDOR` | No | Paginated `LedgerEntry` statement for vendor's `VENDOR_PENDING_PROCEEDS` & `VENDOR_AVAILABLE_PAYABLE`. |
| `GET` | `/vendor/settlements` | `VENDOR` | No | Paginated `VendorSettlement`s & hold statuses. |

---

## 3. Administrator Endpoints

| Method | Route | Auth / Capability | Idem | Purpose & Key Contracts |
|---|---|---|---|---|
| `GET` | `/admin/orders` | `ADMIN` | No | Search/filter all `CheckoutGroup`s and `VendorOrder`s. |
| `POST` | `/admin/commission-rules` | `ADMIN` (+CSRF) | **Yes** | Creates new versioned `CommissionRule` (never mutates historical snapshots). |
| `GET` | `/admin/commission-rules` | `ADMIN` | No | Lists active and historical `CommissionRule`s. |
| `POST` | `/admin/payments/:id/verify-bank` | `ADMIN` (+CSRF) | **Yes** | Verifies manual bank transfer receipt (`bankRef`, `receivedAmountMinor`) + writes `AuditLog`. |
| `POST` | `/admin/settlements/batches` | `ADMIN` (+CSRF) | **Yes** | Creates `VendorSettlement` batch for eligible `VendorOrder`s. |
| `POST` | `/admin/settlements/:id/holds` | `ADMIN` (+CSRF) | **Yes** | Places/releases `SettlementHold` with mandatory reason. |
| `POST` | `/admin/refunds` | `ADMIN` (+CSRF) | **Yes** | Authorizes full/partial `Refund` + ledger reversal. |
| `POST` | `/admin/disputes/:id/resolve` | `ADMIN` (+CSRF) | **Yes** | Resolves `Dispute` (`RESOLVED_BUYER_FAVOUR` | `RESOLVED_VENDOR_FAVOUR` | `RESOLVED_SPLIT`). |

---

## 4. Provider Webhook Endpoints (Internal / External Callbacks)

| Method | Route | Auth / Verification | Idem | Purpose |
|---|---|---|---|---|
| `POST` | `/webhooks/payments/mpesa-stk` | Provider IP / HMAC / mTLS (No CSRF, No Session) | **Yes** (`providerEventId`) | Persists `PaymentEvent`, enqueues `payment-event.process`. |
| `POST` | `/webhooks/payments/mpesa-c2b-confirm` | Provider IP / HMAC / mTLS | **Yes** (`TransID`) | Persists Paybill `PaymentEvent`, matches `BillRefNumber`, enqueues processing. |

**Security Note:** Webhook endpoints never return internal stack traces, never trust unverified payloads, and never expose `DARAJA_*` secrets or `codeHash` values in any response.
