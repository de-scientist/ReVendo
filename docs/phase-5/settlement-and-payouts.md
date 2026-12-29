# Phase 5 — Vendor Settlement & Payouts Architecture (Domain G2)

**Note:** No live payouts or B2C disbursements are implemented in Phase 5.

---

## 1. Core Settlement Principles
- **Earnings ≠ Withdrawable Balance:** A paid order creates `VENDOR_PENDING_PROCEEDS`, **not** withdrawable cash.
- **Configurable Minimum Hold:** Initial target is **3 days (72 hours)** after `Fulfilment.buyerConfirmedAt` (stored in `SystemSetting` as `SETTLEMENT_MIN_HOLD_HOURS = 72`).
- **Payout Request ≠ Completed Payout:** A `VendorSettlement` batch or `PayoutAttempt` only transitions to `COMPLETED` upon verified provider/bank disbursement confirmation.

---

## 2. Settlement Eligibility Gate (All Conditions Must Pass)
A `VendorOrder` becomes eligible to move from `VENDOR_PENDING_PROCEEDS` to `VENDOR_AVAILABLE_PAYABLE` only when **all** of the following hold:
1. `PaymentIntent.status === 'SUCCEEDED'` and payment reconciliation is clean (`reconciledAt IS NOT NULL`).
2. `VendorOrder.status === 'COMPLETED'` (delivery or shop collection confirmed).
3. `NOW() >= Fulfilment.buyerConfirmedAt + INTERVAL '72 hours'` (configurable hold elapsed).
4. **Zero active blockers:**
   - No open `Dispute` on the `VendorOrder`.
   - No `PENDING` or `APPROVED` `ReturnRequest` / `Refund`.
   - No `SettlementHold` (`FRAUD_REVIEW`, `ADMIN_HOLD`, `RECONCILIATION_HOLD`) on the `VendorOrder` or `SellerProfile`.
5. Vendor has a verified payout destination (`VendorPayoutAccount` with `status === 'VERIFIED'`).

---

## 3. Settlement & Payout Entities
- **`VendorPayoutAccount`:** Stores vendor's verified payout destination (`MPESA_B2C` phone or `BANK_ACCOUNT`), encrypted/masked details, and admin verification status.
- **`VendorSettlement`:** A settlement batch for a `SellerProfile` aggregating 1..N eligible `SettlementItem`s (each linking 1:1 to a `VendorOrder` and its `LedgerTransaction`), plus any `VENDOR_ADJUSTMENTS`.
- **`PayoutAttempt`:** A concrete disbursement attempt for a `VendorSettlement` (idempotency key, provider reference, status `INITIATED` -> `PENDING_PROVIDER` -> `SUCCEEDED` | `FAILED`).

---

## 4. Settlement & Payout State Machine

```mermaid
stateDiagram-v2
    [*] --> PENDING_HOLD : Order PAID (in VENDOR_PENDING_PROCEEDS)
    PENDING_HOLD --> ON_HOLD : Dispute / Refund / Admin Hold
    ON_HOLD --> PENDING_HOLD : Hold cleared
    PENDING_HOLD --> ELIGIBLE : 3-day hold elapsed + all gates pass
    ELIGIBLE --> BATCHED : Included in VendorSettlement
    BATCHED --> PAYOUT_PROCESSING : PayoutAttempt initiated
    PAYOUT_PROCESSING --> SETTLED : Provider confirms disbursement + Ledger posted
    PAYOUT_PROCESSING --> PAYOUT_FAILED : Provider fails (retryable with new PayoutAttempt)
    PAYOUT_FAILED --> PAYOUT_PROCESSING : Admin/System retries
```

---

## 5. Failure & Reversal Handling
- **Failed Payout:** If M-Pesa B2C or bank transfer fails, `PayoutAttempt` is marked `FAILED` (with provider error code). `VENDOR_AVAILABLE_PAYABLE` is **not** debited until `PayoutAttempt` succeeds (or if reserved in a `SETTLEMENT_IN_FLIGHT` account, it is reversed back to `VENDOR_AVAILABLE_PAYABLE`).
- **Post-Settlement Dispute / Chargeback:** If a reversal occurs after a vendor was already paid out, the platform posts a `DEBIT` to `VENDOR_ADJUSTMENTS` (creating a negative vendor payable balance that automatically offsets future settlements) and alerts admins.
