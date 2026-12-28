# Phase 2 Acceptance & Security Hardening Report (Phases 2.1–2.5)

> **Status:** Code-level identity and authentication foundation verified locally against PostgreSQL; external production email delivery, distributed Redis throttling, frontend auth UI, and production deployment remain **not verified / not authorized** in Phase 2.5.

---

## 1. Identity Architecture

ReVendo implements a **one person, one account** identity model in PostgreSQL (`prisma/schema.prisma`) and NestJS (`apps/api/src/identity/`):

- **Canonical identity (`User.id`):** Opaque `cuid()` `VARCHAR(30)` primary key. Normalized `email` (`@unique`) and optional E.164 Kenyan `phone` (`+254...`, `@unique`) are lookup attributes, never primary keys.
- **Vendor separation (`SellerProfile`):** 1:1 relation to `User` (`userId` unique, `onDelete: Restrict`) storing `shopName`, `bio`, and `status` (`PENDING | APPROVED | SUSPENDED`).
- **Safe projection:** `SAFE_USER_SELECT` and `@revendo/contracts` `PublicUserSchema` explicitly exclude `passwordHash`, token hashes, and internal security timestamps.
- **Privileged role assignment:** `IdentityService.assignPrivilegedRole()` is server-side only (no public HTTP endpoint), requires an `ACTIVE` `ADMIN` actor inside `prisma.$transaction`, and records `USER_ROLE_ASSIGNED` in `AuditLog`.

## 2. Account Lifecycle

`User.status` (`UserStatus`) governs account eligibility:

| Status | Login Allowed | Capabilities | Email Verification | Password Reset |
|---|---|---|---|---|
| `PENDING_VERIFICATION` | No (`401`) | `[]` | Eligible (`verify-email` / `resend`) | Ineligible (generic `202`) |
| `ACTIVE` | Yes | `['BUYER', ...]` | Already verified (`400`) | Eligible (`request` / `complete`) |
| `SUSPENDED` | No (`401`) | `[]` | Blocked (`400`) | Ineligible (generic `202`) |
| `DEACTIVATED` | No (`401`) | `[]` | Blocked (`400`) | Ineligible (generic `202`) |

## 3. Registration and Verification

- `POST /api/v1/auth/register` (`202 Accepted`): `CsrfGuard`, `ThrottlerGuard` (`5/60s`), `RegisterDto` + `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`).
  - Normalizes email (`normalizeEmail`) and optional Kenyan phone (`normalizeKenyaPhone` -> `+254...`).
  - Hashes password with Argon2id (`memoryCost: 19456`, `timeCost: 2`, `parallelism: 1`).
  - Persists `User` (`USER`, `PENDING_VERIFICATION`), `AccountToken` (`EMAIL_VERIFICATION`, 256-bit CSPRNG stored as SHA-256 hex), and `AuditLog` (`USER_REGISTERED`) atomically.
  - Duplicate email/phone lookups execute dummy Argon2id verification (`getDummyHash()`) to prevent timing enumeration and return the identical generic `202` response; concurrent `P2002` collisions also return `202`.
- `POST /api/v1/auth/verify-email` (`200 OK`): `CsrfGuard`, `ThrottlerGuard` (`10/60s`).
  - Validates `purpose === EMAIL_VERIFICATION`, unrevoked, unconsumed, unexpired, and `User.status === PENDING_VERIFICATION`.
  - Uses atomic conditional `updateMany` for both token consumption and user activation inside `prisma.$transaction`, preventing concurrent double-consume and reactivation of `SUSPENDED`/`DEACTIVATED` accounts.

## 4. Login and Session Management

- `POST /api/v1/auth/login` (`200 OK`): `CsrfGuard`, `ThrottlerGuard` (`10/60s`).
  - Unknown emails run dummy Argon2id verification (`getDummyHash()`); invalid credentials and non-`ACTIVE` statuses return identical `401 Unauthorized` (`"Invalid email or password"`).
  - Creates opaque 256-bit CSPRNG session token, stores SHA-256 `tokenHash` in `Session`, updates `User.lastLoginAt`, writes `USER_LOGIN_SUCCEEDED`, sets `HttpOnly` session cookie (`revendo_sid`), and returns `PublicUser`.
- `GET /api/v1/auth/me` (`200 OK`): `SessionAuthGuard`, `ThrottlerGuard` (`60/60s`). Returns `PublicUser` for active, unrevoked, unexpired sessions; updates `lastUsedAt` at most once per 5 minutes.
- `POST /api/v1/auth/logout` (`200 OK`): `CsrfGuard`, `ThrottlerGuard` (`20/60s`). Revokes session in PostgreSQL (`USER_LOGOUT`), clears `revendo_sid` with matching cookie attributes, and is idempotent on repeat calls.

## 5. Capabilities and Authorization

- `SessionAuthGuard` -> `CapabilitiesGuard` -> `OwnershipService`.
- Capabilities are derived fresh from PostgreSQL on every request:
  - Active `USER`: `['BUYER']`
  - Active `USER` + `APPROVED` `SellerProfile`: `['BUYER', 'VENDOR']`
  - Active `USER` + `PENDING`/`SUSPENDED` `SellerProfile`: `['BUYER']`
  - Active `SUPPORT`: `['BUYER', 'SUPPORT']`
  - Active `ADMIN`: `['BUYER', 'ADMIN']`
- `@RequireCapabilities(...)` uses AND semantics; handler-level metadata overrides controller-level metadata (`Reflector.getAllAndOverride`); routes guarded by `CapabilitiesGuard` without `@RequireCapabilities` fail closed (`403 Forbidden`, logged as `AUTHORIZATION_POLICY_MISSING`).

## 6. Account Profile and Session Endpoints

All `/api/v1/account/*` routes use `SessionAuthGuard`, `CapabilitiesGuard`, and `@RequireCapabilities('BUYER')` (plus `CsrfGuard` on mutations):

- `GET /api/v1/account/profile` (`60/60s`): Returns `PublicUser` for `auth.user.id`.
- `PATCH /api/v1/account/profile` (`20/60s`): `UpdateAccountProfileRequestSchema` (`.strict()`, `displayName` only); rejects `role`, `status`, `capabilities`, and unknown fields (`400`); writes `USER_PROFILE_UPDATED` to `AuditLog`.
- `GET /api/v1/account/sessions` (`60/60s`): Returns only `auth.user.id`'s active sessions (`revokedAt = null`, `expiresAt > now`) with `isCurrent` flag; omits `tokenHash` and `userId`.
- `DELETE /api/v1/account/sessions/:sessionId` (`20/60s`): Atomic ownership-scoped `updateMany` (`{ id, userId: auth.user.id, revokedAt: null }`) + `OwnershipService.assertMutationCount()` (`404` on missing or cross-account session); writes `USER_SESSION_REVOKED`.

## 7. Password Recovery

- `POST /api/v1/auth/password-reset/request` (`202 Accepted`, `CsrfGuard`, `3/60s`): Issues SHA-256 hashed `PASSWORD_RESET` token (`PASSWORD_RESET_TTL_MINUTES`, default `30`) only for `ACTIVE` users under `FOR UPDATE` row lock, revoking prior unconsumed reset tokens; returns generic `202` for all outcomes.
- `POST /api/v1/auth/password-reset/complete` (`200 OK`, `CsrfGuard`, `5/60s`): Atomically consumes `PASSWORD_RESET` token, hashes new password with Argon2id, revokes all user `Session` records (`PASSWORD_RESET`), writes `PASSWORD_RESET_SUCCEEDED` (or `PASSWORD_RESET_REJECTED` on invalid/expired/wrong-purpose token), and does **not** set a new session cookie.

## 8. Verification Resend

- `POST /api/v1/auth/verification-email/resend` (`202 Accepted`, `CsrfGuard`, `3/60s`): Issues new `EMAIL_VERIFICATION` token only for `PENDING_VERIFICATION` accounts under `FOR UPDATE` row lock, revoking prior unconsumed verification tokens; returns generic `202` for unknown, `ACTIVE`, `SUSPENDED`, and `DEACTIVATED` accounts.

## 9. CSRF, CORS, Cookies, and Rate Limiting

- **Cookies:** `HttpOnly: true`, `SameSite: lax` (configurable), `Path: /`, `Secure: true` enforced in `NODE_ENV=production` (`loadEnv` rejects `COOKIE_SECURE=false` in production).
- **CSRF:** `GET /api/v1/auth/csrf` issues `HMAC-SHA256(SESSION_SECRET, "csrf:" + nonce)` in both `HttpOnly` cookie (`revendo_csrf`) and JSON body. `CsrfGuard` validates `Origin`/`Referer` against `resolveCorsOrigins(env)` and verifies cookie/header equality via `timingSafeEqual`.
- **CORS:** Explicit allowlist (`CORS_ORIGINS` or `WEB_ORIGIN`), `credentials: true`, wildcard `*` rejected at startup.
- **Rate Limiting:** Global `ThrottlerGuard` (`120/60s`) with strict route overrides (`3/60s` to `60/60s`) using in-memory storage (single-instance only).

## 10. Audit and Sensitive-Data Protection

- Immutable `AuditLog` entries record actor, action, entity, before/after state, IP, and User-Agent without raw tokens, passwords, or cookies.
- `redactSensitive()` masks secret keys, `+254` Kenyan phone numbers, and `postgresql://` connection strings in logs.
- `AllExceptionsFilter` returns `"Internal server error"` for all `>= 500` responses (including `HttpException` subclasses) without exposing stack traces, Prisma errors, or `DATABASE_URL`.

## 11. Test Evidence (Phase 2.5 Final Run)

Executed against local PostgreSQL (`revendo_phase13_test`) after final Phase 2.5 edits:

- `npm run db:generate`: Passed (Prisma Client v6.19.3)
- `npx prisma validate --schema prisma/schema.prisma`: Passed
- `npx prisma migrate status --schema prisma/schema.prisma`: Passed (2 migrations up to date)
- `npm run typecheck`: Passed (`@revendo/api`, `@revendo/web`, `@revendo/contracts`)
- `npm run lint`: Passed (`@revendo/api`, `@revendo/web`, `@revendo/contracts`)
- `npm run build`: Passed (`@revendo/api` + `@revendo/web` 4/4 static routes)
- `npm test`: Passed (`@revendo/api` 14 suites / 63 tests; `@revendo/contracts` 1 suite / 47 tests)
- `npm run test:integration`: Passed (`@revendo/api` 6 suites / 26 tests against PostgreSQL, including `identity-acceptance.integration.spec.ts`)

## 12. Outstanding Security Limitations

1. **In-memory rate limiting:** `@nestjs/throttler` uses single-instance in-memory storage; multi-instance deployments require shared Redis-backed throttler storage (not implemented).
2. **External email delivery:** No production SMTP or transactional email provider is wired (`UnconfiguredSmtpEmailAdapter` returns `accepted: false`).
3. **Frontend auth UI:** Next.js login, registration, verification, recovery, and account pages are not implemented.
4. **Production hosting/deployment:** Not configured or authorized.

## 13. Production Readiness Matrix

| Area | Code verified | Locally tested | External verification | Status |
|---|---|---|---|---|
| Registration | Yes | Yes (HTTP + PostgreSQL) | No (test email adapter) | Locally verified; pending email provider |
| Email verification | Yes | Yes (HTTP + PostgreSQL) | No (test email adapter) | Locally verified; pending email provider |
| Login/session | Yes | Yes (HTTP + PostgreSQL) | N/A | Code & locally verified |
| Logout/CSRF | Yes | Yes (HTTP + PostgreSQL) | N/A | Code & locally verified |
| Authorization | Yes | Yes (HTTP + PostgreSQL) | N/A | Code & locally verified |
| Password recovery | Yes | Yes (HTTP + PostgreSQL) | No (test email adapter) | Locally verified; pending email provider |
| Email delivery | Abstraction only | `TestEmailAdapter` / noop | Not configured | **Not production-ready** |
| Rate limiting | Single-instance only | Yes (`429` in integration) | No Redis store | **Not distributed-ready** |
| Production deployment | Env guards verified | No live deploy | Not authorized | **Not deployed** |

## 14. Frontend Integration Requirements

Inspection of `apps/web/` (`apps/web/src/lib/api-client.ts`, `apps/web/package.json`, `apps/web/app/page.tsx`) identified:

- **Workspace dependency:** `@revendo/contracts` is not yet listed in `apps/web/package.json`; add it so forms and server components share `RegisterRequestSchema`, `LoginRequestSchema`, `PasswordResetRequestSchema`, `PasswordResetCompleteRequestSchema`, `VerificationEmailResendRequestSchema`, `UpdateAccountProfileRequestSchema`, and `PublicUserSchema`.
- **API client & CSRF:** `apps/web/src/lib/api-client.ts` currently provides only `apiGet()` without `credentials: 'include'` or `X-CSRF-Token` support. Future frontend work must bootstrap `GET /api/v1/auth/csrf`, hold the `csrfToken` in memory (never `localStorage`/`sessionStorage`), send `credentials: 'include'` on browser requests, and forward `Cookie` headers from Next.js Server Components/Actions.
- **Missing routes:** Email links target `${WEB_ORIGIN}/verify-email?token=...` and `${WEB_ORIGIN}/reset-password?token=...`; neither route exists yet in `apps/web/app/`.
- **Error handling:** Handle `400` (validation/token errors), `401` (unauthenticated/expired session), `403` (CSRF/capability denial), `404` (resource ownership), and `429` (rate limit) using `ApiErrorSchema`.

## 15. Explicit Exclusions and Deferred Work

- **Implemented and verified locally:** Identity schema/migrations, `IdentityModule`, `AuthModule`, `AuthorizationModule`, `AccountModule`, `EmailModule` abstraction, security hardening fixes, unit/contract/PostgreSQL HTTP integration suites.
- **Dependent on external provider/infrastructure:** Production transactional email delivery (SMTP/API + SPF/DKIM/DMARC), Redis-backed distributed throttling, TLS-terminated reverse proxy/hosting.
- **Not implemented / deferred to Phase 3+:** Next.js auth & account UI, vendor onboarding UI/API, catalog, cart/checkout, M-Pesa Daraja payments, ledger, payouts, and production deployment.
