# Phase 5 — Transactional Domain Model

This document defines the bounded contexts, domain entities, and relationships for ReVendo's transactional commerce system, building directly on the Phase 1–4 schema (`User`, `SellerProfile`, `Shop`, `Category`, `Product`, `ProductOffer`, `MediaAsset`, `AuditLog`, `IdempotencyKey`).

---

## 1. Bounded Contexts

1. **Catalogue & Offer Context (Existing — Phase 3/4):** `Category`, `Brand`, `Product` (canonical), `SellerProfile`, `Shop`, `ProductOffer`. Read-only source of live offer data during cart/checkout validation.
2. **Shopping Cart Context (Domain A):** `Cart`, `CartItem`. Ephemeral buyer intent referencing `ProductOffer`.
3. **Checkout & Order Context (Domains B & C):** `CheckoutGroup` (parent buyer-facing order group), `VendorOrder` (vendor/shop-scoped fulfilment & financial unit), `OrderItem` (immutable commercial snapshot), `OrderAddressSnapshot`.
4. **Inventory Reservation Context (Domain D):** `InventoryReservation`, `InventoryAdjustmentLog`. Prevents overselling via atomic PostgreSQL locking.
5. **Payment Context (Domain E):** `PaymentIntent`, `PaymentAttempt`, `PaymentEvent`, `PaymentAllocation`. Provider-agnostic payment lifecycle.
6. **Commission & Ledger Context (Domains F & G1):** `CommissionRule`, `CommissionSnapshot`, `FinancialAccount`, `LedgerTransaction`, `LedgerEntry`. Double-entry accounting source of truth.
7. **Settlement & Payout Context (Domain G2):** `VendorSettlement`, `SettlementItem`, `PayoutAttempt`. Hold-gated vendor disbursements.
8. **Fulfilment Context (Domain H):** `Fulfilment`, `Delivery`, `CollectionVerification`. Physical delivery and shop collection proof.
9. **Post-Purchase Context (Domain I):** `ReturnRequest`, `Refund`, `Dispute`. Reversals, holds, and resolution workflows.

---

## 2. Core Entity Distinction (Strict Boundaries)

| Entity | Role | Purchasable? | Mutable After Order? |
|---|---|---|---|
| `Product` (Canonical) | Shared technical specification (e.g., "Lenovo ThinkPad T14 Gen 3") | **No** | Yes (catalogue edits) |
| `ProductOffer` | A specific `Shop`'s commercial listing of a `Product` (price, stock, condition, warranty) | **Yes** | Yes (live price/stock/status) |
| `CartItem` | Buyer's intent to buy `quantity` of a `ProductOffer` | N/A | Yes (until checkout) |
| `CheckoutGroup` | Parent buyer transaction grouping 1..N `VendorOrder`s from a single checkout | N/A | Status only; totals immutable |
| `VendorOrder` | Single-vendor/single-shop order unit with independent fulfilment & settlement | N/A | Status only; amounts immutable |
| `OrderItem` | Immutable purchase-time snapshot of `ProductOffer` + `Product` + `CommissionSnapshot` | N/A | **Never** |

---

## 3. Domain Relationship Diagram

```mermaid
erDiagram
    User ||--o| Cart : owns
    Cart ||--o{ CartItem : contains
    ProductOffer ||--o{ CartItem : referenced_by

    User ||--o{ CheckoutGroup : places
    CheckoutGroup ||--|{ VendorOrder : splits_into
    SellerProfile ||--o{ VendorOrder : fulfils
    Shop ||--o{ VendorOrder : fulfils
    VendorOrder ||--|{ OrderItem : contains
    ProductOffer ||--o{ OrderItem : snapshotted_in
    CommissionRule ||--o{ CommissionSnapshot : applied_as
    OrderItem ||--|| CommissionSnapshot : captures

    ProductOffer ||--o{ InventoryReservation : reserves
    VendorOrder ||--o{ InventoryReservation : holds

    CheckoutGroup ||--o{ PaymentIntent : funded_by
    PaymentIntent ||--o{ PaymentAttempt : attempts
    PaymentIntent ||--o{ PaymentEvent : receives
    PaymentIntent ||--o{ PaymentAllocation : allocates_to
    VendorOrder ||--o{ PaymentAllocation : receives

    VendorOrder ||--o| Fulfilment : fulfilled_via
    Fulfilment ||--o| Delivery : ships_via
    Fulfilment ||--o| CollectionVerification : collected_via

    LedgerTransaction ||--|{ LedgerEntry : balances
    FinancialAccount ||--o{ LedgerEntry : records

    SellerProfile ||--o{ VendorSettlement : settles
    VendorSettlement ||--|{ SettlementItem : includes
    VendorOrder ||--o{ SettlementItem : settles_into
    VendorSettlement ||--o{ PayoutAttempt : disbursed_via

    VendorOrder ||--o{ ReturnRequest : receives
    VendorOrder ||--o{ Dispute : subject_of
    VendorOrder ||--o{ Refund : refunds
```

---

## 4. Cross-Context Integration Rules

- **No Direct Cross-Module Table Writes:** Each NestJS module (`cart`, `checkout`, `orders`, `inventory`, `payments`, `commission`, `ledger`, `settlements`, `fulfilment`, `disputes`) owns its tables and exposes service methods that accept a Prisma transaction client (`tx`) when participating in an atomic multi-module workflow.
- **Eventual Consistency via Outbox / BullMQ:** Side effects that cross external boundaries (sending emails, initiating STK Push, polling Daraja, posting settlement reminders) are triggered *after* PostgreSQL commit via BullMQ jobs or a transactional outbox table.
- **Immutable References:** Foreign keys from `OrderItem`, `LedgerEntry`, `PaymentIntent`, and `VendorSettlement` to `User`, `SellerProfile`, `Shop`, `Product`, and `ProductOffer` always use `ON DELETE RESTRICT` so historical commercial and financial records can never be orphaned or cascade-deleted.
