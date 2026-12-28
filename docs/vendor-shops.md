# Vendor Shop Architecture (Phase 3.2)

> **Scope & Readiness Note:** Phase 3.2 establishes the vendor shop domain, ownership, slug identity, publication lifecycle, administrative moderation, and public shop discovery APIs on top of Phase 3.1 vendor onboarding. Canonical products (Phase 3.3), vendor offers/inventory (Phase 3.4), live Cloudinary upload signing, and historical slug redirects are not implemented in Phase 3.2.

---

## 1. Domain Model & Entity Relationships

ReVendo models a single vendor identity and one shop per approved vendor:

```
User (1) ──── (0..1) SellerProfile (1) ──── (0..1) Shop
```

- **Ownership boundary:** `Shop.sellerProfileId` references `SellerProfile.id` (`ON DELETE RESTRICT`) with a database-level `UNIQUE` constraint (`Shop_sellerProfileId_key`), enforcing **one shop per approved vendor account**.
- **Moderation traceability:** `Shop.suspendedByUserId` optionally references `User.id` (`ON DELETE SET NULL`).
- **Distinction of domain states:**

| Model | Field / Enum | Domain Meaning |
| --- | --- | --- |
| `VendorApplication` | `VendorApplicationStatus` (`DRAFT`, `PENDING_REVIEW`, `APPROVED`, `REJECTED`, `SUSPENDED`, `WITHDRAWN`) | Onboarding application workflow state. |
| `SellerProfile` | `SellerStatus` (`PENDING`, `APPROVED`, `SUSPENDED`) | Vendor account capability state read by `IdentityService.resolveCapabilities()`. |
| `Shop` | `ShopStatus` (`DRAFT`, `ACTIVE`, `SUSPENDED`, `CLOSED`) | Public storefront lifecycle state. |

---

## 2. Shop Initialization Workflow

Phase 3.2 uses **explicit shop initialization** via `POST /api/v1/vendors/me/shop` (`@RequireCapabilities('VENDOR')` + `CsrfGuard`):

- **Why explicit initialization:** Preserves the Phase 3.1 approval transaction unchanged, naturally supports existing approved vendors who do not yet have a shop, and keeps shop setup under the vendor's control.
- **Defaults:** Any omitted profile fields (`name`, `description`, `county`, `town`, `publicEmail`, `publicPhone`) fall back to the vendor's `SellerProfile` / approved `VendorApplication` values.
- **Concurrency & duplicate safety:** Checked inside `prisma.$transaction(...)` and backed by `UNIQUE (sellerProfileId)`. Concurrent or repeated creation requests return `409 Conflict` (including Prisma `P2002` handling).
- **Initial state:** New shops always start in `DRAFT` status and are not publicly visible until explicitly published.
- **Auditability:** Writes `SHOP_CREATED` to `AuditLog`.

---

## 3. Shop Profile Management & Media References

Vendors manage their own shop via:

- `GET /api/v1/vendors/me/shop`
- `PATCH /api/v1/vendors/me/shop`

### Permitted Fields

- `name`, `slug`, `shortDescription`, `description`, `logoMediaId`, `bannerMediaId`, `county`, `town`, `publicEmail`, `publicPhone` (normalized to Kenyan E.164 `+254...` via `normalizeKenyaPhone`).

### Protected Fields (Rejected with `400 Bad Request` via `.strict()` Zod + `ValidationPipe`)

- `id`, `sellerProfileId`, `status`, `publishedAt`, `suspendedAt`, `suspendedByUserId`, `suspensionReason`, `closedAt`, `closedReason`.

### Media References

- `logoMediaId` and `bannerMediaId` accept provider-agnostic opaque asset identifiers (`MediaReferenceIdSchema`: `^[a-zA-Z0-9][a-zA-Z0-9/_-]*[a-zA-Z0-9]$`, rejecting `http://`, `https://`, `//`, and `..`).
- Arbitrary external URLs are rejected, and media provider credentials/signing are excluded from the shop domain.

---

## 4. Shop Slug Strategy & Reserved Paths

- **Normalization:** `normalizeShopSlug()` lowercases, trims, replaces non-alphanumeric runs with `-`, and strips leading/trailing hyphens.
- **Validation:** `ShopSlugSchema` enforces 3–80 characters, `^[a-z0-9]+(?:-[a-z0-9]+)*$`, and rejects `RESERVED_SHOP_SLUGS`.
- **Reserved slugs:** Protects existing Next.js routes, API namespaces, and platform identities (`admin`, `api`, `auth`, `account`, `accounts`, `vendors`, `vendor`, `shops`, `shop`, `products`, `product`, `categories`, `category`, `checkout`, `cart`, `orders`, `order`, `payments`, `payment`, `support`, `help`, `health`, `status`, `login`, `register`, `logout`, `verify`, `reset-password`, `settings`, `dashboard`, `me`, `search`, `about`, `contact`, `terms`, `privacy`, `legal`, `static`, `assets`, `public`, `media`, `uploads`, `www`, `app`, `revendo`, `jb-mercantile`, `_next`, `favicon`, `robots`, `sitemap`).
- **Auto-generation & collisions:** When `slug` is omitted on creation, `ShopsService` derives a slug from `name` (appending `-shop` if reserved, and `-2`..`-10` or a short suffix on collision).
- **Slug updates:** Vendors may update `slug` via `PATCH /api/v1/vendors/me/shop` while the shop is `DRAFT` or `ACTIVE`. Uniqueness is enforced at the database level (`UNIQUE (slug)`), returning `409 Conflict` on collision, and `SHOP_SLUG_CHANGED` is recorded in `AuditLog`.
- **Limitation:** Historical slug redirects (`301`/`302` from old slugs) are **not** implemented in Phase 3.2; once a slug changes, the old slug immediately returns `404 Not Found`.

---

## 5. Publication, Vendor Lifecycle & Moderation

### Vendor Publication (`POST /api/v1/vendors/me/shop/publish`)

A vendor can publish (`DRAFT` -> `ACTIVE`) only when:
1. `User.status === ACTIVE` and `SellerProfile.status === APPROVED`.
2. `Shop.status === DRAFT` (cannot publish from `SUSPENDED` or `CLOSED`).
3. Minimum publication fields are complete:
   - `name` (>= 2 chars)
   - valid non-reserved `slug`
   - `description` (>= 10 chars)
   - `county` (>= 2 chars) and `town` (>= 2 chars)
   - at least one public contact (`publicEmail` or `publicPhone`)

### Vendor Closure (`POST /api/v1/vendors/me/shop/close`)

- Transitions `DRAFT`, `ACTIVE`, or `SUSPENDED` -> `CLOSED` and records `SHOP_CLOSED`.
- A `CLOSED` shop cannot be reactivated by the vendor (`409 Conflict`).

### Vendor Suspension & Reinstatement Integration

- **Vendor suspension (`POST /api/v1/admin/vendors/:vendorId/suspend`):** Atomically transitions `SellerProfile.status` -> `SUSPENDED`, `VendorApplication.status` -> `SUSPENDED`, and any `DRAFT` or `ACTIVE` `Shop` -> `SUSPENDED` (`SHOP_SUSPENDED` + `VENDOR_SUSPENDED` in `AuditLog`). Public visibility stops immediately.
- **Application withdrawal (`POST /api/v1/vendors/me/application/withdraw`):** If the vendor was `APPROVED`, suspends `SellerProfile` and any `DRAFT`/`ACTIVE` `Shop`.
- **Vendor reinstatement (`POST /api/v1/admin/vendors/:vendorId/reinstate`):** ADMIN-only operation (blocks self-reinstatement). Transitions `SellerProfile.status` (`SUSPENDED` -> `APPROVED`) and `VendorApplication.status` (`SUSPENDED` -> `APPROVED`), clears `suspensionReason`, and records `VENDOR_REINSTATED`.
- **Additional approval for shop reactivation:** Reinstating a vendor restores their `VENDOR` capability, but any `SUSPENDED` shop **remains `SUSPENDED`** until an `ADMIN` explicitly reactivates it via `POST /api/v1/admin/shops/:shopId/reactivate` (which requires `SellerProfile.status === APPROVED` and `User.status === ACTIVE`, and records `SHOP_REACTIVATED`).

---

## 6. API Endpoints (`/api/v1`)

### Vendor Shop Endpoints (`@RequireCapabilities('VENDOR')`)

| Method & Path | Guards | Contract |
| --- | --- | --- |
| `POST /api/v1/vendors/me/shop` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | `CreateShopRequestSchema` -> `VendorShopResponseSchema` (`201`) |
| `GET /api/v1/vendors/me/shop` | `SessionAuthGuard`, `CapabilitiesGuard` | `VendorShopResponseSchema` (`200`) |
| `PATCH /api/v1/vendors/me/shop` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | `UpdateShopRequestSchema` -> `VendorShopResponseSchema` (`200`) |
| `POST /api/v1/vendors/me/shop/publish` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | `VendorShopResponseSchema` (`200`) |
| `POST /api/v1/vendors/me/shop/close` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | `CloseShopRequestSchema` -> `VendorShopResponseSchema` (`200`) |

### Admin Shop Moderation Endpoints (`@RequireCapabilities('ADMIN')`)

| Method & Path | Guards | Contract |
| --- | --- | --- |
| `GET /api/v1/admin/shops` | `SessionAuthGuard`, `CapabilitiesGuard` | `AdminListShopsQuerySchema` -> `AdminShopListResponseSchema` (`200`) |
| `GET /api/v1/admin/shops/:shopId` | `SessionAuthGuard`, `CapabilitiesGuard` | `VendorShopResponseSchema` (`200`) |
| `POST /api/v1/admin/shops/:shopId/suspend` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | `SuspendShopRequestSchema` -> `VendorShopResponseSchema` (`200`) |
| `POST /api/v1/admin/shops/:shopId/reactivate` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | `ReactivateShopRequestSchema` -> `VendorShopResponseSchema` (`200`) |

### Public Discovery Endpoints (Unauthenticated)

| Method & Path | Query / Params | Contract |
| --- | --- | --- |
| `GET /api/v1/shops` | `page`, `pageSize`, `county`, `town`, `search`, `sort` (`newest`, `name_asc`, `name_desc`) | `PublicShopListResponseSchema` (`200`) |
| `GET /api/v1/shops/:slug` | `:slug` | `PublicShopDetailSchema` (`200`) |
| `GET /api/v1/shops/:slug/products` | `:slug`, `page`, `pageSize` | `PublicShopProductsResponseSchema` (`200`, returns active in-stock `ProductOffer` listings as of Phase 3.4) |

All public queries filter by `Shop.status = ACTIVE`, `SellerProfile.status = APPROVED`, and `User.status = ACTIVE`, and return allowlisted DTOs without `sellerProfileId`, private user contact details, or internal moderation fields. Suspending a shop atomically suspends its `ACTIVE` and `PENDING_REVIEW` `ProductOffer`s (`OFFER_SUSPENDED`), and reactivating the shop does not automatically reactivate those offers (see `docs/vendor-product-offers.md`).
