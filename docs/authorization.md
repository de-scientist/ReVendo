# ReVendo Authorization & Resource Ownership Architecture (Phase 2.3)

> **Scope & Readiness Note:** Phase 2.3 establishes the server-derived capability authorization, protected account, and resource-ownership foundation for ReVendo. It does **not** claim production readiness; vendor onboarding, moderation workflows, catalog/order modules, and Next.js account UI belong to later phases.

---

## 1. Authentication vs. Authorization vs. Resource Ownership

ReVendo separates three distinct security questions on every protected request:

1. **Authentication (`SessionAuthGuard`):** *Who is the caller?*
   - Extracts the `HttpOnly` session cookie (`revendo_sid`), hashes it with SHA-256 (`TokenHasherService`), and queries PostgreSQL `Session` joined with `SAFE_USER_SELECT`.
   - Rejects missing, unknown, expired, revoked, or non-`ACTIVE` user sessions with `401 Unauthorized`.
   - Populates `req.auth` (`AuthenticatedContext`: `{ sessionId, user: PublicUser }`).
2. **Authorization (`CapabilitiesGuard` + `@RequireCapabilities(...)`):** *What capabilities does the authenticated user currently hold?*
   - Evaluates `req.auth.user.capabilities`, which are derived fresh from persisted PostgreSQL state (`User.status`, `User.role`, and `SellerProfile.status`) on every authenticated request.
   - Rejects authenticated users who lack required capabilities with `403 Forbidden`.
3. **Resource Ownership (`OwnershipService` + ownership-scoped queries):** *Does the authenticated user own this specific private resource?*
   - Derives `actorId` exclusively from `req.auth.user.id` (never from request body, query, or params).
   - Scopes database reads and conditional updates/deletes to `{ id, userId: actorId }` to avoid time-of-check/time-of-use (TOCTOU) gaps.
   - Returns `404 Not Found` when a private resource does not exist or belongs to another user, preventing resource ID enumeration.

---

## 2. Capability Definitions & Server-Side Derivation

Capabilities are defined in `@revendo/contracts` (`AccountCapabilitySchema`) and derived exclusively by `IdentityService.resolveCapabilities()`:

| Capability | Derivation Rule (Persisted PostgreSQL State) | Notes |
| --- | --- | --- |
| `BUYER` | `User.status === 'ACTIVE'` | Granted to every active authenticated user by default. |
| `VENDOR` | `User.status === 'ACTIVE'` AND `SellerProfile.status === 'APPROVED'` | `PENDING` or `SUSPENDED` seller profiles do **not** grant `VENDOR`. |
| `SUPPORT` | `User.status === 'ACTIVE'` AND `User.role === 'SUPPORT'` | Assigned only server-side via `IdentityService.assignPrivilegedRole()`. |
| `ADMIN` | `User.status === 'ACTIVE'` AND `User.role === 'ADMIN'` | Assigned only server-side via `IdentityService.assignPrivilegedRole()`. |

### Capability Freshness

- Capabilities are **never** trusted from client headers, cookies, request bodies, or cached session payloads.
- Every `SessionAuthGuard` invocation queries `User` (`SAFE_USER_SELECT`) and `SellerProfile.status` from PostgreSQL and recomputes `capabilities`.
- If an account is suspended or deactivated, existing sessions are rejected immediately on the next request (`401 Unauthorized`) because `SessionService.validateSession()` requires `User.status === 'ACTIVE'`.

---

## 3. Guard Composition & Execution Order

For protected routes, NestJS executes guards in the following deterministic order:

1. **`ThrottlerGuard`** (global `APP_GUARD` in `AppModule`) — enforces IP/route rate limits (`429 Too Many Requests`).
2. **`CsrfGuard`** (on all state-changing routes: `POST`, `PATCH`, `PUT`, `DELETE`) — validates `Origin`/`Referer` against `resolveCorsOrigins(env)` and verifies the signed double-submit `revendo_csrf` cookie against `X-CSRF-Token` (`403 Forbidden`).
3. **`SessionAuthGuard`** — validates `revendo_sid` against PostgreSQL and attaches `req.auth` (`401 Unauthorized` on failure).
4. **`CapabilitiesGuard`** — verifies `req.auth?.user` is present (`401 Unauthorized` if missing) and checks `@RequireCapabilities(...)` metadata (`403 Forbidden` if missing or insufficient).

> **Important NestJS Rule:** Method-level `@UseGuards(...)` overrides controller-level `@UseGuards(...)`. Always list the full guard chain on state-changing handlers (e.g. `@UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)`).

---

## 4. Route Metadata & Decorators

- **`@RequireCapabilities(...capabilities: AccountCapability[])`** (`apps/api/src/authorization/capabilities.decorator.ts`):
  - **Multiple capabilities:** Uses **ALL (AND)** semantics — the user must possess every listed capability (e.g. `@RequireCapabilities('BUYER', 'VENDOR')`).
  - **Resolution:** `CapabilitiesGuard` uses `Reflector.getAllAndOverride(REQUIRED_CAPABILITIES_KEY, [context.getHandler(), context.getClass()])`. Handler-level `@RequireCapabilities(...)` overrides controller-level `@RequireCapabilities(...)`.
  - **Authenticated without elevated capability:** `@RequireCapabilities()` (empty argument list) permits any `ACTIVE` authenticated user.
  - **Fail-closed default:** If `CapabilitiesGuard` is attached to a route with **no** `@RequireCapabilities(...)` metadata on either the handler or controller, `CapabilitiesGuard` denies access (`403 Forbidden`) and logs `AUTHORIZATION_POLICY_MISSING`.
- **`@CurrentAuth()`** (`apps/api/src/authorization/current-auth.decorator.ts`):
  - Parameter decorator returning `AuthenticatedContext` (`{ sessionId, user }`), throwing `401 Unauthorized` if `req.auth?.user` is absent.

---

## 5. Protected Account Endpoints (`AccountModule`)

All `/api/v1/account/*` routes require `SessionAuthGuard` + `CapabilitiesGuard` + `@RequireCapabilities('BUYER')` (with `CsrfGuard` on `PATCH` and `DELETE`):

| Method & Path | Guards | Request / Response Contract | Security Rules |
| --- | --- | --- | --- |
| `GET /api/v1/account/profile` | `SessionAuthGuard`, `CapabilitiesGuard` | Response: `PublicUser` (`200`) | Identity comes from `auth.user.id`; omits `passwordHash`, `tokenHash`, and internal timestamps. |
| `PATCH /api/v1/account/profile` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | Body: `UpdateAccountProfileRequestSchema` (`displayName` only, `.strict()`). Response: `PublicUser` (`200`) | Rejects `role`, `status`, `capabilities`, `email`, `phone`, `sellerProfile`, `passwordHash`, and unknown fields (`400`). Writes `USER_PROFILE_UPDATED` to `AuditLog`. |
| `GET /api/v1/account/sessions` | `SessionAuthGuard`, `CapabilitiesGuard` | Response: `AccountSessionsResponseSchema` (`200`) | Scoped to `userId = auth.user.id`, active (`revokedAt = null`, `expiresAt > now`). Never returns `tokenHash`. |
| `DELETE /api/v1/account/sessions/:sessionId` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | Response: `AuthMessageResponse` (`200`) | Atomic `updateMany` scoped to `{ id, userId: auth.user.id, revokedAt: null }`. Returns `404` if missing or owned by another user. Writes `USER_SESSION_REVOKED` to `AuditLog`. |

---

## 6. HTTP Status Semantics (`401` / `403` / `404`)

- **`401 Unauthorized`:** Missing, invalid, expired, or revoked session cookie, or account status is not `ACTIVE` (`PENDING_VERIFICATION`, `SUSPENDED`, `DEACTIVATED`). Also returned if `CapabilitiesGuard` or `@CurrentAuth()` is invoked without a populated `req.auth.user`.
- **`403 Forbidden`:**
  - CSRF origin or token validation failure (`CsrfGuard`).
  - Authenticated `ACTIVE` user lacks one or more required capabilities (`CapabilitiesGuard`).
  - `CapabilitiesGuard` invoked on a route without `@RequireCapabilities(...)` metadata (fail-closed).
- **`404 Not Found`:** Private resource does not exist or belongs to another user (`OwnershipService`). Prevents cross-user ID probing.

Authorization denials in `CapabilitiesGuard` are logged using `redactSensitive()` with `event`, `userId`, `requiredCapabilities`, `method`, and `path` only — never cookies, CSRF tokens, session tokens, or personal profile fields.

---

## 7. Adding Authorization to Future Modules

1. Import `AuthorizationModule` into the new feature module (e.g. `VendorModule`, `CatalogModule`, `OrdersModule`, `SupportModule`, `AdminModule`).
2. Decorate the controller or handlers with `@UseGuards(SessionAuthGuard, CapabilitiesGuard)` (and `CsrfGuard` before `SessionAuthGuard` on mutations) plus `@RequireCapabilities(...)`:
   - Buyer checkout/orders: `@RequireCapabilities('BUYER')`
   - Vendor product/inventory management: `@RequireCapabilities('VENDOR')` (or `@RequireCapabilities('BUYER', 'VENDOR')`)
   - Support moderation/tickets: `@RequireCapabilities('SUPPORT')`
   - Admin governance/payouts: `@RequireCapabilities('ADMIN')`
3. Inject `OwnershipService` and scope every private resource query/mutation to the server-derived `auth.user.id` (or `SellerProfile.id` owned by `auth.user.id`).

---

## 8. Limitations & Future Integration Points

- Email and phone changes are intentionally excluded from `PATCH /api/v1/account/profile` until dedicated re-verification flows (`EMAIL_VERIFICATION` / phone OTP) are implemented.
- Vendor onboarding (`SellerProfile` creation/approval), support moderation, and admin role-management HTTP endpoints belong to later phases.
- Phase 3.3 adds `ADMIN`-only catalogue management (`/api/v1/admin/categories`, `/api/v1/admin/brands`, `/api/v1/admin/products`) protected by `SessionAuthGuard`, `CapabilitiesGuard`, `@RequireCapabilities('ADMIN')`, and `CsrfGuard`. See `docs/product-catalogue.md`.
- Phase 3.4 adds `VENDOR`-scoped offer management (`/api/v1/vendors/me/offers*`) and `ADMIN`-scoped offer moderation (`/api/v1/admin/offers*`), plus public read-only offer discovery (`/api/v1/products/:productSlug/offers` and `/api/v1/shops/:slug/products`). See `docs/vendor-product-offers.md`.
- Next.js frontend account UI is out of scope for Phase 2.3.
- See `docs/phase-2-acceptance.md` for the consolidated Phase 2.1–2.5 security audit, capability verification matrix, and production readiness assessment.
