# Phase 7.2 — Vendor Operations, Shop Management & Inventory Control

**Phase:** 7.2  
**Status:** Implemented  
**Principle:** ADD. INTEGRATE. ENHANCE. NEVER DEDUCT.

---

## 1. Vendor Operations Architecture

Phase 7.2 unifies ReVendo's existing vendor-facing backend capabilities (Phases 3–7.1) into a coherent seller operations workspace under `/vendor`.

The backend (`apps/api`, NestJS 11 + Prisma + PostgreSQL) remains the sole source of truth for ownership, lifecycle transitions, inventory reservations, fulfillment state machines, returns/disputes, and double-entry financial accounting. The frontend (`apps/web`, Next.js 15) organizes vendor navigation into six logical sections via `PortalShell` (`apps/web/src/components/ui/PortalShell.tsx` and `apps/web/app/vendor/layout.tsx`):

- **Overview:** Dashboard (`/vendor`)
- **Shop:** Shop Profile & Preview (`/vendor/shop`), Business Profile & Onboarding (`/vendor/onboarding`)
- **Catalogue:** Products & Offers (`/vendor/products`), Inventory Control (`/vendor/inventory`), Media Library (`/vendor/media`)
- **Orders:** Orders & Fulfillment (`/vendor/orders`), Returns & Disputes (`/vendor/returns`)
- **Finance:** Finance & Settlements (`/vendor/finance`)
- **Account:** Notifications (`/vendor/notifications`), Account & Security (`/vendor/settings`)

---

## 2. Dashboard Capabilities

Implemented in `apps/web/app/vendor/page.tsx` and `apps/web/src/components/VendorDashboardView.tsx`:

- **Operational Cards:** Clickable cards backed by real API data:
  - Shop status (`/vendors/me/shop`)
  - Product offers (total, active, draft/pending review) (`/vendors/me/offers`)
  - Available inventory (`availableQuantity`, physical, reserved) (`/vendors/me/offers`)
  - Actionable orders (paid awaiting preparation, processing, unpaid) (`/vendors/me/orders`)
  - Fulfillment exceptions (`/vendors/me/orders`)
  - Open returns & disputes (`/vendors/me/returns`, `/vendors/me/disputes`)
  - Eligible vendor payable & active holds (`/vendors/me/finance/summary`)
  - Unread alert count (`/notifications/unread-count`)
- **Operational Action Center:** Prioritizes tasks derived strictly from live backend state (shop initialization/publishing, fulfillment exceptions, paid orders awaiting preparation, open returns, open disputes, draft/rejected offers, out-of-stock offers, and active financial holds).
- **Honest Metric Boundaries:** No fabricated revenue, conversion rates, customer counts, or settlement dates. When an upstream call fails, the metric is clearly marked unavailable.

---

## 3. Shop Management

Implemented in `apps/web/app/vendor/shop/page.tsx`:

- **Approved Business Profile:** Displays centrally verified `VendorApplication` business details (legal/business name, registered location, registration number, approval date, and shop lifecycle timestamps).
- **Lifecycle Presentation:** Respects `DRAFT`, `ACTIVE`, `SUSPENDED`, and `CLOSED` states. Suspended and closed shops are locked in the UI and enforced by the backend; vendors cannot self-approve, unsuspend, or reopen closed shops.
- **Public Shop Preview:** Live preview card reflecting actual saved shop name, `/shops/<slug>` route, location, tagline, description, branding media (logo/banner), and public visibility status.

---

## 4. Product and Offer Management

Implemented in `apps/web/app/vendor/products/page.tsx`, `apps/web/app/vendor/products/new/page.tsx`, and `apps/web/app/vendor/products/[offerId]/page.tsx`:

- Preserves the separation between centrally managed **Canonical Products** (read-only product name, brand, model, category) and vendor-owned **Product Offers** (SKU, condition, minor-unit KES price, stock, warranty, return policy, offer media).
- Enforces integer minor-unit pricing (`priceMinor`) and non-negative integer stock (`stockQuantity >= reservedQuantity`).
- Respects moderation lifecycle (`DRAFT`, `PENDING_REVIEW`, `ACTIVE`, `REJECTED`, `SUSPENDED`, `ARCHIVED`).

---

## 5. Inventory Presentation and Invariants

Implemented across `packages/contracts/src/offers.ts`, `apps/api/src/offers/offers.service.ts`, `apps/web/src/components/VendorInventoryView.tsx`, and `apps/web/app/vendor/inventory/page.tsx`:

- `VendorOfferResponse` exposes `stockQuantity` (physical), `reservedQuantity` (held by `ACTIVE` / `COMMITTED` reservations), and `availableQuantity = Math.max(0, stockQuantity - reservedQuantity)`.
- **Critical Invariants Preserved:**
  1. Creating a reservation does not reduce physical stock.
  2. `ACTIVE` and `COMMITTED` reservations hold inventory until fulfillment consumption or release/expiration.
  3. Only authorized fulfillment handover (carrier dispatch or verified collection) consumes physical inventory.
  4. Returns and refunds never automatically restore physical stock.
  5. Vendors cannot reduce `stockQuantity` below `reservedQuantity` (enforced both in `OffersService` and UI validation).
- No arbitrary low-stock threshold policy is fabricated; out-of-stock (`availableQuantity === 0`) is highlighted directly.

---

## 6. VendorOrder Workflows

Implemented in `apps/web/app/vendor/orders/page.tsx` and `apps/web/src/components/VendorOrdersView.tsx`:

- Scoped strictly to the authenticated vendor's `SellerProfile` via `GET /vendors/me/orders`.
- Supports status filtering (`AWAITING_PAYMENT`, `PAYMENT_PENDING`, `PAID`, `PROCESSING`, `COMPLETED`, `DISPUTED`, `CANCELLED`, `EXPIRED`) and client-side search by order number, product name, or SKU.
- Displays historical immutable item snapshots (`unitPriceMinor`, `lineSubtotalMinor`), commission & estimated vendor proceeds (`commissionTotalMinor`, `vendorProceedsTotalMinor`), and per-item `InventoryReservation` status.

---

## 7. Fulfillment Workflows

Implemented in `apps/web/src/components/VendorFulfillmentPanel.tsx`:

- Embedded on `PAID`, `PROCESSING`, `COMPLETED`, or fulfillment-initialized `VendorOrder` cards.
- Displays `deliveryAddressSnapshot` for `DELIVERY` orders and `pickupLocationSnapshot` for `PICKUP` orders (without exposing collection verification hashes or secrets).
- Exposes only backend-authorized `allowedActions` (`PREPARE`, `READY`, `DISPATCH`, `OUT_FOR_DELIVERY`, `MARK_DELIVERED`, `VERIFY_COLLECTION`, `REPORT_EXCEPTION`), inventory consumption badge (`Inventory Committed` vs `Inventory Consumed`), and event timeline.

---

## 8. Returns and Dispute Workflows

Implemented in `apps/web/src/components/VendorReturnsView.tsx` and `apps/web/app/vendor/returns/page.tsx`:

- Displays return requests with item quantities (requested, authorized, received, inspected), return event history, and inline accessible forms (replacing `window.prompt()`) for `Request Info` and `Reject`, alongside `Approve Return`, `Confirm Physical Receipt`, and `Submit Inspection`.
- Displays disputes with category, order reference, evidence list, and inline `Submit Vendor Evidence` form (`POST /vendors/me/disputes/:disputeId/evidence`).
- Preserves backend boundaries: inspection does not restock inventory and vendors cannot execute refunds.

---

## 9. Vendor Financial Visibility

Implemented in `apps/web/app/vendor/finance/page.tsx` and `apps/web/src/lib/finance-api.ts`:

- Displays ledger-derived `VendorBalanceSummary` (total earned payable, eligible for settlement, pending payable, held balance, commission deducted, refund deductions, settled simulated/paid, active holds), settlement batches, and posted journal entries.
- Supports inspecting individual settlement batches (`GET /vendors/me/finance/settlements/:settlementId`) to view settlement items and payout instructions.
- Clearly distinguishes simulated payouts from live payouts (`PAYMENTS_LIVE_ENABLED=false`, `REFUNDS_LIVE_ENABLED=false`, `PAYOUTS_LIVE_ENABLED=false`).

---

## 10. Notifications

Implemented in `apps/web/app/vendor/notifications/page.tsx` and `apps/web/src/components/NotificationsView.tsx`:

- Surfaces vendor-scoped notifications (`roleFilter="VENDOR"`) with read/unread states, bulk mark-read, timestamps, and destination navigation.

---

## 11. Authorization Boundaries

- All `/vendors/me/*` endpoints enforce `SessionAuthGuard`, `CapabilitiesGuard` (`@RequireCapabilities('VENDOR')`), `CsrfGuard` on mutations, and `SellerProfile` ownership scoping.
- Unauthenticated visits to `/vendor/*` redirect to `/login`.
- Non-vendor buyers are restricted to `/vendor/onboarding` and `/vendor/settings` and redirected away from vendor-only routes.

---

## 12. E2E Coverage

`apps/web/e2e/phase7-2-vendor-operations.spec.ts` covers Journeys A–J:
- Dashboard, Shop Management & Preview, Offer & Inventory Control, Orders & Fulfillment, Returns & Disputes, Finance, Security & Cross-Vendor Isolation, and Responsive Viewports (`390x844`, `375x812`, `768x1024`, `1366x768`, `1440x900`).

---

## 13. Known Limitations

- No backend global low-stock threshold policy is configured; inventory alerts highlight out-of-stock (`availableQuantity === 0`) and reserved stock directly.
- Local Redis is not running in this Windows environment unless started separately, which affects live BullMQ queue execution during local runtime.

---

## 14. Owner Decisions

- Live payments (`PAYMENTS_LIVE_ENABLED=false`), live refunds (`REFUNDS_LIVE_ENABLED=false`), and live payouts (`PAYOUTS_LIVE_ENABLED=false`) remain disabled pending commercial and compliance activation.
- Low-stock warning thresholds, delivery fee schedules, and tax/VAT rules remain deferred until owner policy sign-off.

---

## 15. Future Dependencies

- Phase 8+ activation of live payment/payout providers, configurable low-stock alert thresholds, and automated carrier webhook integrations.
