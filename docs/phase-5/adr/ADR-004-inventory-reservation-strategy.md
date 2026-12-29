# ADR-004: Inventory Reservation Strategy

**Status:** Accepted (Phase 5)  
**Domain:** Inventory & Reservation (Domain D)

## Context
Vendors retain physical inventory ownership. Concurrent buyers may attempt to purchase the last unit of a `ProductOffer`, and M-Pesa/Bank payments are asynchronous.

## Problem
How do we prevent overselling without locking vendor stock indefinitely on abandoned checkouts?

## Options Considered
1. **Deduct Stock Only on Payment Confirmation:** No reservation at checkout.
   - *Pros:* No expiry jobs needed.
   - *Cons:* High oversell risk—two buyers pay via STK Push for the last laptop, forcing painful refunds and damaged trust.
2. **Redis-Only Distributed Lock / Counter:** Track reservations in Redis.
   - *Pros:* Fast.
   - *Cons:* Violates PostgreSQL-as-source-of-truth; Redis restart or eviction causes stock drift and overselling.
3. **PostgreSQL Row-Level Locking (`FOR UPDATE`) + `InventoryReservation` Records + DB `CHECK` Constraints:** Reserve at checkout with TTL (15m STK / 24h Bank), release on expiry via BullMQ.
   - *Pros:* ACID-guaranteed oversell prevention (`reservedQuantity <= stockQuantity`), full audit trail, crash-safe.
   - *Cons:* Requires deterministic lock ordering (`offerId ASC`) and a periodic expiry job.

## Recommended Decision
Adopt **Option 3: PostgreSQL `FOR UPDATE` + `InventoryReservation` + `CHECK` constraints**.

## Consequences & Risks
- Deadlock risk mitigated by always locking `ProductOffer` rows in ascending `offerId` order.
- Late payment after reservation expiry handled gracefully via atomic re-reserve attempt or automatic `Refund` if stock is gone.

## Future Migration Considerations
If high-flash-sale contention arises later, add sharded/optimistic retry or queue-based checkout throttling without changing the DB invariant.
