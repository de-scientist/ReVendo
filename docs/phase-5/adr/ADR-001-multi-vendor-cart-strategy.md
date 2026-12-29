# ADR-001: Multi-Vendor Cart Strategy

**Status:** Accepted (Phase 5)  
**Domain:** Cart Architecture (Domain A)

## Context
ReVendo allows buyers to browse IT equipment from multiple independent shops (`Shop`) and multiple offers (`ProductOffer`) for the same canonical `Product`.

## Problem
Should a buyer's shopping cart be restricted to a single vendor/shop at a time, or allow items from multiple vendors in one cart?

## Options Considered
1. **Single-Vendor Cart:** Reject adding an item from Shop B if Shop A's items are already in the cart (forcing cart clear or separate carts).
   - *Pros:* Simpler checkout; 1 order = 1 vendor.
   - *Cons:* Poor marketplace UX; buyers buying a laptop from Shop A and a mouse/monitor from Shop B must run two separate checkouts and two M-Pesa STK Pushes.
2. **Multi-Vendor Cart (Grouped by Shop at Checkout):** One `Cart` holds `CartItem`s from any `ACTIVE` `Shop` in the same currency (`KES`), grouped visually by `Shop` and split at checkout.
   - *Pros:* Standard e-commerce UX; higher conversion; single M-Pesa payment for the buyer.
   - *Cons:* Requires split-order checkout (`CheckoutGroup` -> `VendorOrder`s) and `PaymentAllocation`.

## Recommended Decision
Adopt **Option 2: Multi-Vendor Cart** with single-currency (`KES`) enforcement and per-shop visual grouping.

## Reasons
IT equipment buyers frequently purchase complementary items (laptop + dock + peripherals) across multiple specialized vendors.

## Consequences & Risks
- Checkout must support per-shop fulfilment selection (e.g., Delivery from Shop A, Shop Collection from Shop B).
- Risk of partial cart unavailability at checkout; mitigated by clear per-item availability/price-change flags in `GET /cart`.

## Future Migration Considerations
If future cross-currency support is added, enforce one `currency` per `Cart` (or split carts by currency) rather than mixing currencies in a single `CheckoutGroup`.
