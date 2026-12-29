# ADR-005: Payment Provider Abstraction

**Status:** Accepted (Phase 5)  
**Domain:** Payment Architecture (Domain E)

## Context
ReVendo plans to support M-Pesa STK Push, M-Pesa Paybill (C2B), and Bank Transfer, with no live provider credentials in Phase 5.

## Problem
How should the payment subsystem integrate multiple rails without coupling order/ledger logic to Safaricom Daraja or a specific bank?

## Options Considered
1. **Rail-Specific Logic in Checkout/Order Services:** Direct Daraja calls inside checkout.
   - *Pros:* Faster initial prototype.
   - *Cons:* Tight coupling, impossible to test without provider, breaks on adding Bank Transfer or card rails.
2. **Provider-Agnostic `PaymentIntent` + `PaymentProviderAdapter` Interface:** Core domain owns `PaymentIntent`, `PaymentAttempt`, `PaymentEvent`, `PaymentAllocation`; each rail implements `initiatePayment`, `queryTransaction`, `validateEvent`, `reconcile`.
   - *Pros:* Clean separation, sandbox/mock testing, easy addition of new rails (cards, Airtel Money).
   - *Cons:* Additional abstraction layer and mapping code.

## Recommended Decision
Adopt **Option 2: Provider-Agnostic `PaymentProviderAdapter`**.

## Consequences & Risks
- Checkout and Ledger modules only ever interact with `PaymentIntent` / `PaymentAllocation`, never Daraja-specific fields.
- Risk of leaky abstractions (e.g., Paybill requires a `BillRefNumber`, STK Push requires phone + `CheckoutRequestID`); mitigated by rail-specific metadata bags on `PaymentAttempt` and `referenceCode` on `PaymentIntent`.

## Future Migration Considerations
Supports future M-Pesa B2C / Bank payout adapters under a parallel `DisbursementProviderAdapter` interface.
