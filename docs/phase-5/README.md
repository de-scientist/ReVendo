# Phase 5 — Transactional Commerce Architecture & Business Rules Foundation

**Owner:** JB Mercantile / ReVendo  
**Baseline:** `main` @ `3491e35e3fddf6e058b35e4683be697153c40ace` (Phase 4 accepted baseline)  
**Status:** Architecture & Business Rules Specification (No live transactional code implemented in Phase 5)  
**Engineering Principle:** **ADD. INTEGRATE. ENHANCE. NEVER DEDUCT.**

---

## 1. Executive Summary

ReVendo is a Kenya-first multi-vendor computer and IT equipment marketplace owned and operated by **JB Mercantile**. Phases 1 through 4 established the modular-monolith foundation (`apps/api`, `apps/web`, `packages/contracts`, `prisma/schema.prisma`), identity and capability-aware authorization, vendor onboarding and shop management, canonical product catalogue, vendor product offers, product media pipelines, public discovery, and operational vendor/admin portals.

Phase 5 establishes the **complete technical architecture, commercial rules, transaction boundaries, lifecycle state machines, database schema design, API contracts, security controls, and Architecture Decision Records (ADRs)** required before implementing transactional commerce in Phase 6+.

### What Phase 5 Establishes

1. **Multi-Vendor Cart & Split-Order Checkout:** A single buyer cart can hold offers from multiple vendors, and one checkout operation atomically creates one parent `CheckoutGroup` (buyer-facing order group & payment anchor) plus one `VendorOrder` per distinct shop/vendor, enabling independent vendor fulfilment and unified buyer tracking.
2. **Immutable Commercial Snapshots:** `OrderItem` and `CommissionSnapshot` freeze product identity, offer terms, warranty/return policy, unit price, currency, and commission rule at purchase time so historical orders never mutate when vendors or admins edit live catalogue/offer/commission data.
3. **Oversell-Proof Inventory Reservation:** PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) combined with explicit `InventoryReservation` records and the invariant `reservedQuantity + soldQuantity <= stockQuantity` prevents concurrent overselling without holding external payment calls open inside DB transactions.
4. **Provider-Agnostic Payment Subsystem:** Clean separation between `PaymentIntent`, `PaymentAttempt`, `PaymentEvent`, `PaymentAllocation`, `Refund`, and `PaymentReversal`, supporting future M-Pesa STK Push, M-Pesa Paybill, and Bank Transfer adapters. Only validated server-side provider evidence transitions payment state.
5. **Configurable Commission & Double-Entry Financial Ledger:** Versioned, effective-dated `CommissionRule` hierarchy (starting at **10%** default) feeding an immutable, balanced double-entry `LedgerTransaction` / `LedgerEntry` system. Vendor balances are derived from ledger accounts, never a mutable balance column.
6. **Configurable Settlement & Hold Governance:** Target **3-day post-buyer-confirmation** settlement hold (configurable), gated by dispute/refund/fraud/admin holds, with separate `VendorSettlement` and `PayoutAttempt` tracking.
7. **Delivery & Secure Shop Collection:** Vendor-scoped fulfilment supporting buyer-selected delivery or shop collection, with server-verified hashed collection codes (`CollectionVerification`) and staff authorization—never trusting buyer-side collection claims.
8. **Refunds, Returns & Disputes:** Technical state machines separated from Kenyan legal/consumer-protection policy decisions, ensuring full auditability and ledger reversal integrity.

---

## 2. Architecture Principles (Binding on Phase 6+)

| Principle | Rule |
|---|---|
| **PostgreSQL as Source of Truth** | All durable transactional state (carts, orders, reservations, payments, ledger, settlements) lives in PostgreSQL. Redis/BullMQ is used strictly for asynchronous job scheduling, retries, and ephemeral coordination—never as sole source of truth. |
| **Integer Minor Units Only** | All monetary values are stored in PostgreSQL `BIGINT` minor units (KES cents: `KSh 1,250.00 = 125000`) and serialized as decimal strings (`MinorUnitsSchema`) across JSON boundaries. Zero floating-point math. |
| **No External Calls Inside DB Transactions** | Never hold PostgreSQL transactions open across M-Pesa Daraja, bank API, Cloudinary, or SMTP calls. Commit state first, then enqueue/execute external calls via outbox/BullMQ and idempotency keys. |
| **Immutable Financial & Order History** | Completed orders, commercial snapshots, commission snapshots, and ledger entries are append-only. Corrections use explicit reversal entries, never `UPDATE` or `DELETE`. |
| **Server-Derived Authority** | Prices, stock availability, commission rates, payment confirmation, and collection verification are always computed and verified server-side. Client totals or browser redirects are never trusted. |
| **Additive Schema Evolution** | Existing Phase 1–4 models (`User`, `SellerProfile`, `Shop`, `Product`, `ProductOffer`, `MediaAsset`, `AuditLog`, `IdempotencyKey`) are preserved and extended additively with `ON DELETE RESTRICT` on financial/order links. |

---

## 3. Document Map

| Document | Scope |
|---|---|
| [business-rules.md](./business-rules.md) | Confirmed commercial rules, proposed rules, and owner/legal approval gates |
| [transactional-domain-model.md](./transactional-domain-model.md) | End-to-end domain entities, boundaries, and entity-relationship overview |
| [cart-and-checkout-architecture.md](./cart-and-checkout-architecture.md) | Domain A (Cart) & Domain B (Multi-Vendor Checkout) |
| [orders-and-inventory.md](./orders-and-inventory.md) | Domain C (Order Snapshots & Price Integrity) & Domain D (Inventory & Reservation) |
| [payment-architecture.md](./payment-architecture.md) | Domain E (Provider-Agnostic Payments, M-Pesa STK/Paybill, Bank Transfer, Webhooks) |
| [commission-and-financial-ledger.md](./commission-and-financial-ledger.md) | Domain F (Commission Engine) & Domain G1 (Double-Entry Financial Ledger) |
| [settlement-and-payouts.md](./settlement-and-payouts.md) | Domain G2 (Settlement Eligibility, 3-Day Hold, Payouts & Reconciliation) |
| [fulfilment-and-collection.md](./fulfilment-and-collection.md) | Domain H (Delivery & Secure Shop Collection Verification) |
| [refunds-and-disputes.md](./refunds-and-disputes.md) | Domain I (Refunds, Returns, Disputes & Kenyan Consumer-Protection Boundaries) |
| [database-design.md](./database-design.md) | Proposed Prisma/PostgreSQL models, indexes, constraints, and migration safety |
| [api-contract-specification.md](./api-contract-specification.md) | Implementation-ready REST & Zod API contracts (Buyer, Vendor, Admin, Provider) |
| [security-and-reliability.md](./security-and-reliability.md) | AuthZ, CSRF, rate limits, idempotency, concurrency, BullMQ, observability |
| [implementation-roadmap.md](./implementation-roadmap.md) | Phased Phase 6+ delivery sequence and gating criteria |
| [open-decisions-and-compliance.md](./open-decisions-and-compliance.md) | Unresolved commercial, legal, tax, and payment-provider dependencies |
| [adr/](./adr/) | 12 Architecture Decision Records (`ADR-001` through `ADR-012`) |

---

## 4. High-Level Transactional Flow

```mermaid
flowchart LR
    Buyer[Buyer Cart] -->|Validate Offers & Stock| Checkout[CheckoutGroup + VendorOrders]
    Checkout -->|Row Lock + Reserve| Inv[InventoryReservation]
    Checkout -->|Create| PayIntent[PaymentIntent]
    PayIntent -->|STK / Paybill / Bank| Provider[Payment Provider]
    Provider -->|Verified Webhook / Poll| PayEvent[PaymentEvent + Confirmation]
    PayEvent -->|Confirm Stock| Sold[Deduct Stock / Release Hold]
    PayEvent -->|Post Balanced Tx| Ledger[Double-Entry Ledger]
    Checkout -->|Fulfilment| Fulfil[Delivery / Shop Collection]
    Fulfil -->|Buyer Confirm + Hold 3d| Settle[VendorSettlement]
    Settle -->|Admin/Policy Gate| Payout[PayoutAttempt]
```
