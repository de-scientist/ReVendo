# Phase 6.7 — Returns, Refunds, Disputes & Controlled Restocking Architecture

**Status:** Implemented (Real-money refund execution strictly **DISABLED**; simulation mode only)  
**Baseline:** Phase 6.6 (`ddc874913219243adc1143556667944f68d13965`)

---

## 1. Non-Negotiable Financial & Inventory Invariants

1. **Refund is not restocking:** A refund never automatically increases `ProductOffer.stockQuantity`. Only an explicit admin-authorized `InventoryAdjustment` (`RETURN_RESTOCK`) on an `APPROVED_FOR_RESTOCK` inspected `ReturnItem` can increase physical stock.
2. **Return request is not proof of return:** Submission, approval, dispatch, physical receipt, inspection, and restocking are tracked as independent stages.
3. **Refund is not payment reversal:** `Refund`, `RefundAuthorization`, `RefundAttempt`, `RefundEvent`, and `RefundReconciliationRecord` are separate from `PaymentIntent` / `PaymentAllocation`.
4. **No frontend authority:** All eligibility, amounts, state transitions, and authorization checks are enforced server-side from persisted snapshots (`OrderItem`, `PaymentAllocation`, `Fulfillment`).
5. **Real-money refund execution is disabled:** `REFUNDS_LIVE_ENABLED=false` is enforced in `apps/api/src/config/env.ts` (fail-closed) and `SimulationRefundAdapter`. No live M-Pesa B2C or bank transfer refund instructions can be sent.
6. **BigInt minor units:** All financial calculations use `BigInt` integer minor units (`KES` cents).
7. **Preserved inventory lifecycle:** Consumed `InventoryReservation` rows remain `CONSUMED` and are never reopened for restocking.

---

## 2. State Machines

### 2.1 ReturnRequest Lifecycle
`SUBMITTED → UNDER_REVIEW / INFO_REQUESTED → APPROVED / REJECTED / WITHDRAWN`  
Approved returns: `APPROVED → AWAITING_DISPATCH → IN_TRANSIT → RECEIVED → INSPECTION_PENDING → INSPECTED → CLOSED`  
- Terminal states: `REJECTED`, `WITHDRAWN`, `CANCELLED`, `CLOSED`.
- Arbitrary jumps (e.g., `SUBMITTED → INSPECTED`, `WITHDRAWN` after `APPROVED`) are rejected with `409 Conflict`.

### 2.2 Refund Lifecycle
`REQUESTED → UNDER_REVIEW → APPROVED → AUTHORIZED → PROCESSING → SUCCEEDED`  
Failure / exception paths: `REJECTED`, `FAILED`, `CANCELLED`, `RECONCILIATION_REQUIRED`.  
- `AUTHORIZED` requires an immutable `RefundAuthorization` scoped to `authorizedAmountMinor`, `paymentAllocationId`, and `idempotencyKey`.
- Any amount, currency, or allocation mismatch on callback transitions the refund to `RECONCILIATION_REQUIRED` and creates an open `RefundReconciliationRecord`.

### 2.3 Dispute Lifecycle
`OPEN → UNDER_REVIEW / EVIDENCE_REQUESTED / INVESTIGATION / ESCALATED → RESOLVED → CLOSED`  
Additional terminal states: `REJECTED`, `WITHDRAWN`.  
- Duplicate resolution is blocked by `DisputeResolution.disputeId @unique` and row-level locking.

---

## 3. Return-Policy Precedence

Evaluated in `ReturnPolicyService` in descending precedence:
1. `PRODUCT_OFFER` scoped `ReturnPolicy`
2. `CATEGORY` scoped `ReturnPolicy`
3. `VENDOR` scoped `ReturnPolicy`
4. `GLOBAL_DEFAULT` scoped `ReturnPolicy`
5. `OrderItem` immutable snapshot (`returnPolicyType`, `returnWindowDays`) + provisional unapproved `RETURN_DEFAULT_WINDOW_DAYS` (default `7` days; marked `isApprovedPolicy=false` and `REVIEW_REQUIRED`).

**Authoritative timestamp:** Eligibility window is calculated from `Fulfillment.deliveredAt ?? Fulfillment.collectedAt` (never `buyerConfirmedAt`).

---

## 4. Refund Calculation & Payment Allocation

- Item refund amounts are computed deterministically from `OrderItem.unitPriceMinor * BigInt(quantity)`.
- Total refund against a `VendorOrder` cannot exceed `PaymentAllocation.allocatedAmountMinor - sum(active/succeeded refunds)`.
- Shipping/delivery refunds default to `0n` unless explicitly authorized by approved policy.
- Commission treatment defaults to `PENDING_POLICY_DECISION` until JB Mercantile approves commission reversal rules.

---

## 5. Inventory Inspection & Controlled Restocking

Possible `ReturnInspectionOutcome` values:
- `APPROVED_FOR_RESTOCK` (only outcome eligible for restocking)
- `REQUIRES_REPAIR`
- `QUARANTINED`
- `REJECTED_FOR_RESTOCK`
- `DISPOSED`

`InventoryRestockService.authorizeRestock` requires:
- `ReturnRequest.status` in `INSPECTED | CLOSED`
- `ReturnItem.inspectionOutcome === APPROVED_FOR_RESTOCK`
- `1 <= quantity <= (acceptedQuantity - restockedQuantity)`
- Unique `idempotencyKey` (replays return existing `InventoryAdjustment` without double-incrementing stock).

---

## 6. Concurrency, Locking & Idempotency

- Row-level `SELECT ... FOR UPDATE` locks in deterministic ascending ID order on `VendorOrder`, `OrderItem`, `ReturnRequest`, `ReturnItem`, `ProductOffer`, `Refund`, and `Dispute`.
- Database locks are **never** held across `SimulationRefundAdapter.executeRefundInstruction` calls (split into Tx 1 → Adapter → Tx 2).
- `RefundEvent` deduplicates provider callbacks via `@@unique([provider, providerEventId])`.
- Correctness does not depend on Redis/BullMQ being operational.

---

## 7. Authorization Matrix

| Capability | Buyer | Vendor (Shop Owner) | Admin |
| --- | --- | --- | --- |
| Check eligibility / request return | Own orders | — | — |
| Withdraw / dispatch return | Own returns | — | — |
| Approve / reject / receive / inspect return | — | Own shop's returns | Override/resolve |
| Authorize inventory restock | — | — | Yes (explicit) |
| Create / approve / authorize / simulate refund | View own | — | Yes |
| Open dispute | Own orders/returns | — | — |
| Submit dispute evidence | Own disputes (`SHARED_PARTIES`, `BUYER_AND_ADMIN`) | Own shop's disputes (`SHARED_PARTIES`, `VENDOR_AND_ADMIN`) | All visibilities |
| Escalate / resolve dispute | — | — | Yes (audited) |

---

## 8. Owner Decisions & Legal/Provider Dependencies

### Retained Prior Unresolved Decisions
- **OD-01**: Delivery commission treatment
- **OD-02**: Payment fee absorption
- **OD-05**: Reservation TTL
- **OD-06**: Delivery fee model
- **OD-07**: Approved delivery partners
- **OD-08**: Proof-of-delivery standards
- **OD-09**: Collection verification policy
- **OD-10**: Buyer receipt SLA
- **OD-11**: Exception escalation SLA
- **OD-12**: Vendor preparation SLA
- **OD-13**: Failed/disputed handover treatment

### Phase 6.7 Owner Decisions Required
- **OD-14**: Approved return eligibility window(s) by category/condition
- **OD-15**: Non-returnable product category exclusions
- **OD-16**: Change-of-mind return policy and restocking fee rules
- **OD-17**: Return shipping cost responsibility (buyer vs vendor vs marketplace)
- **OD-18**: Refund processing SLA target
- **OD-19**: Refund transaction fee responsibility
- **OD-20**: Commission reversal treatment on full/partial refunds
- **OD-21**: Partial refund authority limits (vendor vs admin)
- **OD-22**: Vendor return response SLA & auto-escalation SLA
- **OD-23**: Admin escalation SLA
- **OD-24**: Physical inspection standards & restocking authorization roles
- **OD-25**: Dispute appeal window & resolution authority
- **OD-26**: Evidence retention policy

### Legal & Provider Dependencies
- **LEG-01**: CBK / National Payment System licensing & escrow/refund compliance
- **LEG-02**: KRA VAT / eTIMS credit-note requirements for refunds
- **LEG-03**: Withholding tax and Digital Services Tax adjustments on refunded orders
- **PROV-01**: Safaricom Daraja / bank refund API capabilities and signed commercial contracts
