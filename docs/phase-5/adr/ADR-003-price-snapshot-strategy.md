# ADR-003: Price & Commercial Snapshot Strategy

**Status:** Accepted (Phase 5)  
**Domain:** Order Data & Price Integrity (Domain C)

## Context
Vendors continuously update `ProductOffer` prices, stock, warranties, and return policies, and admins update `Product` specs and `CommissionRule`s.

## Problem
How do we ensure historical orders and financial statements remain accurate and legally defensible after live data changes?

## Options Considered
1. **Live Foreign-Key Lookups:** `OrderItem` references `ProductOffer` and reads price/warranty/commission dynamically.
   - *Pros:* Minimal columns.
   - *Cons:* Catastrophic data corruption—editing an offer price or commission rule retroactively mutates past orders.
2. **Immutable Purchase-Time Snapshots:** `OrderItem` and `CommissionSnapshot` copy and freeze all commercial, product, warranty, return, and commission fields at checkout commit.
   - *Pros:* Complete historical immutability, auditability, and dispute defensibility.
   - *Cons:* Moderate storage duplication per order line.

## Recommended Decision
Adopt **Option 2: Immutable Purchase-Time Snapshots** (`OrderItem`, `CommissionSnapshot`, `OrderAddressSnapshot`).

## Consequences & Risks
- `OrderItem` must never be updated after creation.
- `ProductOffer`, `Product`, `Shop`, and `CommissionRule` must use `ON DELETE RESTRICT` so historical references remain intact.

## Future Migration Considerations
If tax/VAT line snapshots (`eTIMS`) are required (`LEG-02`), add immutable `taxRateBps` and `taxMinor` columns to `OrderItem` before Phase 6.2.
