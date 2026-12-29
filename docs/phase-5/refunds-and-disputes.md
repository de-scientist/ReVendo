# Phase 5 — Refunds, Returns & Disputes Architecture (Domain I)

**Policy Boundary:** Phase 5 defines the **technical state machines, authorization gates, and ledger reversal mechanics**. Final return windows, restocking fees, and statutory consumer-protection overrides require Kenyan legal review (`LEG-04`).

---

## 1. Trigger Scenarios
| Scenario |Initiator | Financial Impact | Inventory Impact |
|---|---|---|---|
| **Pre-Payment / Expired Order** | Buyer / System | None (no funds captured) | `InventoryReservation` released |
| **Paid Order Cancelled Before Dispatch** | Buyer (if allowed) / Vendor / Admin | Full `Refund` (merchandise + delivery) | Restock unless vendor OOS |
| **Delivery Failure / Return-to-Vendor** | Vendor / Admin | Full or partial `Refund` (policy-dependent delivery fee) | Restock on vendor receipt |
| **Defective / Incorrect / DOA Product** | Buyer (`ReturnRequest` / `Dispute`) | Full `Refund` on approval + settlement hold | Return to vendor |
| **Disputed Shop Collection** | Buyer (`Dispute`) | Immediate `SettlementHold`; admin investigates `CollectionVerification` audit trail | N/A |
| **Partial Refund** | Admin / Vendor (approved) | Partial `Refund` (`<= orderTotalMinor`); proportional commission reversal | Optional |

---

## 2. Technical State Machines

### Return Request (`ReturnRequest`)
`REQUESTED` -> `VENDOR_REVIEW` -> (`APPROVED_AWAITING_RETURN` | `REJECTED` -> `ESCALATED_DISPUTE`) -> `RETURN_RECEIVED` -> `REFUND_TRIGGERED` -> `CLOSED`

### Dispute (`Dispute`)
`OPENED` -> `EVIDENCE_COLLECTION` -> `UNDER_ADMIN_REVIEW` -> (`RESOLVED_BUYER_FAVOUR` | `RESOLVED_VENDOR_FAVOUR` | `RESOLVED_SPLIT`) -> `CLOSED`

- Opening a `ReturnRequest` or `Dispute` **automatically** creates a `SettlementHold` on the `VendorOrder`, preventing `VENDOR_PENDING_PROCEEDS` from moving to `VENDOR_AVAILABLE_PAYABLE`.

### Refund (`Refund`)
`REQUESTED` -> `APPROVED` -> `PROCESSING` -> (`SUCCEEDED` | `FAILED`)

---

## 3. Refund Authorization & Ledger Reversal
- **Authorization:** Vendors may initiate/approve refunds for their own `VendorOrder`s within policy; `ADMIN` (`ADMIN_REFUND_OVERRIDE`) can authorize any refund (e.g., dispute resolution or statutory CPA enforcement).
- **Amount Guard:** PostgreSQL + service layer enforce:
  $$\sum \text{Refund.amountMinor (non-FAILED)} \le \text{VendorOrder.totalMinor}$$
- **Provider Constraints:** M-Pesa B2C / Daraja Reversal APIs have time windows and tariff rules; if automated provider reversal is unavailable, `Refund` supports `BANK_TRANSFER` or `MPESA_B2C` disbursement with manual finance reconciliation.
- **Ledger Reversal Posting (Full Refund Example, KSh 100,000 + KSh 500 delivery):**
  1. `DEBIT` `PLATFORM_COMMISSION_REVENUE` — `1,000,000` (proportional commission reversed)
  2. `DEBIT` `VENDOR_PENDING_PROCEEDS (Vendor A)` — `9,050,000` (or `VENDOR_ADJUSTMENTS` if already settled)
  3. `CREDIT` `REFUND_LIABILITY` — `10,050,000`
  *(And upon outbound refund completion: `DEBIT REFUND_LIABILITY`, `CREDIT PLATFORM_CLEARING_RECEIVABLE`.)*
