# Phase 7.0 — Marketplace Commercial Experience & Buyer Conversion

## 1. Overview

Phase 7.0 establishes a cohesive, conversion-oriented, Kenya-first commercial buyer experience across the ReVendo multi-vendor IT equipment marketplace (`apps/web`) while preserving all backend authority, financial boundaries, and security controls (`apps/api`, `packages/contracts`).

**Safety & Financial Boundaries Preserved:**
- `PAYOUTS_LIVE_ENABLED=false`
- `REFUNDS_LIVE_ENABLED=false`
- No production deployment, no real payment/payout activation, and no invented commercial policies.

---

## 2. Public Marketplace Architecture & Design System

### 2.1 Semantic Design Tokens (`apps/web/app/globals.css`)
- Semantic tokens for primary (`#1e3a8a`), primary hover (`#14275c`), secondary (`#0f766e`), accent (`#f59e0b`), surface, subtle surface, borders, text hierarchy, status tones (`success`, `warning`, `danger`, `info`), radii, and shadows.
- Tabular numeral formatting (`PriceDisplay`) for all Kenyan Shilling (`KES`) prices.
- Accessible skip-to-content link (`#main-content`) in `apps/web/app/layout.tsx`.

### 2.2 Shared Commerce Components
- `SiteHeader` (`apps/web/src/components/SiteHeader.tsx`): Responsive sticky header with ReVendo / JB Mercantile branding, product search bar, desktop navigation, capability-aware portal links (`Vendor Portal`, `Admin Portal`), `Account` link (`/account`), `CartNavLink` with live item count, `NotificationBellLink`, and mobile menu drawer toggle (`<= 900px`).
- `SiteFooter` (`apps/web/src/components/SiteFooter.tsx`): Multi-column marketplace footer with KES currency and independent vendor terms notice.
- `Breadcrumbs` (`apps/web/src/components/ui/Breadcrumbs.tsx`): Accessible `<nav aria-label="Breadcrumb">` trail across catalogue, product detail, shops, cart, checkout, orders, account, and notifications.
- `ProductCardSkeletonGrid` (`apps/web/src/components/ui/ProductCardSkeleton.tsx`) & `apps/web/app/products/loading.tsx`: Loading skeleton state for catalogue navigation.

---

## 3. Buyer Journey

### 3.1 Landing Page (`apps/web/app/page.tsx`)
- Commercial hero banner with ReVendo value proposition and primary CTAs (`/products`, `/shops`).
- Category discovery powered by `GET /api/v1/categories`.
- Featured products powered by `GET /api/v1/products`.
- Approved vendor shops spotlight powered by `GET /api/v1/shops`.
- Honest marketplace capability summary without fabricated ratings, reviews, or unapproved guarantees.

### 3.2 Search, Filtering & Catalogue (`apps/web/app/products/page.tsx`)
- Integrates `GET /api/v1/products`, `GET /api/v1/categories`, and `GET /api/v1/brands`.
- Supports URL-synchronized search, category, brand, condition (`NEW`, `REFURBISHED`, `OPEN_BOX`, `USED`), KES price range, and sorting (`relevance`, `newest`, `price_asc`, `price_desc`, `name_asc`).
- Active filter chips allow removing individual filters or clearing all filters.
- **Backend Fix (`apps/api/src/catalogue/brands.service.ts`)**: `listBrandsPublic` now filters the brand `where` clause by `categoryIds` when `categoryId` or `categorySlug` is supplied, preventing unrelated brands from pushing category-relevant brands off page 1.

### 3.3 Product Detail & Vendor Offer Comparison (`apps/web/app/products/[slug]/page.tsx`)
- Separates canonical product specifications from vendor-specific offer terms.
- `OfferComparisonSection` (`apps/web/src/components/OfferComparisonSection.tsx`) highlights the selected vendor offer, updates the selected-offer summary dynamically, and allows adding the chosen offer directly to the persistent cart.
- Displays related products in the same category using live backend data.
- Emits schema.org `Product` + `AggregateOffer` JSON-LD structured data using only verified backend fields (no fabricated ratings or reviews).

### 3.4 Shopping Cart, Checkout & Payment Presentation
- **Cart (`/cart`)**: Persistent authenticated cart (`CartView`) with quantity controls, item removal, price-change acknowledgement, stock validation, and backend-authoritative subtotals.
- **Checkout (`/checkout`)**: Progress indicator (`1. Review Cart -> 2. Authoritative Quote & Vendor Grouping -> 3. Order Confirmation, Payment & Fulfillment`), quote lifecycle handling (`READY`, `EXPIRED`, `SUPERSEDED`, `CANCELLED`, `INVALIDATED`), and idempotent conversion to `CheckoutGroup`.
- **Payment Presentation (`/orders/[checkoutGroupId]`)**: `CheckoutGroupPaymentPanel` presents only backend-enabled payment methods and refreshes authoritative payment status via API.

### 3.5 Order Tracking & Buyer Account
- **Orders (`/orders`, `/orders/[checkoutGroupId]`)**: Multi-vendor `CheckoutGroup` and `VendorOrder` breakdown, payment status, fulfillment method configuration (`DELIVERY` or `COLLECTION`), numbered fulfillment milestones (`BuyerFulfillmentPanel`), collection codes, receipt confirmation, and eligible return/dispute actions.
- **Account (`/account`)**: `AccountView` integrates `GET/PATCH /api/v1/account/profile` and `GET/DELETE /api/v1/account/sessions` alongside quick navigation to Orders, Cart, Notifications, and Password Reset.
- **Notifications (`/notifications`)**: Fixed duplicate header/footer rendering and added `Breadcrumb` + `noindex` metadata.

---

## 4. Accessibility, Performance & SEO
- **Accessibility**: Semantic landmarks, skip-to-content link, `aria-label` / `aria-pressed` / `aria-live` status regions, visible focus outlines (`--color-accent`), and mobile-friendly touch targets without horizontal overflow.
- **Performance**: Lazy-loaded product/offer images with explicit dimensions, Next.js `loading.tsx` skeletons, and parallel server-side data fetching.
- **SEO**: Canonical URLs and Open Graph metadata on public product pages; `robots: { index: false, follow: false }` on authenticated buyer routes (`/cart`, `/checkout`, `/orders`, `/orders/[checkoutGroupId]`, `/account`, `/notifications`).

---

## 5. Known Limitations & Investigation Notes
- **`public-catalogue.integration.spec.ts:757`**: Root-caused to `BrandsService.listBrandsPublic` not filtering `where` by `categoryIds` when `categorySlug` was provided (58 active brands in shared DB pushed `P36Lenovo` past page 1). Fixed in `brands.service.ts`; integration test now passes.
- **`phase6-9r-redis-bullmq.integration.spec.ts`**: Uses `wsl -d Ubuntu-24.04 -u root -- service redis-server start/stop` which timed out (`ETIMEDOUT`) in this Windows environment when WSL Redis was not pre-started.
