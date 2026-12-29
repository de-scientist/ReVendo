# ADR-007: Commission Rule Precedence

**Status:** Accepted (Phase 5)  
**Domain:** Commission Engine (Domain F)

## Context
ReVendo starts with a 10% default commission but must support global, category-specific, vendor-specific, and time-bounded overrides without hardcoding.

## Problem
How should conflicting `CommissionRule`s (e.g., a vendor override vs. a category rule vs. global default) be resolved deterministically?

## Options Considered
1. **Priority Number Alone:** Admin assigns arbitrary integer priorities to all rules.
   - *Pros:* Flexible.
   - *Cons:* Error-prone; easy for a global promo rule to accidentally override a negotiated vendor contract.
2. **Strict Specificity Hierarchy + Priority Tie-Breaker:**
   `VENDOR_CATEGORY` > `VENDOR` > `CATEGORY` (nearest category depth) > `GLOBAL_DEFAULT`, filtered by active effective-date window, with `priority` + `version` as tie-breakers.
   - *Pros:* Predictable, self-documenting, deterministic, and easy to explain to vendors.
   - *Cons:* Requires clear UI/validation when creating overlapping rules in the same tier.

## Recommended Decision
Adopt **Option 2: Strict Specificity Hierarchy + Priority Tie-Breaker**, with `HALF_UP` integer `BigInt` rounding per `OrderItem` and `applyToDelivery = false` by default.

## Consequences & Risks
- Commission is snapshotted in `CommissionSnapshot` at checkout so future rule edits never alter past orders.
- Category hierarchy traversal (nearest ancestor) must be deterministic and unit-tested.

## Future Migration Considerations
Supports future tiered/volume-based rules by adding a `TIERED` calculation strategy on `CommissionRule` while keeping `CommissionSnapshot` unchanged.
