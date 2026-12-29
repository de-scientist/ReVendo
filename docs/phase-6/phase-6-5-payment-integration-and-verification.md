# Phase 6.5 — Payment Integration, Verification & Multi-Vendor Transaction Reconciliation

**Status:** Corrected by Phase 6.5-R (Simulation & Daraja Sandbox Ready; Production Disabled)
**Baseline:** Phase 6.4 (`main` @ `6c628f9098e8d8492653ace3c91ae341bb1c0897`)  
**Scope:** Provider-independent payment domain (`PaymentIntent`, `PaymentAttempt`, `PaymentEvent`, `PaymentAllocation`, `PaymentReconciliationRecord`), `SimulationPaymentProvider`, `MpesaDarajaSandboxProvider` (Daraja API v1 Sandbox), `MpesaPaybillReconciliationAdapter`, `ManualBankTransferVerificationAdapter`, persist-first webhook ingestion, verified multi-vendor allocation, `COMMITTED` inventory reservation lifecycle, buyer payment panel on `/orders/[checkoutGroupId]`, admin payment operations console at `/admin/payments`, shared `@revendo/contracts`, unit & PostgreSQL integration tests.

---

## 1. Strict Production Safety Boundary

- `PAYMENT_ENVIRONMENT` defaults to `simulation` (`simulation` | `sandbox` | `production`).
- Production payments are **disabled by default** (`PAYMENT_PRODUCTION_AUTHORIZED=false`, `PAYMENTS_LIVE_ENABLED=false`).
- `loadEnv()` and `PaymentConfigService.getActiveEnvironment()` fail closed if `PAYMENT_ENVIRONMENT=production` is requested without `NODE_ENV=production`, `PAYMENTS_LIVE_ENABLED=true`, and `PAYMENT_PRODUCTION_AUTHORIZED=true`.
- Frontend requests can never choose `PAYMENT_ENVIRONMENT`.
- No live money movement, B2C payouts, vendor settlements, double-entry ledger postings, or automated refunds are implemented in Phase 6.5.

---

## 2. Payment Domain & State Machines

1. **`PaymentIntent`** (`PAY-YYYY-XXXXXXXXXX`, `@unique checkoutGroupId`):
   - Authoritative server-side `amountMinor` (`BigInt`, KES) derived from `CheckoutGroup.merchandiseSubtotalMinor` (merchandise-only test scenario while `OD-01`, `OD-02`, `OD-05`, `OD-06`, `LEG-02`, `LEG-03` remain unresolved).
   - Statuses: `CREATED`, `PENDING`, `SUCCEEDED`, `FAILED`, `EXPIRED`, `CANCELLED`, `REQUIRES_RECONCILIATION`, `REVERSED`.
2. **`PaymentAttempt`** (`ATT-YYYY-XXXXXXXXXX`):
   - Persisted **before** contacting any provider adapter.
   - Enforces `@@unique([provider, providerTransactionRef])` so a provider transaction reference cannot be applied twice.
   - Statuses: `CREATED`, `INITIATED`, `AWAITING_PROVIDER`, `SUCCEEDED`, `FAILED`, `CANCELLED`, `EXPIRED`, `UNKNOWN`, `REQUIRES_RECONCILIATION`.
3. **`PaymentEvent`**:
   - Immutable append-only provider evidence (`@@unique([provider, providerEventId])`, `payloadDigest` SHA-256, `sanitizedPayload`).
   - Persist-first before any state transition. Duplicate callbacks return `IGNORED_DUPLICATE`.
4. **`PaymentAllocation`**:
   - Atomic 1-to-1 allocation per `VendorOrder` (`@@unique([paymentIntentId, vendorOrderId])`) inside a `SELECT ... FOR UPDATE` transaction.
   - Enforces `SUM(allocatedAmountMinor) === PaymentIntent.amountMinor === verifiedAmountMinor`.
   - Transitions `CheckoutGroup.status` & `VendorOrder.status` to `PAID`, and commits `ACTIVE` `InventoryReservation`s to `COMMITTED` (`committedAt` set) **without** decrementing `ProductOffer.stockQuantity` or `ProductOffer.reservedQuantity`.
5. **`PaymentReconciliationRecord`**:
   - Captures `UNMATCHED_PAYMENT`, `AMOUNT_MISMATCH`, `REFERENCE_MISMATCH`, `LATE_PAYMENT_AFTER_EXPIRY`, `DUPLICATE_PAYMENT`, `EXCESS_PAYMENT`, `UNKNOWN_OUTCOME`, `REVERSAL_RECEIVED`, and `MANUAL_BANK_VERIFICATION`.

---

## 3. Provider Adapters & Daraja Sandbox Reference

- **Official Safaricom Daraja API v1 Sandbox Endpoints**:
  - OAuth: `GET https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials`
  - STK Push: `POST https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest`
  - STK Push Query: `POST https://sandbox.safaricom.co.ke/mpesa/stkpushquery/v1/query`
  - Password: `base64(BusinessShortCode + Passkey + Timestamp)` (`YYYYMMDDHHmmss` in EAT UTC+3).
- **Callback Security Limitation**:
  - Safaricom Daraja STK Push callbacks are **not** cryptographically signed. ReVendo mitigates this via HTTPS callback URLs, unpredictable `CheckoutRequestID`/`MerchantRequestID` correlation, strict `ResultCode` + `MpesaReceiptNumber` + `Amount` validation, `stkpushquery` corroboration when sandbox credentials are configured, 64KB payload size limits, rate limiting, and persist-first deduplication.
- **Paybill & Bank Transfer**:
  - `MpesaPaybillReconciliationAdapter` normalizes C2B Paybill notifications and retains unmatched evidence (`UNMATCHED_PAYMENT`) for admin investigation.
  - `ManualBankTransferVerificationAdapter` records buyer-declared references as `AWAITING_PROVIDER` + `MANUAL_BANK_VERIFICATION` and only confirms funds upon authorized `ADMIN` verification (`POST /api/v1/admin/payments/attempts/:paymentAttemptId/verify-bank`).

---

## 4. Late, Duplicate, Out-of-Order & Reversed Events

- **Late Payment After Expiry**: Evidence is persisted, `PaymentIntent` & `CheckoutGroup.paymentStatus` move to `REQUIRES_RECONCILIATION`, `LATE_PAYMENT_AFTER_EXPIRY` record is created, and the order is **never** auto-fulfilled or re-reserved.
- **Duplicate / Stale Callbacks**: `@@unique([provider, providerEventId])` and `SUCCEEDED` state guards prevent double allocation and prevent stale `FAILED` callbacks from downgrading a `SUCCEEDED` payment.
- **Reversals**: Transition `PaymentIntent` to `REVERSED`, mark `PaymentAllocation`s `REVERSED`, and open a `REVERSAL_RECEIVED` reconciliation record without ledger postings or automated refunds.
- **Background Processing**: Redis (`127.0.0.1:6379`) and BullMQ are not installed/running in this environment; synchronous durable persist-first processing is used and documented.

---

## 5. API Endpoints & Frontend Routes

- **Buyer APIs**: `POST /api/v1/payments/intents` (`CsrfGuard`, `Idempotency-Key`), `GET /api/v1/payments/history`, `GET /api/v1/payments/intents/:paymentIntentId`, `GET /api/v1/payments/intents/:paymentIntentId/attempts`, `GET /api/v1/orders/groups/:checkoutGroupId/payment`.
- **Webhook API**: `POST /api/v1/payments/webhooks/mpesa` (64KB JSON limit, throttled, no browser session).
- **Admin APIs**: `GET /api/v1/admin/payments`, `GET /api/v1/admin/payments/:paymentIntentId`, `GET /api/v1/admin/payments/reconciliations`, `POST /api/v1/admin/payments/reconciliations/:recordId/resolve`, `POST /api/v1/admin/payments/attempts/:paymentAttemptId/verify-bank`, `POST /api/v1/admin/payments/attempts/:paymentAttemptId/query`, `POST /api/v1/admin/payments/paybill/intake`.
- **Frontend**:
  - Buyer payment panel integrated into `/orders/[checkoutGroupId]` (`CheckoutGroupPaymentPanel`).
  - Admin payment operations console at `/admin/payments`.

---

## 6. Database Migration & Phase 6.6 Contract

- Migration: `prisma/migrations/20261229220000_phase6_5_payment_domain/migration.sql` (additive forward-only with monetary `CHECK` constraints).
- Corrective Migration (Phase 6.5-R): `prisma/migrations/20261229233000_phase6_5r_committed_reservation_state/migration.sql` (adds `COMMITTED` to `InventoryReservationStatus` and `committedAt` to `InventoryReservation`).
- **Phase 6.6 Integration Contract**: Settlement/ledger modules will consume verified `PaymentAllocation` records only after resolving `OD-01`, `OD-02`, `OD-03`, `OD-05`, `OD-06`, `LEG-01`, `LEG-02`, and `LEG-03`.

---

## 7. Phase 6.5-R — Payment & Inventory Lifecycle Integrity

1. **Payment Confirmation vs. Physical Stock Consumption**:
   - Invariant: `availableQuantity = stockQuantity - reservedQuantity`.
   - Payment confirmation (`PaymentAllocationService.allocateVerifiedPayment`) transitions `InventoryReservation.status` from `ACTIVE` to `COMMITTED` and leaves `stockQuantity` and `reservedQuantity` unchanged.
   - Physical stock deduction (`stockQuantity -= qty`, `reservedQuantity -= qty`, `status -> CONSUMED`) is deferred to an explicit authorized fulfillment operation (`InventoryService.consumeCommittedReservationsForFulfillment`), which is not exposed via any public endpoint in this phase.
2. **Reservation States & Valid Transitions**:
   - `ACTIVE` (holds stock, eligible for TTL expiration and unpaid cancellation) -> `COMMITTED` (payment confirmed), `EXPIRED` (TTL elapsed unpaid), or `RELEASED` (unpaid cancellation).
   - `COMMITTED` (holds stock, **never** expires automatically, **never** releasable via unpaid cancellation) -> `CONSUMED` (authorized fulfillment) or `RELEASED` (authorized post-payment cancellation/refund workflow only).
   - `CONSUMED`, `RELEASED`, `EXPIRED`: terminal states; do not hold stock.
3. **Expiration & Cancellation Protection**:
   - `ReservationExpirationService.expireDueReservations` only expires `ACTIVE` reservations on non-`PAID` `CheckoutGroup`s.
   - `OrdersService.cancelVendorOrder` and `OrdersService.cancelCheckoutGroup` reject non-`UNPAID`, `PAID`, or `COMMITTED`/`CONSUMED`-backed orders with `409 Conflict`.
4. **Reversals & Late Payments**:
   - Late payments after expiry persist evidence and open `LATE_PAYMENT_AFTER_EXPIRY` reconciliation without auto-reserving or fulfilling.
   - Reversals mark `PaymentIntent` and `PaymentAllocation`s `REVERSED`, open `REVERSAL_RECEIVED` reconciliation, record an `AuditLog`, and do not blindly release `COMMITTED` inventory.
5. **Inventory Reconciliation Formula**:
   - `stockHoldingQuantity = SUM(ACTIVE) + SUM(COMMITTED)`.
   - `InventoryService.reconcileReservedQuantities` detects mismatches against `ProductOffer.reservedQuantity`, negative stock/reserved counts, and `stockHoldingQuantity > stockQuantity`, flagging unsafe conditions for operator intervention.
6. **Historical Data Note**:
   - Pre-6.5-R `PAID` orders processed under the prior `CONSUMED` behavior already had `stockQuantity` and `reservedQuantity` decremented; they are not blindly mutated by the forward-only migration.
