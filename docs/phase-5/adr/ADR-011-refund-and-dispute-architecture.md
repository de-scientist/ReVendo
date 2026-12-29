# ADR-011: Refund & Dispute Architecture

**Status:** Accepted (Phase 5)  
**Domain:** Refunds, Returns & Disputes (Domain I)

## Context
Orders may be cancelled, undelivered, defective, or disputed. Kenyan consumer protection laws (`LEG-04`) and provider refund constraints vary by rail.

## Problem
How should returns, disputes, and refunds be modeled without hardcoding unapproved legal policies?

## Options Considered
1. **Ad-Hoc Admin Status Edits:** Admins manually mark orders `REFUNDED` and adjust balances.
   - *Pros:* No workflow code.
   - *Cons:* Breaks financial ledger, fails to block pending settlements, no audit trail.
2. **Decoupled Technical State Machines (`ReturnRequest`, `Dispute`, `Refund`, `SettlementHold`):**
   - Opening a `ReturnRequest` or `Dispute` automatically places a `SettlementHold`.
   - `Refund` enforces `SUM(refunds) <= VendorOrder.totalMinor` and posts balanced ledger reversals.
   - Policy parameters (return window, restocking rules, admin override) are configurable.
   - *Pros:* Financially sound, blocks premature vendor payouts, adapts to final legal policy without schema rewrites.
   - *Cons:* More entities and admin portal queues.

## Recommended Decision
Adopt **Option 2: Decoupled Technical State Machines with Automatic `SettlementHold`**.

## Consequences & Risks
- M-Pesa B2C / Bank refund rails must be reconciled just like inbound payments; `Refund` is not `SUCCEEDED` until provider/finance confirms disbursement.

## Future Migration Considerations
Once `LEG-04` legal review completes, configure category/condition return windows and automated eligibility checks in `ReturnRequest` validation.
