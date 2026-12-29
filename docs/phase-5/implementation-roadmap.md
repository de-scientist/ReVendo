# Phase 5 — Implementation Roadmap (Phase 6+)

Phase 5 establishes the architecture and rules. Subsequent implementation phases should proceed in the following strictly gated sequence:

---

## Phase 6.1 — Cart & Inventory Foundation
- **Scope:** Additive migration for `Cart`, `CartItem`, `ProductOffer.reservedQuantity` (+ `CHECK` constraints), `Shop.supportsCollection`.
- **Deliverables:** `CartModule`, guest-to-user merge on login, `@revendo/contracts` cart schemas, unit + PostgreSQL concurrency tests.
- **Gate:** Zero changes to live payment flags (`PAYMENTS_ENABLED=false`).

## Phase 6.2 — Checkout, Orders & Commission Rules
- **Scope:** `CheckoutGroup`, `VendorOrder`, `OrderItem`, `OrderAddressSnapshot`, `InventoryReservation`, `CommissionRule`, `CommissionSnapshot`, `BullMQ` reservation-expiry worker.
- **Deliverables:** `CheckoutModule`, `OrdersModule`, `InventoryModule`, `CommissionModule` (seeded with 10% `GLOBAL_DEFAULT` rule), integration tests proving oversell prevention under concurrent checkouts.
- **Gate:** All owner decisions `OD-01`, `OD-05`, `OD-06` confirmed.

## Phase 6.3 — Double-Entry Ledger & Payment Abstraction (Sandbox)
- **Scope:** `PaymentIntent`, `PaymentAttempt`, `PaymentEvent`, `PaymentAllocation`, `FinancialAccount`, `LedgerTransaction`, `LedgerEntry`.
- **Deliverables:** `PaymentsModule` with `PaymentProviderAdapter` + Daraja **Sandbox** adapter + manual Bank Transfer admin verification, `LedgerModule` with balanced-entry enforcement, reconciliation worker.
- **Gate:** Legal/tax sign-off (`LEG-01`, `LEG-02`, `LEG-03`) and Daraja sandbox credentials.

## Phase 6.4 — Fulfilment, Collection Verification, Refunds & Disputes
- **Scope:** `Fulfilment`, `Delivery`, `CollectionVerification`, `ReturnRequest`, `Refund`, `Dispute`, `SettlementHold`.
- **Deliverables:** `FulfilmentModule`, `DisputesModule`, buyer/vendor/admin portal screens in `apps/web`, Playwright E2E acceptance tests.
- **Gate:** Legal review of Kenya CPA return/dispute overrides (`LEG-04`) and `OD-04`.

## Phase 6.5 — Settlements, Payouts & Production Readiness
- **Scope:** `VendorPayoutAccount`, `VendorSettlement`, `SettlementItem`, `PayoutAttempt`, 3-day hold release worker.
- **Deliverables:** `SettlementsModule`, Daraja B2C sandbox integration, full financial audit & penetration test, production runbooks.
- **Gate:** `PAYMENTS_LIVE_ENABLED` / `PAYOUTS_ENABLED` remain `false` until JB Mercantile obtains all regulatory, tax, and provider approvals.
