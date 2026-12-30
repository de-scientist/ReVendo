# Phase 7.1 — Commerce Journey Completion, Integration Regression & Reliability Hardening

## 1. Phase Objectives

Phase 7.1 closes the outstanding commercial journey, integration testing, and operational reliability gaps identified during Phase 7.0 acceptance without altering ReVendo's established architecture, financial boundaries, or transactional guarantees.

**Preserved Safety & Financial Boundaries:**
- `PAYOUTS_LIVE_ENABLED=false`
- `REFUNDS_LIVE_ENABLED=false`
- `PAYMENTS_LIVE_ENABLED=false`
- No production deployment, no live payment/refund/payout activation, and no invented delivery, tax, or settlement policies.

---

## 2. Commerce Journey Audit

| Journey | Existing Implementation | Verification | Phase 7.1 Action |
|---|---|---|---|
| Product discovery | `/`, `/products`, `/shops`, `/shops/[slug]` | Verified via unit + E2E (`phase7-marketplace`, `phase7-1-commerce-journeys`) | Verified; `brands.service.ts` category-scoped brand filter regression confirmed passing |
| Offer selection | `OfferComparisonSection` on `/products/[slug]` | Verified via unit + E2E | Verified exact vendor offer retention (no silent vendor switching) |
| Add to cart & Cart | `AddToCartButton`, `/cart` (`CartView`) | Verified via unit (11 tests) + E2E | Verified persistence across reload, quantity updates, and changed-price acknowledgement |
| Checkout | `/checkout` (`CheckoutPreparationView`) | Verified via unit + E2E | Added explicit disclosure that per-vendor delivery/pickup is configured per `VendorOrder` after payment confirmation |
| Delivery selection | `BuyerFulfillmentPanel` (`POST /orders/:orderId/fulfillment/configure`) | Verified via unit + E2E | Fixed double JSON serialization bug in `fulfillment-api.ts`; added accessible `<label>` elements and `PENDING` address pre-population |
| Collection selection | `BuyerFulfillmentPanel` (`PICKUP` method) | Verified via unit + E2E | Fixed double JSON serialization bug; added approved shop collection location display (`shopName`, `town`, `county`) before saving |
| Order creation | `POST /orders/from-quote/:quoteId`, `/orders/[checkoutGroupId]` | Verified via unit + integration + E2E | Fixed `CheckoutGroupDetailView` Order Summary payment status label to reflect `PAID`/`COMPLETED`/`PARTIALLY_PAID` accurately |
| Payment presentation | `CheckoutGroupPaymentPanel` | Verified via unit + E2E (`SIMULATION`) | Verified backend-authoritative payment status and `SIMULATION` workflow |
| Order tracking | `/orders`, `/orders/[checkoutGroupId]`, `BuyerFulfillmentPanel` | Verified via unit + E2E | Verified multi-vendor `VendorOrder` separation and independent fulfillment timelines |
| Buyer account | `/account` (`AccountView`), `/notifications` (`NotificationsView`) | Verified via unit + E2E | Fixed `AccountView.tsx` sending disallowed `phone` field to `PATCH /account/profile`; made phone field read-only |

---

## 3. Delivery & Collection Findings

In ReVendo's Phase 6.3–6.6 domain model:
- `CheckoutQuote` (`POST /api/v1/checkout/quotes`) and `ConvertQuoteToOrder` (`POST /api/v1/orders/from-quote/:quoteId`) operate with `DELIVERY_POLICY_UNRESOLVED` (`MERCHANDISE_ONLY`).
- Fulfillment arrangement (`DELIVERY` or `PICKUP`) is represented at the **`VendorOrder` level** via `POST /api/v1/orders/:orderId/fulfillment/configure`, and is gated on payment confirmation (`paymentConfirmed && (!fulfillment || fulfillment.status === 'PENDING')`).
- **Critical defect resolved (`apps/web/src/lib/fulfillment-api.ts`)**: `browserApi()` already calls `JSON.stringify(options.body)` internally, but `fulfillment-api.ts` (and `returns-api.ts`, `finance-api.ts`) also wrapped `input` in `JSON.stringify(input)`, causing double-serialized JSON bodies and `400 Bad Request` / JSON parse failures in the browser. All affected client methods were fixed.
- **Collection location transparency**: `BuyerFulfillmentPanel` now receives `shopName`, `shopCounty`, and `shopTown` from `CheckoutGroupDetailView` and displays the approved shop collection location when `Shop Pickup` is selected. The backend (`FulfillmentService.buildMethodSnapshots`) remains authoritative and rejects `PICKUP` with `409 SHOP_PICKUP_LOCATION_UNAVAILABLE` if the shop lacks active `county` and `town`.

---

## 4. Browser Test Coverage

Playwright E2E tests live in `apps/web/e2e/`:
- `phase4.spec.ts` — Smoke & portal access control (6 tests)
- `phase6-cart.spec.ts` — Cart validation, price change, stock reduction, unavailable offer removal (3 tests)
- `phase6-checkout.spec.ts` — Multi-vendor quote preparation, immutability, expiry/refresh (2 tests)
- `phase6-orders.spec.ts` — Multi-vendor order creation, contention, cancellation, expiration, isolation (1 test)
- `phase6-5-payments.spec.ts` — Payment route protection & webhook rejection (2 tests)
- `phase6-9-operations.spec.ts` — Notifications & admin operations health (2 tests)
- `phase7-marketplace.spec.ts` — Phase 7.0 commercial discovery, cart, checkout, isolation (2 tests)
- `phase7-1-commerce-journeys.spec.ts` — **New in Phase 7.1**: Complete Journeys A–H (discovery, brand filter chip removal, multi-vendor offer selection, cart reload + price-change acknowledgement, multi-vendor checkout, `SIMULATION` payment, per-`VendorOrder` `DELIVERY` + `PICKUP` configuration, account profile update, notifications, cross-buyer isolation, and mobile/desktop viewports `390x844`, `375x812`, `768x1024`, `1366x768`, `1440x900`).

`apps/web/playwright.config.ts` now sets `workers: 1` (`fullyParallel: false`) so local E2E runs do not trigger `@nestjs/throttler` 429 rate limits from concurrent `127.0.0.1` workers.

---

## 5. PostgreSQL & Redis/BullMQ Integration Setup

### PostgreSQL
- Local service: `postgresql-x64-18` listening on `127.0.0.1:5432`.
- Full integration suite: `npm run test:integration` (`jest --runInBand --config jest.integration.config.cjs`).
- **Catalogue regression**: `apps/api/src/catalogue/brands.service.ts` category-scoped brand filtering verified via `public-catalogue.integration.spec.ts`.
- **Shared-DB pagination isolation**: Updated `apps/api/test/shops.integration.spec.ts` (`listNairobi` query) to include `search=${encodeURIComponent(shop1.name)}` alongside `county=nairobi&sort=name_asc` so existing Nairobi shops in the shared database do not push the test shop past page 1.

### Redis / BullMQ
- Local Windows environment: WSL2 `Ubuntu-24.04` running `redis-server` on `127.0.0.1:6379`.
- **Important WSL2 behavior**: WSL2 automatically terminates an idle distro shortly after the last `wsl.exe` process exits, and Node 22+ may resolve `localhost` to `::1` while WSL2 forwards `127.0.0.1`.
  - For long-lived local API + Playwright runs, keep WSL2 Redis alive (e.g., `wsl -d Ubuntu-24.04 -u root -- sh -c "service redis-server start && exec sleep infinity"`) and use `REDIS_URL=redis://127.0.0.1:6379`.
- **Test hardening (`apps/api/test/phase6-9r-redis-bullmq.integration.spec.ts`)**:
  - Increased WSL `execSync` timeout from `20_000` ms to `45_000` ms to prevent `ETIMEDOUT` on WSL2 cold start.
  - Added TCP readiness pre-check (`isTcpPortOpen`) and configurable `REDIS_TEST_WSL_DISTRO` / `REDIS_TEST_EXTERNAL=true` for Linux/Docker CI runners.
  - Preserved all Phase 6.9-R scenarios: queue/worker init, job processing/completion, exponential retry, dead-letter queue, manual retry, concurrent workers, duplicate event idempotency, Redis outage/recovery, worker interruption, and graceful shutdown.

---

## 6. Security & Transactional Invariants Verified

- Unauthenticated redirects on `/cart`, `/checkout`, `/orders`, `/account`, `/notifications`, `/vendor/*`, `/admin/*`.
- Cross-buyer isolation on `/orders/[checkoutGroupId]` and `/api/v1/orders/*`.
- Role/capability enforcement (`/admin` -> `/forbidden` for buyers).
- Financial & inventory invariants preserved:
  - Payment initiation is not payment success; browser navigation cannot mark orders paid.
  - `ACTIVE` and `COMMITTED` reservations hold stock without reducing physical stock until authorized fulfillment handover.
  - Ledger entries remain immutable and balanced; `PAYOUTS_LIVE_ENABLED=false` and `REFUNDS_LIVE_ENABLED=false` remain unchanged.

---

## 7. Required Environment Variables & Commands

- `DATABASE_URL` — PostgreSQL connection string (`postgresql://...@localhost:5432/revendo`).
- `REDIS_URL` — Redis connection string (`redis://127.0.0.1:6379` recommended on Windows/WSL2).
- `REDIS_TEST_WSL_DISTRO` (optional, default `Ubuntu-24.04`) / `REDIS_TEST_EXTERNAL` (optional, `true` in Linux/Docker CI).

**Verification Commands:**
```powershell
npm run typecheck
npm run lint
npm run test
npm run build
npm run test:integration
npm run test:e2e --workspace @revendo/web
```

---

## 8. Known Limitations & CI Recommendations

- **Rate limiting during back-to-back local E2E runs**: `@nestjs/throttler` applies per-IP limits on `127.0.0.1`. Running all 20 Playwright tests sequentially against a fresh API process passes, whereas re-running suites back-to-back within 60 seconds can hit `429 Too Many Requests` on `/auth/login` or `/cart`.
- **CI Recommendation**: Run PostgreSQL 16 and Redis 7 as dedicated CI service containers (`REDIS_TEST_EXTERNAL=true`), execute `npm run test:integration` and `npm run test:e2e --workspace @revendo/web` with `--workers=1`.
