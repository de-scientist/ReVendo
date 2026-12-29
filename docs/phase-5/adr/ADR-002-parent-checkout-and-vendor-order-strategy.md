# ADR-002: Parent Checkout & Vendor-Order Strategy

**Status:** Accepted (Phase 5)  
**Domain:** Checkout & Order Architecture (Domain B)

## Context
A multi-vendor cart must be checked out in a single buyer flow, yet each vendor owns their inventory, fulfils independently, and settles independently.

## Problem
How should a multi-vendor checkout be represented in the order data model?

## Options Considered
1. **Single Flat `Order` Table:** One `Order` containing `OrderItem`s from multiple vendors.
   - *Pros:* Fewer tables.
   - *Cons:* Breaks down immediately when Vendor A ships via courier, Vendor B offers Shop Collection, Vendor A cancels/refunds, or Vendor B's 3-day settlement hold clears before Vendor A's.
2. **Two-Tier `CheckoutGroup` + `VendorOrder`:** One `CheckoutGroup` (buyer-facing order group + `PaymentIntent` anchor) owning `1..N` `VendorOrder`s (one per `Shop`).
   - *Pros:* Clean separation of buyer payment vs. vendor fulfilment, independent state machines, clean settlement & refund boundaries.
   - *Cons:* Slightly more joins for buyer order history; requires `PaymentAllocation` across `VendorOrder`s.

## Recommended Decision
Adopt **Option 2: `CheckoutGroup` + `VendorOrder`**.

## Consequences & Risks
- Buyer views `CheckoutGroup` (`RV-2026-000123`) as their unified receipt and sees child `VendorOrder`s (`-1`, `-2`) for tracking.
- Vendors only ever see and act on their own `VendorOrder`s.

## Future Migration Considerations
Supports future multi-warehouse fulfilment per vendor by adding multiple `Fulfilment`s per `VendorOrder` if needed without breaking `CheckoutGroup`.
