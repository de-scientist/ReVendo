# Phase 6.6 — Fulfillment, Delivery & Order Handover Architecture

**Status:** Implemented  
**Phase:** 6.6  
**Baseline:** Phase 6.5-R (`6e500cbe4b048b9505eba6aec66106024c86fb35`)

---

## 1. Fulfillment Domain Architecture

Phase 6.6 introduces a dedicated `FulfillmentModule` (`apps/api/src/fulfillment/`) that separates physical order fulfillment from payment processing (`PaymentIntent`, `PaymentAllocation`) and inventory reservation commitment (`InventoryReservation`).

**Core Principle:** A paid order is not automatically prepared, dispatched, delivered, collected, or fulfilled.

- **Payment** confirms money received and transitions `InventoryReservation` from `ACTIVE` to `COMMITTED` without deducting physical `stockQuantity`.
- **Preparation** records vendor operational readiness.
- **Verified Handover** transfers custody (to carrier for `DELIVERY`, or to buyer for `PICKUP`) and atomically consumes `COMMITTED` inventory.
- **Buyer Confirmation** transitions fulfillment and `VendorOrder` to `COMPLETED`.

## 2. VendorOrder-to-Fulfillment Relationship

ReVendo is a multi-vendor marketplace. A `CheckoutGroup` may contain multiple `VendorOrder`s across different `Shop`s.

- Each `VendorOrder` has at most one `Fulfillment` aggregate (`1:1`, enforced by `Fulfillment.vendorOrderId @unique`) for full-order fulfillment.
- Each vendor progresses its own `Fulfillment` independently.
- `CheckoutGroup.status` transitions to `COMPLETED` only when **all** child `VendorOrder`s in the group reach `COMPLETED`.

## 3. Delivery Lifecycle

```text
PAID
  └─> PENDING
        └─> PREPARING
              └─> READY_FOR_HANDOVER
                    └─> IN_TRANSIT  <-- [INVENTORY CONSUMED HERE]
                          ├─> OUT_FOR_DELIVERY (optional)
                          └─> DELIVERED
                                └─> COMPLETED (Buyer confirmation)
```

- Requires an explicit `deliveryAddressSnapshot` (`recipientName`, `recipientPhone`, `county`, `town`, `addressLine`, optional `deliveryNotes`).
- Addresses are never fabricated from mutable profile data.

## 4. Pickup Lifecycle

```text
PAID
  └─> PENDING
        └─> PREPARING
              └─> READY_FOR_PICKUP
                    └─> COLLECTED  <-- [INVENTORY CONSUMED HERE]
                          └─> COMPLETED (Buyer confirmation)
```

- Requires an active `Shop` with verified `county` and `town` fields (`SHOP_PICKUP_LOCATION_UNAVAILABLE` if missing).
- Snapshots `shopName`, `county`, `town`, `publicPhone`, and optional `pickupInstructions` into `pickupLocationSnapshot`.

## 5. State-Transition Matrix

| Method | From | To | Actor | Side Effects |
|---|---|---|---|---|
| Both | *(none)* / `PENDING` | `PREPARING` | Vendor | `VendorOrder.status` -> `PROCESSING` |
| `DELIVERY` | `PREPARING` | `READY_FOR_HANDOVER` | Vendor | Sets `readyAt` |
| `DELIVERY` | `READY_FOR_HANDOVER` | `IN_TRANSIT` | Vendor | **Consumes `COMMITTED` inventory**, records carrier & handover evidence |
| `DELIVERY` | `IN_TRANSIT` | `OUT_FOR_DELIVERY` | Vendor | Optional final-mile tracking event |
| `DELIVERY` | `IN_TRANSIT` / `OUT_FOR_DELIVERY` | `DELIVERED` | Vendor | Records delivery evidence (`deliveredAt`) |
| `DELIVERY` | `DELIVERED` | `COMPLETED` | Buyer | Sets `buyerConfirmedAt`, `completedAt`, `VendorOrder` -> `COMPLETED` |
| `PICKUP` | `PREPARING` | `READY_FOR_PICKUP` | Vendor | Sets `readyAt` |
| `PICKUP` | `READY_FOR_PICKUP` | `COLLECTED` | Vendor | Verifies single-use code hash, **consumes `COMMITTED` inventory** |
| `PICKUP` | `COLLECTED` | `COMPLETED` | Buyer | Sets `buyerConfirmedAt`, `completedAt`, `VendorOrder` -> `COMPLETED` |
| Both | Any non-terminal | `EXCEPTION` | Buyer / Vendor / Admin | Records `FulfillmentException`, preserves `previousStatusBeforeException`, does **not** release stock |
| Both | `EXCEPTION` | `previousStatusBeforeException` (or safe `restoreStatus`) | Admin | Resolves/dismisses exception with mandatory `resolutionNote` and `AuditLog` |

## 6. Fulfillment Actor Permissions

- **Buyer (`BUYER` capability + `CheckoutGroup.buyerUserId` ownership):**
  - View own `VendorOrder` fulfillment progress (`GET /api/v1/orders/:orderId/fulfillment`).
  - Configure fulfillment method & delivery address while `PENDING` (`POST /api/v1/orders/:orderId/fulfillment/configure`).
  - Generate/rotate single-use pickup collection verification code while `READY_FOR_PICKUP` (`POST /api/v1/orders/:orderId/fulfillment/collection-code`).
  - Confirm receipt/collection after verified handover (`POST /api/v1/orders/:orderId/fulfillment/confirm-receipt`).
  - Report fulfillment exceptions (`POST /api/v1/orders/:orderId/fulfillment/report-exception`).
- **Vendor (`VENDOR` capability + `SellerProfile.status = APPROVED` + `VendorOrder.sellerProfileId` ownership):**
  - View own shop's order fulfillment (`GET /api/v1/vendors/me/orders/:orderId/fulfillment`).
  - Prepare, mark ready, dispatch delivery, mark out-for-delivery, mark delivered, verify collection, and report exceptions.
  - Cannot fulfill unpaid orders, access other shops' orders, confirm buyer receipt, or manually adjust inventory.
- **Administrator (`ADMIN` capability):**
  - List and inspect fulfillments across the marketplace (`GET /api/v1/admin/fulfillments`, `GET /api/v1/admin/fulfillments/:fulfillmentId`).
  - Resolve or dismiss fulfillment exceptions with mandatory reason and audit trail (`POST /api/v1/admin/fulfillments/exceptions/:exceptionId/resolve`).

## 7. Collection Verification Design

- Generated on buyer request via `POST /api/v1/orders/:orderId/fulfillment/collection-code` using `crypto.randomBytes(5).toString('hex').toUpperCase()` (10-character CSPRNG code).
- Only the SHA-256 hex digest (`tokenHash`) is persisted in `CollectionVerification`.
- Raw codes are never stored in the database, never logged, and never returned in order lists or vendor responses.
- Enforces `expiresAt` (72 hours), `usedAt === null` (single-use), `revokedAt === null`, `maxAttempts = 5`, constant-time hash comparison, and endpoint rate limiting (`10 req/min`).
- Failed attempts increment `attemptCount` durably and log `COLLECTION_VERIFICATION_FAILED` in `FulfillmentEvent` and `AuditLog`.

## 8. Handover Evidence Model

- `Fulfillment` stores `carrierName`, `carrierContact`, `trackingReference`, `handoverEvidenceRef`, and lifecycle timestamps (`preparedAt`, `readyAt`, `dispatchedAt`, `handedOverAt`, `deliveredAt`, `collectedAt`, `buyerConfirmedAt`, `completedAt`).
- `FulfillmentEvent` provides an append-only operational ledger recording `actorId`, `actorType`, `eventType`, `fromStatus`, `toStatus`, `verificationMethod`, `evidenceReference`, `trackingReference`, and `metadata`.

## 9. Buyer Receipt Confirmation

- Buyers can confirm receipt (`DELIVERY`) or collection (`PICKUP`) only when `status` is `DELIVERED` or `COLLECTED` and `inventoryConsumedAt` is recorded.
- Repeated confirmation calls are idempotent.

## 10. Inventory Consumption Boundary

Physical stock (`ProductOffer.stockQuantity` and `ProductOffer.reservedQuantity`) is consumed **exclusively** via `InventoryService.consumeCommittedReservationsForFulfillment(tx, reservationIds, now)` inside a PostgreSQL transaction with `FOR UPDATE` locks on both `Fulfillment` and `InventoryReservation` / `ProductOffer`:

- **DELIVERY:** Consumed at `READY_FOR_HANDOVER -> IN_TRANSIT` (`POST /api/v1/vendors/me/orders/:orderId/fulfillment/dispatch`).
- **PICKUP:** Consumed at `READY_FOR_PICKUP -> COLLECTED` (`POST /api/v1/vendors/me/orders/:orderId/fulfillment/verify-collection`).

Physical stock is **never** consumed on payment confirmation, preparation, or marking ready, and duplicate/concurrent handover requests are prevented from double-consuming stock by `inventoryConsumedAt` and `InventoryReservation.status === 'COMMITTED'` checks under row locks.

## 11. Exception Handling

- Supported categories: `CARRIER_NO_SHOW`, `DISPATCH_DELAYED`, `BUYER_UNAVAILABLE`, `COLLECTION_VERIFICATION_FAILED`, `INCOMPLETE_ADDRESS`, `GOODS_MISSING`, `GOODS_DAMAGED_OR_INCORRECT`, `BUYER_DISPUTES_RECEIPT`, `HANDOVER_EVIDENCE_INCOMPLETE`, `INVENTORY_STATE_MISMATCH`, `OTHER`.
- Reporting an exception records a `FulfillmentException` (`OPEN`), transitions `Fulfillment.status` to `EXCEPTION`, preserves `previousStatusBeforeException`, and keeps `COMMITTED` inventory intact.
- Automated refunds, returns, and settlement reversals remain out of scope.

## 12. Multi-Vendor Fulfillment Behavior

- Each `VendorOrder` in a `CheckoutGroup` has its own `Fulfillment` record, method (`DELIVERY` or `PICKUP`), timeline, and exceptions.
- Buyer UI (`/orders/[checkoutGroupId]`) displays each `VendorOrder` and its `BuyerFulfillmentPanel` independently.

## 13. Notification Limitations

- No external email, SMS, or WhatsApp notification provider is active for fulfillment events in Phase 6.6 (`EmailService` suppresses external sends when SMTP is unconfigured, and BullMQ is not installed).
- Domain events are durably persisted in `FulfillmentEvent` and `AuditLog`; frontend portals reflect live state on load and after mutations.

## 14. Outstanding Owner Decisions & Legal Boundaries

### Existing Unresolved Decisions
- **OD-01:** Delivery commission treatment unresolved.
- **OD-02:** Payment fee absorption unresolved.
- **OD-05:** Reservation TTL remains subject to owner approval.
- **OD-06:** Delivery fee model unresolved (Phase 6.6 does not invent delivery fees).
- **LEG-01:** Kenyan payment licensing and regulatory review.
- **LEG-02:** KRA VAT/eTIMS requirements.
- **LEG-03:** Withholding and digital services tax review.

### New Fulfillment Owner Decisions Identified
- **OD-07:** Approved third-party delivery partners and carrier authorization policy.
- **OD-08:** Mandatory proof-of-delivery (POD) evidence standards (photo, OTP, or signed waybill).
- **OD-09:** Collection verification policy (TTL, max attempts, ID check requirements).
- **OD-10:** Buyer receipt confirmation SLA and auto-completion policy (if any).
- **OD-11:** Fulfillment exception escalation and SLA policy.
- **OD-12:** Vendor preparation SLA expectations.
- **OD-13:** Commercial treatment of failed, returned, or disputed handovers.

## 15. Migration and Deployment Notes

- Forward-only migration: `prisma/migrations/20261230000000_phase6_6_fulfillment_domain/migration.sql`.
- Existing paid `VendorOrder`s without `Fulfillment` records remain in `PAID` status with `COMMITTED` reservations and can initialize fulfillment when the buyer configures a method or the vendor begins preparation.
- Existing unpaid orders (`AWAITING_PAYMENT`, `PAYMENT_PENDING`, `CANCELLED`, `EXPIRED`) are blocked at the service/database boundary from entering fulfillment.

## 16. Known Limitations

- Partial `VendorOrder` fulfillment (split shipments / partial quantities) is out of scope; fulfillment is 1:1 per `VendorOrder`.
- Live courier APIs, automated delivery pricing, automated refunds, and vendor payouts are out of scope.
- BullMQ background jobs for fulfillment SLA reminders are deferred until Redis/BullMQ worker infrastructure and notification providers are approved.
