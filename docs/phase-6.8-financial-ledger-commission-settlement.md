# Phase 6.8 — Financial Ledger, Commission Accounting & Settlement Architecture

> **Status:** Implemented (Accounting Architecture & Simulated Settlement Workflows Only)  
> **Live Payouts / Real-Money Execution:** Strictly Disabled (`PAYOUTS_LIVE_ENABLED=false`, `REFUNDS_LIVE_ENABLED=false`)  
> **Policy Notice:** All monetary examples below use integer minor units (`KES` cents, `100` minor units = `KSh 1.00`) and illustrate the proposed accounting architecture. They **must not** be interpreted as approved commercial, commission, fee, or tax policy.

---

## 1. Architectural Overview

Phase 6.8 establishes an immutable, double-entry financial accounting foundation in `@revendo/api` (`FinancialLedgerModule`) integrated with Phases 1–6.7 (`PaymentsModule`, `CommissionModule`, `RefundsModule`, `OrdersModule`, `FulfillmentModule`, `DisputesModule`).

Core guarantees:
1. **Double-Entry Balance Invariant:** Every posted `JournalEntry` has `>= 2` `JournalLine`s with `SUM(debitMinor) === SUM(creditMinor) > 0`, enforced in `JournalEntryService`, PostgreSQL `CHECK` constraints, and PostgreSQL triggers.
2. **Integer Minor Units Only:** All monetary columns use `BIGINT` (`BigInt` in TypeScript, decimal strings at JSON boundaries). Floating-point money is forbidden.
3. **Immutability:** Posted `JournalEntry` and `JournalLine` records are immutable at both application and PostgreSQL trigger levels (`trg_journal_entry_integrity`, `trg_journal_line_immutability`). Corrections use linked reversal or adjustment entries.
4. **Operational Events ≠ Accounting Entries:** Payment initiation, refund authorization, and settlement approval do not move clearing cash or post cash settlements.
5. **Accounting ≠ Money Movement:** Posting a journal entry or marking a simulated payout `PAID` (`isSimulated=true`) does not prove real-world bank or M-Pesa disbursement.

---

## 2. Chart of Accounts (`FinancialAccount`)

System-managed baseline accounts (currency `KES`):

| Code | Name | Type | Normal Balance | Purpose |
|---|---|---|---|---|
| `1010` | Payment Clearing | `ASSET` | `DEBIT` | Verified captured buyer funds awaiting bank/M-Pesa settlement |
| `1020` | M-Pesa Clearing | `ASSET` | `DEBIT` | M-Pesa clearing asset account |
| `1030` | Bank Clearing | `ASSET` | `DEBIT` | Bank transfer clearing asset account |
| `1040` | Refund Receivable | `ASSET` | `DEBIT` | Recoverable/pending-policy refund amounts (e.g. unresolved OD-33) |
| `2010` | Vendor Payables | `LIABILITY` | `CREDIT` | Cleared vendor payables eligible for settlement |
| `2020` | Vendor Pending Payables | `LIABILITY` | `CREDIT` | Earned vendor proceeds held pending fulfillment & settlement eligibility |
| `2030` | Customer Refund Payables | `LIABILITY` | `CREDIT` | Approved/confirmed customer refund liabilities |
| `2040` | Payment Provider Payables | `LIABILITY` | `CREDIT` | Unallocated or pending-classification funds (e.g. OD-31/OD-32) |
| `4010` | Marketplace Commission Revenue | `REVENUE` | `CREDIT` | Recognized marketplace commission from immutable `OrderCommissionSnapshot`s |
| `5010` | Payment Processing Expense | `EXPENSE` | `DEBIT` | Payment provider processing fees absorbed by marketplace |
| `5020` | Refund Processing Expense | `EXPENSE` | `DEBIT` | Refund processing fees absorbed by marketplace |

Accounts referenced by any `JournalLine` cannot be deleted. System-managed accounts cannot be deleted.

---

## 3. Double-Entry Posting Rules & Examples (Integer Minor Units)

### 3.1 Verified Payment Capture (`PAYMENT_CAPTURE:<paymentIntentId>`)
Triggered atomically inside `PaymentAllocationService.allocateVerifiedPayment` **only after** provider verification succeeds and `PaymentAllocation`s are created. Uses immutable `OrderCommissionSnapshot`s.

*Illustrative Example (Order `10,000,000` minor = KSh 100,000.00, 10% snapshot commission = `1,000,000`, vendor proceeds = `9,000,000`):*
- `DEBIT` `1010 Payment Clearing`: `10,000,000`
- `CREDIT` `4010 Marketplace Commission Revenue`: `1,000,000`
- `CREDIT` `2020 Vendor Pending Payables` (Vendor A): `9,000,000`

### 3.2 Refund Authorization vs. Confirmed Refund (`REFUND_CONFIRMED:<refundId>`)
- **Authorization (`authorizeRefund`):** Does **not** post a cash refund. Records `FinancialAuditLog` and creates an active `FinancialHold` (`REFUND_AUTHORIZATION`) on the `VendorOrder` to block premature settlement.
- **Confirmed Refund (`SUCCEEDED`):** Releases the `REFUND_AUTHORIZATION` hold and posts a balanced entry. When `commissionTreatment = PENDING_POLICY_DECISION` (OD-33 unresolved), the vendor's proportional share reduces `2020 Vendor Pending Payables` and the unresolved commission portion is tracked in `1040 Refund Receivable` without inventing a commission policy.

*Illustrative Example (Partial refund `1,000,000` minor = KSh 10,000.00, `PENDING_POLICY_DECISION`):*
- `DEBIT` `2020 Vendor Pending Payables` (Vendor A): `900,000`
- `DEBIT` `1040 Refund Receivable` (Pending OD-33): `100,000`
- `CREDIT` `1010 Payment Clearing`: `1,000,000`

### 3.3 Reversal & Correction (`REVERSAL:<journalRef>`)
- Preserves the original `POSTED` `JournalEntry` untouched.
- Posts a new `POSTED` `JournalEntry` linked 1:1 via `reversesJournalEntryId` with all `debitMinor` and `creditMinor` positions swapped.
- Duplicate reversal attempts are rejected (`ConflictException`).

---

## 4. Reconciliation & Financial Holds

- **FinancialReconciliationRecord:** Tracks `PAYMENT_PROVIDER_TO_RECORD`, `PAYMENT_ALLOCATION_TO_LEDGER`, `REFUND_PROVIDER_TO_RECORD`, `REFUND_TO_LEDGER`, `VENDOR_PAYABLE_TO_SETTLEMENT`, and `SETTLEMENT_TO_PAYOUT`. Original expected/observed amounts and discrepancies are preserved after resolution.
- **FinancialHold:** Supports `VENDOR_ORDER`, `SELLER_PROFILE`, and `SETTLEMENT` scopes (`ACTIVE -> RELEASED | CANCELLED`). Holds block settlement eligibility without mutating or erasing underlying ledger payables.

---

## 5. Vendor Payable Projection & Settlement Architecture

- **Ledger-Derived Projection (`VendorPayableService`):** Computes `totalEarnedPayableMinor`, `pendingPayableMinor`, `heldPayableMinor`, `eligibleForSettlementMinor`, `settledPaidMinor`, `reservedInActiveSettlementsMinor`, `refundDeductionsMinor`, `commissionDeductedMinor`, and `adjustmentsMinor` directly from `POSTED` `JournalLine`s, active `FinancialHold`s, and `VendorSettlement`s.
- **Eligibility Gates (`SettlementEligibilityService`):** Requires `SellerProfile.status = APPROVED`, `VendorOrder.status = COMPLETED`, `PaymentIntent.status = SUCCEEDED`, no open reconciliation discrepancies, no open disputes, no active returns/refunds, no blocking `FinancialHold`s, posted payment journal entry, and configurable `SETTLEMENT_MIN_HOLD_HOURS` elapsed (defaults to `0` until OD-37 is approved).
- **Concurrency & Locking:** `calculateSettlement` locks `SellerProfile` and `VendorOrder`s `FOR UPDATE` in ascending ID order and prevents multiple settlement batches from claiming the same `VendorOrder`.
- **Maker/Checker Approval:** `approveSettlement` enforces `approverUserId !== createdByUserId` and requires an `approvalNote`. Duplicate approvals are blocked.
- **Payout Execution Boundary:** `PAYOUTS_LIVE_ENABLED=false` is enforced in `env.ts` and `SettlementService.simulatePayout`. Non-simulation providers (`MPESA_B2C`, `BANK_TRANSFER`) are blocked with `403 Forbidden`. Simulated payouts are marked `isSimulated: true`.

---

## 6. Security & Access Control

- Admin endpoints (`/api/v1/admin/finance/*`) require `SessionAuthGuard` + `CapabilitiesGuard` + `@RequireCapabilities('ADMIN')`.
- Vendor endpoints (`/api/v1/vendors/me/finance/*`) require `SessionAuthGuard` + `CapabilitiesGuard` + `@RequireCapabilities('VENDOR')` and derive `sellerProfileId` strictly from the authenticated user.
- No unrestricted client-supplied journal posting endpoint is exposed.
- All financial actions emit `FinancialAuditLog` records with sensitive-data redaction.

---

## 7. Known Limitations, Owner Decisions & Legal Dependencies

### Known Limitations
- **Admin Role Granularity:** Current capability model has a single `ADMIN` capability; maker/checker is enforced by distinct `userId` (`createdByUserId !== approvedByUserId`) rather than separate finance-preparer vs finance-approver roles.
- **Live Payout Adapters:** M-Pesa B2C and Bank Transfer adapters are intentionally unimplemented and blocked until owner, legal, and provider approvals are completed.

### Owner Decisions Register (Unapproved)
- **Prior Phases:** `OD-01` (Delivery commission), `OD-02` (Payment fee absorption), `OD-05`–`OD-26`.
- **Phase 6.8:**
  - `OD-27`: Approved chart of accounts and account ownership.
  - `OD-28`: Commission revenue recognition trigger.
  - `OD-29`: Vendor payable recognition trigger.
  - `OD-30`: Payment processing fee allocation.
  - `OD-31`: Delivery fee accounting.
  - `OD-32`: Tax account and tax liability treatment.
  - `OD-33`: Refund commission treatment.
  - `OD-34`: Vendor financial hold policy.
  - `OD-35`: Vendor settlement eligibility conditions.
  - `OD-36`: Settlement frequency and settlement period.
  - `OD-37`: Settlement hold duration (prior 3-day/72h hold remains illustrative only).
  - `OD-38`: Minimum settlement threshold.
  - `OD-39`: Settlement fee responsibility.
  - `OD-40`: Settlement approval authority and segregation of duties.
  - `OD-41`: Payout provider selection and contracts.
  - `OD-42`: Financial reconciliation ownership and escalation.
  - `OD-43`: Financial record retention requirements.

### Legal & Provider Dependencies
- `LEG-01`: CBK / National Payment System (NPS) licensing.
- `LEG-02`: KRA VAT / eTIMS compliance.
- `LEG-03`: Withholding tax and Digital Services Tax (DST) treatment.
- `PROV-01`: Safaricom Daraja B2C / bank settlement contracts and SLA verification.
