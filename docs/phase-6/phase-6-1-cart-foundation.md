# Phase 6.1 — Cart Foundation: Persistence, Ownership & Cart Item Management

**Status:** Implemented  
**Baseline:** Phase 5 Architecture (`main` @ `8b44ae8edbeba4c3d25c7b84e6a392f97ebd1cbc`)  
**Scope:** Persistent authenticated buyer carts, multi-vendor offer support, PostgreSQL constraints, shared contracts, API endpoints, Next.js cart UI, and automated tests.

---

## 1. Architecture Overview

ReVendo's cart is a **buyer preparation layer** implemented in `apps/api/src/cart/`:
- `CartModule` (`cart.module.ts`)
- `CartController` (`cart.controller.ts`)
- `CartService` (`cart.service.ts`)
- `CartRepository` (`cart.repository.ts`)
- `cart.mapper.ts`
- `dto/cart.dto.ts`

Each `CartItem` references a specific `ProductOffer` (owned by a `Shop` and `SellerProfile`), never merely a canonical `Product`. A single cart can hold offers from multiple vendors/shops simultaneously.

**Strict separation of concerns:**
- Adding an item to a cart does **not** reserve stock (`ProductOffer.stockQuantity` is never modified).
- Adding an item does **not** lock prices or create an order.
- Cart totals are informational merchandise subtotals only.

---

## 2. Database Schema & Migration

Migration: `prisma/migrations/20261229124000_phase6_1_cart_foundation/migration.sql` (forward-only, strictly additive).

> **Shadow-database note:** Local PostgreSQL user lacks `CREATEDB` permission for Prisma's shadow database (`P3014`). The migration SQL was generated via `prisma migrate diff --from-schema-datasource` against the live local database, reviewed for safety, augmented with PostgreSQL partial unique and check constraints, and applied via `prisma migrate deploy`.

### 2.1 `Cart`
- `id`: `VARCHAR(30)` CUID primary key
- `userId`: `VARCHAR(30)` FK -> `User(id)` (`ON DELETE RESTRICT`)
- `currency`: `VARCHAR(3)` default `'KES'`
- `status`: `CartStatus` (`ACTIVE | ABANDONED | EXPIRED | CONVERTED`) default `ACTIVE`
- `expiresAt`: `TIMESTAMP(3)`
- `createdAt`, `updatedAt`: `TIMESTAMP(3)`
- **Single Active Cart Constraint:** Partial unique index `Cart_userId_active_key` on `"Cart"("userId") WHERE "status" = 'ACTIVE'`. Concurrent cart creation requests cannot create duplicate active carts; `CartService` handles `P2002` by re-fetching the active cart.

### 2.2 `CartItem`
- `id`: `VARCHAR(30)` CUID primary key
- `cartId`: `VARCHAR(30)` FK -> `Cart(id)` (`ON DELETE CASCADE`)
- `productOfferId`: `VARCHAR(30)` FK -> `ProductOffer(id)` (`ON DELETE RESTRICT`)
- `quantity`: `INTEGER` with PostgreSQL `CHECK ("quantity" > 0)`
- `createdAt`, `updatedAt`: `TIMESTAMP(3)`
- **Unique Offer Per Cart:** `@@unique([cartId, productOfferId])`
- No mutable product names, vendor names, or prices are stored as authoritative financial snapshots in `CartItem`.

---

## 3. Cart Lifecycle & Expiration Strategy

- **Statuses:** `ACTIVE`, `ABANDONED`, `EXPIRED`, `CONVERTED`. Only `ACTIVE` non-expired carts can be modified.
- **Expiration Strategy (Authenticated Carts):**
  - Controlled by `CART_TTL_DAYS` environment configuration (default: `90` days, bounded `1..365`).
  - **Extended by activity:** Every valid cart mutation (`addItem`, `updateItemQuantity`, `removeItem`, `clearCart`) refreshes `expiresAt = now + CART_TTL_DAYS`.
  - **Rationale vs. Phase 5 14-day guest TTL:** Phase 5 proposed a 14-day TTL for anonymous guest carts. Phase 6.1 implements authenticated buyer carts only; a 90-day sliding TTL avoids prematurely expiring saved hardware configurations for authenticated B2B/B2C buyers while still bounding stale cart lifecycles.
  - **Expired Cart Handling:** Writes (`PATCH`, `DELETE`) against an expired cart fail with `409 Conflict`. `GET /api/v1/cart` transitions an expired `ACTIVE` cart to `EXPIRED` (preserving history) and provisions a fresh `ACTIVE` cart.

---

## 4. Ownership & Security Rules

- All `/api/v1/cart*` routes require `SessionAuthGuard`, `CapabilitiesGuard`, and `@RequireCapabilities('BUYER')`.
- All state-changing routes (`POST`, `PATCH`, `DELETE`) enforce `CsrfGuard` (Origin/Referer + `X-CSRF-Token` double-submit verification).
- Ownership is derived exclusively from `@CurrentAuth().user.id`. Client-supplied `userId` is rejected by strict Zod schemas and never used.
- `OwnershipService` and ownership-scoped queries (`cart: { userId, status: 'ACTIVE' }`) return `404 Not Found` for missing or non-owned items to prevent ID enumeration.
- Cart mutations lock the `Cart` row (`SELECT id FROM "Cart" WHERE id = $1 FOR UPDATE`) inside `prisma.$transaction` to serialize concurrent updates to the same buyer's cart.

---

## 5. Offer Eligibility & Quantity Rules

- **Eligibility (`ACTIVE_PUBLIC_OFFER_WHERE`):**
  - `ProductOffer.status = ACTIVE` and `stockQuantity > 0`
  - `Product.status = ACTIVE`
  - `Brand.status = ACTIVE`
  - `Category.status = ACTIVE`
  - `Shop.status = ACTIVE`
  - `SellerProfile.status = APPROVED`
  - `User.status = ACTIVE`
- **Stale Items:** If an offer becomes suspended, archived, or out-of-stock after being added, `GET /api/v1/cart` retains the item with `availabilityStatus` (`OFFER_UNAVAILABLE`, `OUT_OF_STOCK`, or `INSUFFICIENT_STOCK`), `isAvailable: false`, `unavailableReason`, and `requiresAttention: true`. Unavailable items are excluded from `merchandiseSubtotalMinor`, cannot have their quantity increased, and can always be removed or cleared.
- **Quantity Rules:**
  - Must be a positive integer (`1 <= quantity <= 50`, `MAX_CART_ITEM_QUANTITY = 50`).
  - Adding the same offer again increments the existing item's quantity (`existing.quantity + requested.quantity`), validated against both `MAX_CART_ITEM_QUANTITY` and live `ProductOffer.stockQuantity`.
  - Validating against `ProductOffer.stockQuantity` is a convenience check only and does not reserve stock or prevent overselling at future checkout.

---

## 6. API Endpoints (`/api/v1/cart`)

| Method | Path | Auth & Guards | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/cart` | `SessionAuthGuard`, `CapabilitiesGuard('BUYER')` | Retrieve or atomically create active cart |
| `POST` | `/api/v1/cart/items` | `+ CsrfGuard` | Add eligible offer (`{ productOfferId, quantity }`) |
| `PATCH` | `/api/v1/cart/items/:itemId` | `+ CsrfGuard` | Update item quantity (`{ quantity }`) |
| `DELETE` | `/api/v1/cart/items/:itemId` | `+ CsrfGuard` | Remove single item |
| `DELETE` | `/api/v1/cart/items` | `+ CsrfGuard` | Clear all items in active cart |

---

## 7. Shared Contracts (`@revendo/contracts`)

Defined in `packages/contracts/src/cart.ts` and re-exported from `packages/contracts/src/index.ts`:
- `MAX_CART_ITEM_QUANTITY`, `CART_PRICING_DISCLAIMER`
- `CartStatusSchema`, `CartItemAvailabilityStatusSchema`
- `AddCartItemRequestSchema`, `UpdateCartItemRequestSchema` (`.strict()`)
- `CartItemResponseSchema`, `CartResponseSchema`
- Monetary values (`unitPriceMinor`, `lineSubtotalMinor`, `merchandiseSubtotalMinor`) are serialized as `MinorUnitsSchema` decimal integer strings in `KES` minor units (cents).

---

## 8. Currency & Future Multi-Currency / Checkout Integration

- **Currency:** Enforced as `KES` in Phase 6.1. `Cart.currency` is stored explicitly so future multi-currency support can enforce single-currency-per-cart or currency-scoped active carts without schema redesign.
- **Future Checkout (Phase 6.2):** Checkout will revalidate all cart items, lock inventory via `InventoryReservation`, capture immutable `OrderItem` commercial snapshots, calculate delivery fees, and transition `Cart.status` to `CONVERTED`.

---

## 9. Frontend Integration (`apps/web`)

- `/cart` (`apps/web/app/cart/page.tsx` + `apps/web/src/components/CartView.tsx`): Authenticated buyer cart page with loading, empty, unavailable-item, error/retry, quantity controls, item removal, clear-cart confirmation (`ConfirmDialog`), and responsive mobile layout.
- `CartNavLink` (`apps/web/src/components/CartNavLink.tsx`) in `SiteHeader`: Displays live authenticated cart item count via `revendo:cart-updated` events.
- `AddToCartButton` (`apps/web/src/components/AddToCartButton.tsx`) on `/products/[slug]`: Allows authenticated buyers to add vendor offers to their cart, or redirects guests to `/login?next=...`.

---

## 10. Known Limitations & Out-of-Scope Items

- **No guest carts or guest-to-user merging** (deferred).
- **No inventory reservations, checkout, orders, payments, or delivery calculation** (deferred to Phase 6.2+).
- **E2E buyer journey** requires a running API server and seeded/fixture buyer credentials (`E2E_BUYER_EMAIL`, `E2E_BUYER_PASSWORD`) to execute the authenticated browser flow.
