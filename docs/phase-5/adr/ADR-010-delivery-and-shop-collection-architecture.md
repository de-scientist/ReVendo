# ADR-010: Delivery & Shop Collection Architecture

**Status:** Accepted (Phase 5)  
**Domain:** Fulfilment & Collection (Domain H)

## Context
Buyers can choose Delivery or Shop Collection (where supported by the vendor's shop). No third-party courier API is integrated in the MVP.

## Problem
How do we support both fulfilment modes while preventing fraudulent "collected" claims by either buyers or sellers?

## Options Considered
1. **Status-Only Toggle:** Vendor clicks "Mark Collected" or buyer clicks "I Collected".
   - *Pros:* Trivial to implement.
   - *Cons:* Zero cryptographic proof; vendor could mark uncollected order as collected to trigger 3-day settlement clock, or buyer could collect and claim non-receipt.
2. **Dual-Control Fulfilment (`Delivery` with dispatch evidence + buyer confirmation; `CollectionVerification` with hashed secret token):**
   - Delivery: Vendor submits dispatch evidence; buyer confirms receipt (never vendor).
   - Collection: Server issues secret collection code to buyer (stores SHA-256 `codeHash`); shop staff verifies code at pickup (`maxAttempts = 5`).
   - *Pros:* Proves physical handoff at shop without third-party hardware; blocks brute-force and buyer-side bypass.
   - *Cons:* Requires buyer to present code at shop and vendor portal verification UI.

## Recommended Decision
Adopt **Option 2: Dual-Control Fulfilment with Hashed `CollectionVerification`**.

## Consequences & Risks
- If a buyer loses their phone/code, they can regenerate a new code from their authenticated account (invalidating the old `codeHash`), or an `ADMIN` can resolve via `Dispute` with audit trail.

## Future Migration Considerations
`Delivery` can later integrate Kenyan courier webhooks (e.g., Sendy, Wells Fargo, G4S) by populating `carrierName`, `trackingRef`, and webhook-driven `DELIVERED` transitions.
