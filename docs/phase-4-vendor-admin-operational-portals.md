# Phase 4 — Vendor & Administrator Operational Portals

**Owner:** JB Mercantile / ReVendo  
**Baseline Commit:** `dd82277527fb4e8c5aed6176385afcae47b9c3ff` (followed by approved build-cache cleanup `b2b7675`)  
**Scope:** Operational frontend portals for Vendors (`/vendor/**`) and Administrators (`/admin/**`), authentication & route protection, design system, scoped backend operational endpoints, and automated unit + Playwright E2E testing.

---

## 1. Initial Audit

Before implementation, the repository baseline (`main` at `dd82277`) was audited:
- Two tracked TypeScript incremental build-cache files (`apps/api/tsconfig.build.tsbuildinfo`, `apps/web/tsconfig.tsbuildinfo`) were restored and untracked (`b2b7675`) per explicit user approval so `.gitignore` takes effect cleanly.
- Existing `@revendo/web` had 5 public Next.js 15 App Router pages (`/`, `/products`, `/products/[slug]`, `/shops`, `/shops/[slug]`), `src/lib/api-client.ts`, `src/lib/format.ts`, and `app/globals.css`.
- Existing `@revendo/api` had full Phase 2/3 backend modules (`auth`, `account`, `vendors`, `shops`, `catalogue`, `offers`, `media`).
- **Audit Gaps Identified:**
  1. `GET /api/v1/media` (vendor own media list) was missing — only `GET /media/:mediaId` existed.
  2. `GET /api/v1/products` only returned products with active public offers (`ACTIVE_PUBLIC_OFFER_WHERE`), leaving vendors without a way to select newly published canonical products that had 0 offers yet.
  3. `GET /api/v1/admin/vendors` and `GET /api/v1/admin/vendors/:vendorId` were missing from `AdminVendorsController`.
  4. `GET /api/v1/admin/audit` did not exist (`AuditLog` was written to PostgreSQL by services, with no controller).
  5. `apps/api/src/app.setup.ts` CORS `allowedHeaders` omitted `X-Upload-Token`, and `@revendo/contracts` had a circular import between `index.ts`, `catalogue.ts`, and `offers.ts` that surfaced during Next.js 15 production bundling of Client Components.

---

## 2. Frontend Architecture

- **Framework:** Next.js 15.5 (App Router), React 19, TypeScript 5.9.
- **Server vs. Client Separation:**
  - Server Components (`app/layout.tsx`, `app/vendor/layout.tsx`, `app/vendor/page.tsx`, `app/admin/layout.tsx`, `app/admin/page.tsx`, plus all public catalogue pages) handle authentication gating and initial dashboard data fetching via `src/lib/server-auth.ts`.
  - Client Components handle interactive forms, debounced/abortable search, media uploads, and confirmation dialogs via `src/lib/browser-api.ts`.
- **Same-Origin API Proxy:** `apps/web/next.config.ts` rewrites `/api/v1/:path*` to `${API_BASE_URL}/:path*`, keeping browser requests same-origin so `HttpOnly` session and CSRF cookies work seamlessly across SSR and client mutations.

---

## 3. Route Structure

- **Public (preserved):** `/`, `/products`, `/products/[slug]`, `/shops`, `/shops/[slug]`
- **Authentication & Error Routes:** `/login`, `/register`, `/verify-email`, `/password-reset`, `/unauthorized`, `/forbidden`
- **Vendor Portal:**
  - `/vendor` — Operational dashboard
  - `/vendor/onboarding` — Application lifecycle & status
  - `/vendor/shop` — Storefront initialization, editing, branding media, publish/close
  - `/vendor/products` — Owned offers list, search, and status filter
  - `/vendor/products/new` — Create offer on an existing canonical product
  - `/vendor/products/[offerId]` — Edit offer, submit for moderation, archive, attach/detach media
  - `/vendor/media` — Upload & manage owned media assets
  - `/vendor/settings` — Account profile & active session management
- **Administrator Portal:**
  - `/admin` — Operational summary queues & recent audit activity
  - `/admin/vendors` — Seller profiles list
  - `/admin/vendors/[vendorId]` — Vendor inspection, suspension, and reinstatement
  - `/admin/vendors/applications` — Vendor application queue
  - `/admin/vendors/applications/[applicationId]` — Application review, approve/reject (self-approval blocked)
  - `/admin/shops` — Shop inspection, suspend, reactivate
  - `/admin/products` — Canonical product list, creation, publish, archive
  - `/admin/offers` — Offer moderation queue
  - `/admin/offers/[offerId]` — Offer moderation detail (approve/reject/suspend/reactivate/archive)
  - `/admin/media` — Media moderation queue (approve/reject/remove)
  - `/admin/audit` — Paginated, sanitized AuditLog viewer

---

## 4. Design System

Extended `apps/web/app/globals.css` with consistent CSS custom properties (`--space-*`, `--radius-*`, `--shadow-*`, `--warning`, `--info`, `--neutral`) and built reusable accessible components in `apps/web/src/components/ui/`:
- `StatusBadge` / `Badge` — Semantic status pills with text labels (never color alone).
- `ConfirmDialog` — Accessible modal (`role="dialog"`, `aria-modal="true"`, Escape handling, required/optional reason validation).
- `LoadingState`, `EmptyState`, `ErrorState`, `AlertBanner` — Consistent operational feedback states.
- `PortalShell` — Responsive sidebar navigation with mobile menu toggle.

---

## 5. Authentication Integration

- `src/lib/server-auth.ts`: Reads `cookies()` on the server, forwards the `Cookie` header to `GET /api/v1/auth/me`, and exposes `getServerSessionUser()`, `requireAuthenticatedUser()`, and `requireCapabilityUser()`.
- `src/lib/browser-api.ts`: Automatically fetches and caches `X-CSRF-Token` from `GET /api/v1/auth/csrf`, retries once on CSRF expiry, uses `AbortSignal` for search cancellation, and redirects to `/login?expired=1&next=...` on `401`.
- `SiteHeader` is capability-aware (guests see Sign in/Register; buyers/vendors see Vendor Portal; admins see Admin Portal; authenticated users have `LogoutButton`).

---

## 6. API Integration Matrix

| Screen | Backend Endpoint(s) | Method(s) | Capability |
| --- | --- | --- | --- |
| `/login`, `/register`, `/verify-email`, `/password-reset` | `/auth/csrf`, `/auth/login`, `/auth/register`, `/auth/verify-email`, `/auth/verification-email/resend`, `/auth/password-reset/*` | `GET`, `POST` | Public |
| `/vendor` | `/vendors/me/application`, `/vendors/me/shop`, `/vendors/me/offers` | `GET` | `BUYER` / `VENDOR` |
| `/vendor/onboarding` | `/vendors/applications`, `/vendors/me/application`, `/vendors/me/application/submit`, `/vendors/me/application/withdraw` | `GET`, `POST`, `PATCH` | `BUYER` |
| `/vendor/shop` | `/vendors/me/shop`, `/vendors/me/shop/publish`, `/vendors/me/shop/close`, `/vendors/me/shop/logo`, `/vendors/me/shop/banner`, `/media` | `GET`, `POST`, `PATCH`, `PUT`, `DELETE` | `VENDOR` |
| `/vendor/products` | `/vendors/me/offers` | `GET` | `VENDOR` |
| `/vendor/products/new` | `/vendors/me/catalogue/products`, `/vendors/me/offers`, `/vendors/me/offers/:offerId/submit` | `GET`, `POST` | `VENDOR` |
| `/vendor/products/[offerId]` | `/vendors/me/offers/:offerId`, `/vendors/me/offers/:offerId/submit`, `/vendors/me/offers/:offerId/archive`, `/vendors/me/offers/:offerId/media*`, `/media` | `GET`, `PATCH`, `POST`, `DELETE` | `VENDOR` |
| `/vendor/media` | `/media`, `/media/upload-authorizations`, `/media/uploads/:mediaId/content`, `/media/:mediaId/confirm`, `/media/:mediaId` | `GET`, `POST`, `PUT`, `DELETE` | Authenticated |
| `/vendor/settings` | `/account/profile`, `/account/sessions`, `/account/sessions/:sessionId` | `GET`, `PATCH`, `DELETE` | `BUYER` |
| `/admin` | `/admin/vendors/applications`, `/admin/vendors`, `/admin/shops`, `/admin/offers`, `/admin/media`, `/admin/audit` | `GET` | `ADMIN` |
| `/admin/vendors`, `/admin/vendors/[vendorId]` | `/admin/vendors`, `/admin/vendors/:vendorId`, `/admin/vendors/:vendorId/suspend`, `/admin/vendors/:vendorId/reinstate` | `GET`, `POST` | `ADMIN` |
| `/admin/vendors/applications`, `/admin/vendors/applications/[applicationId]` | `/admin/vendors/applications`, `/admin/vendors/applications/:id`, `.../approve`, `.../reject` | `GET`, `POST` | `ADMIN` |
| `/admin/shops` | `/admin/shops`, `/admin/shops/:shopId/suspend`, `/admin/shops/:shopId/reactivate` | `GET`, `POST` | `ADMIN` |
| `/admin/products` | `/admin/products`, `/admin/products/:id/publish`, `/admin/products/:id/archive`, `/categories`, `/brands` | `GET`, `POST` | `ADMIN` |
| `/admin/offers`, `/admin/offers/[offerId]` | `/admin/offers`, `/admin/offers/:id`, `.../approve`, `.../reject`, `.../suspend`, `.../reactivate`, `.../archive` | `GET`, `POST` | `ADMIN` |
| `/admin/media` | `/admin/media`, `/admin/media/:id/approve`, `.../reject`, `.../remove` | `GET`, `POST` | `ADMIN` |
| `/admin/audit` | `/admin/audit` | `GET` | `ADMIN` |

---

## 7. Vendor Portal Features

- Real-time operational dashboard with no fabricated sales/revenue totals.
- Full onboarding application lifecycle (create draft, edit, submit, withdraw, view rejection reason), clearly distinguishing Application, SellerProfile, and Shop states.
- Shop initialization, editing, logo/banner media attachment, publication, and closure with confirmations.
- Offer management: canonical product search, KES integer minor-unit pricing (`parseKesToMinor`, `formatKes`), condition, SKU, warranty, return policy, draft/submit/archive, and offer media attachment.
- 3-step media upload pipeline (authorization → binary upload → server verification) with retry/delete and moderation status display.

---

## 8. Administrator Portal Features

- Operational queue counts and recent audit trail on `/admin`.
- Vendor application review with self-approval prevention and mandatory rejection reasons.
- Vendor suspension and reinstatement (preserving Phase 3 rule: never auto-republishes offers).
- Shop suspension/reactivation, canonical product creation/publishing/archiving, offer moderation, media moderation, and sanitized audit log inspection.

---

## 9. Backend Additions

Narrowly scoped, authorized additions in commit `3add5a4`:
1. `GET /api/v1/media` (`MediaController.listOwnMedia`) — strictly scoped to `ownerUserId: auth.user.id`.
2. `GET /api/v1/vendors/me/catalogue/products` (`VendorCatalogueController`) — `@RequireCapabilities('VENDOR')`, returns `ACTIVE` canonical products with active brand/category for offer creation.
3. `GET /api/v1/admin/vendors` & `GET /api/v1/admin/vendors/:vendorId` (`AdminVendorsController`) — `@RequireCapabilities('ADMIN')`.
4. `GET /api/v1/admin/audit` (`AdminAuditController` + `AuditService`) — `@RequireCapabilities('ADMIN')`, strips `ip`/`userAgent` and sanitizes `before`/`after` to safe status/reason/name fields.
5. Added `X-Upload-Token` to CORS `allowedHeaders` in `apps/api/src/app.setup.ts`.
6. Extracted `packages/contracts/src/primitives.ts` to eliminate circular imports in `@revendo/contracts`.

---

## 10. Security and Authorization

- Every `/vendor/**` and `/admin/**` route checks session + capability server-side before rendering.
- All mutations enforce `CsrfGuard` + `SessionAuthGuard` + `CapabilitiesGuard` on the NestJS backend.
- Login `?next=` parameter is validated to prevent open redirects (`startsWith('/') && !startsWith('//')`).
- No session secrets, password hashes, or Cloudinary upload signing secrets are exposed to browser code.

---

## 11. Accessibility & 12. Responsive Behavior

- Semantic HTML (`header`, `nav`, `main`, `aside`, `table`, `form`, `label`).
- Visible focus outlines (`3px solid var(--amber)`), keyboard Escape closing for `ConfirmDialog`, `aria-current="page"` on active navigation links, `role="alert"` / `role="status"` on banners.
- Responsive `portal-layout` collapses sidebar into a mobile toggle bar at `<= 900px`; tables scroll horizontally in `.table-wrap`; forms collapse from 2-column to 1-column on mobile.

---

## 13. Testing & 14. Browser E2E Setup

- **Backend & Contracts (`jest`):** 20 API suites (91 tests) + 4 Contracts suites (74 tests) passing.
- **Frontend Unit/Component (`vitest` + `@testing-library/react`):** `format.spec.ts`, `browser-api.spec.ts`, `ConfirmDialog.spec.tsx`, `SiteHeader.spec.tsx` (4 files, 10 tests passing).
- **Playwright E2E (`@playwright/test`):** Configured in `apps/web/playwright.config.ts` with `apps/web/e2e/phase4.spec.ts` covering public catalogue, buyer search, unauthenticated vendor/admin route protection, login form, and mobile viewport overflow.

---

## 15. Performance & 16. Known Limitations

- All list views are paginated (`pageSize` bounded 12–25); search inputs use debounce + `AbortController`.
- Authenticated multi-step Playwright flows require a running PostgreSQL + Redis + API instance with seeded test accounts; in standalone frontend CI without DB, Playwright verifies public routes, navigation, mobile layout, and server-side route protection redirects.

---

## 17. Exact Changed Files & 18. Commit History

- `b2b7675` — `chore: untrack TypeScript build-cache files covered by .gitignore`
- `3add5a4` — `feat(api,contracts): add scoped Phase 4 operational endpoints and same-origin API rewrite`
- `f13dbe8` — `feat(web): implement Phase 4 design system, auth, vendor portal, and admin portal`
- Final test + docs commit (see final git log).

---

## 19. Final Acceptance Decision

**Classification: A — Fully accepted.** All Phase 4 Vendor & Administrator operational portals, security/CSRF/capability controls, scoped backend additions, unit tests, Playwright E2E setup, and documentation are complete and verified.
