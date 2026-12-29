# Phase 5 — Provider-Agnostic Payment Architecture (Domain E)

**Note:** No live payment credentials or provider integrations exist in Phase 5. `PAYMENTS_ENABLED`, `PAYMENTS_LIVE_ENABLED`, and `PAYOUTS_ENABLED` remain `false` in `apps/api/src/config/env.ts`.

---

## 1. Separation of Payment Concepts

| Concept | Purpose | Cardinality |
|---|---|---|
| **`PaymentIntent`** | Represents the buyer's obligation to pay a `CheckoutGroup` (expected amount, currency, status). | 1 per `CheckoutGroup` (or multiple if retry/split needed) |
| **`PaymentAttempt`** | A single concrete attempt to collect funds via a specific method (`MPESA_STK`, `MPESA_PAYBILL`, `BANK_TRANSFER`). | 1..N per `PaymentIntent` |
| **Provider Transaction** | External provider's transaction record (e.g., Daraja `CheckoutRequestID`, `MpesaReceiptNumber`, Bank ref). | 1 per `PaymentAttempt` |
| **`PaymentEvent`** | Immutable, raw + normalized inbound webhook/callback/poll payload stored before processing. | 0..N per `PaymentAttempt` |
| **`PaymentAllocation`** | Explicitly maps confirmed `PaymentIntent` funds across the `N` `VendorOrder`s in a `CheckoutGroup`. | N per `PaymentIntent` (1 per `VendorOrder`) |
| **`Refund`** | Outbound return of funds to buyer (full or partial) linked to `VendorOrder` + `PaymentIntent`. | 0..N per `VendorOrder` |
| **`PaymentReversal`** | Provider-initiated chargeback, M-Pesa reversal, or disputed bank recall. | 0..N per `PaymentIntent` |

---

## 2. Payment Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> CREATED
    CREATED --> PENDING_PROVIDER : Attempt initiated / awaiting buyer action
    PENDING_PROVIDER --> AUTHORIZED_UNCONFIRMED : Callback received, pending verification
    PENDING_PROVIDER --> SUCCEEDED : Verified provider evidence matches amount
    AUTHORIZED_UNCONFIRMED --> SUCCEEDED : Reconciled via query/bank match
    PENDING_PROVIDER --> FAILED : Provider rejected / insufficient funds / user cancelled
    PENDING_PROVIDER --> EXPIRED : Payment window elapsed
    SUCCEEDED --> PARTIALLY_REFUNDED : Partial refund completed
    SUCCEEDED --> REFUNDED : Full refund completed
    SUCCEEDED --> REVERSED : Provider reversal / chargeback
```

**Critical Rule:** A browser redirect, frontend callback, or buyer-submitted "I have paid" click **NEVER** transitions `PaymentIntent` or `PaymentAttempt` to `SUCCEEDED`. Only validated server-side provider evidence (verified webhook + optional active `queryTransaction` confirmation, or finance-verified bank settlement) may transition payment state.

---

## 3. Provider Adapter Interface

All payment rails implement a strict TypeScript interface (`PaymentProviderAdapter`):

```typescript
export interface PaymentProviderAdapter {
  readonly rail: 'MPESA_STK' | 'MPESA_PAYBILL' | 'BANK_TRANSFER';

  initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentResult>;
  queryTransaction(input: QueryTransactionInput): Promise<ProviderTransactionStatus>;
  validateEvent(rawHeaders: Record<string, string>, rawBody: Buffer): Promise<ValidatedProviderEvent>;
  reconcile(windowStart: Date, windowEnd: Date): Promise<ReconciliationBatch>;
}
```

### Supported Future Rails
1. **M-Pesa STK Push (`MPESA_STK`):**
   - API creates `PaymentAttempt` with internal `merchantRequestRef` (`IdempotencyKey`), commits DB, then calls Daraja STK Push outside the DB transaction.
   - Daraja returns `MerchantRequestID` and `CheckoutRequestID`.
   - Callback arrives at `POST /api/v1/webhooks/payments/mpesa-stk`. If callback is delayed > 90s, a BullMQ job invokes `queryTransaction` (STK Query).
2. **M-Pesa Paybill (`MPESA_PAYBILL`):**
   - System generates a unique, deterministic `BillRefNumber` (e.g., `RV` + short code of `CheckoutGroup` / `PaymentIntent`).
   - Buyer pays via SIM toolkit/M-Pesa app. Daraja C2B Validation/Confirmation webhook posts `TransID` (`MpesaReceiptNumber`), `TransAmount`, and `BillRefNumber`.
   - Overpayments or underpayments are flagged as `AMOUNT_MISMATCH` (`PaymentEvent` persisted, order held for admin/automated reconciliation—never silently marked `PAID`).
3. **Bank Transfer (`BANK_TRANSFER`):**
   - System displays JB Mercantile's bank details + unique payment reference.
   - Buyer uploads/submits transfer reference (`POST /payments/:id/bank-proof`, optional metadata).
   - Remains `PENDING_VERIFICATION` until an authorized finance admin (or future bank API) verifies receipt on the bank statement (`POST /admin/payments/:id/verify-bank`).

---

## 4. Webhook Security, Idempotency & Event Processing

1. **Persist First, Process Second:**
   - Webhook endpoint validates authenticity (HMAC signature / IP allowlist / mutual TLS depending on provider) and immediately inserts a `PaymentEvent` row with `providerEventId` (`@@unique([provider, providerEventId])`).
   - If `(provider, providerEventId)` already exists, return `200 OK` immediately (idempotent duplicate handling).
   - Return `200 OK` quickly and enqueue a BullMQ job `payment-event.process` (or process inside a short locked transaction).
2. **Out-of-Order & Duplicate Events:**
   - Processing locks `PaymentIntent` (`SELECT ... FOR UPDATE`), checks current state, and ignores stale transitions (e.g., a late `FAILED` event after `SUCCEEDED` is logged as an anomaly, never downgrading a paid order).
3. **Amount & Currency Verification:**
   - Every confirmation checks `event.amountMinor === paymentAttempt.expectedAmountMinor` and `event.currency === paymentAttempt.currency`.
   - Mismatches transition `PaymentIntent` to `RECONCILIATION_REQUIRED` and alert finance admins.
4. **Reconciliation Job:**
   - Scheduled BullMQ job compares `PaymentAttempt`s in `PENDING_PROVIDER` > 2 minutes against provider `queryTransaction`, and runs daily settlement-report reconciliation against provider statements.
5. **Audit Logging:**
   - Every state transition, manual bank verification, and reconciliation mismatch writes an `AuditLog` record without storing raw credentials, passkeys, or full card/bank PANs.
