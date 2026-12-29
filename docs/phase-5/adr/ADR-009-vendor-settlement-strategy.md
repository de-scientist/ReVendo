# ADR-009: Vendor Settlement Strategy

**Status:** Accepted (Phase 5)  
**Domain:** Vendor Settlements & Payouts (Domain G2)

## Context
Vendors earn proceeds from completed orders, subject to a minimum 3-day hold after buyer confirmation and overrides for disputes, refunds, or fraud/admin holds.

## Problem
How should settlement eligibility, holds, and payout execution be structured?

## Options Considered
1. **Immediate Payout on Payment:** Disburse to vendor as soon as M-Pesa payment succeeds.
   - *Pros:* Fast vendor cashflow.
   - *Cons:* Catastrophic fraud/non-delivery exposure; violates 3-day hold rule.
2. **Hold-Gated Settlement Batches (`VendorSettlement` + `SettlementItem` + `PayoutAttempt`):** Proceeds sit in `VENDOR_PENDING_PROCEEDS` until `Fulfilment.buyerConfirmedAt + 72h` (configurable) AND zero active `SettlementHold`/`Dispute`/`Refund`, then move to `VENDOR_AVAILABLE_PAYABLE` for batched payout.
   - *Pros:* Protects buyers and JB Mercantile, enforces 1:1 `SettlementItem.vendorOrderId` uniqueness (no double-payout), separates payout request from confirmed disbursement.
   - *Cons:* Requires scheduled hold-release worker and regulatory review (`LEG-01`).

## Recommended Decision
Adopt **Option 2: Hold-Gated Settlement Batches**.

## Consequences & Risks
- Failed `PayoutAttempt`s never lose money or double-pay; retries create a new `PayoutAttempt` under the same `VendorSettlement`.
- Pending legal review (`LEG-01`) on CBK/PSP rules for holding vendor funds.

## Future Migration Considerations
Supports automated scheduled payouts (e.g., weekly/daily) or vendor-initiated withdrawal requests once `PAYOUTS_ENABLED=true` and regulatory approvals are secured.
