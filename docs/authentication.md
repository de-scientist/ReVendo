# ReVendo Authentication & Session Lifecycle (Phase 2.2)

## 1. Registration lifecycle

- **Endpoint:** `POST /api/v1/auth/register`
- **Protection:** `CsrfGuard` + `ThrottlerGuard` (`5` requests per `60s`).
- **Validation:** `RegisterDto` + global `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`) accepts only `email`, `password` (10–128 chars), `displayName` (2–100 chars), and optional Kenyan `phone`. Any extra fields (`role`, `status`, `capabilities`, `sellerProfile`, `passwordHash`) are rejected with `400 Bad Request`.
- **Normalization & persistence:**
  - Email is normalized with `normalizeEmail()`.
  - Optional phone is normalized to E.164 (`+254...`) with `normalizeKenyaPhone()`.
  - Password is hashed with Argon2id via `PasswordHasherService`.
  - Inside `prisma.$transaction`: creates one canonical `User` (`role = USER`, `status = PENDING_VERIFICATION`), creates a single-use `AccountToken` (`purpose = EMAIL_VERIFICATION`, 256-bit CSPRNG token stored as SHA-256 `tokenHash`), and writes an `AuditLog` (`USER_REGISTERED`).
- **Enumeration & concurrency protection:** Duplicate email/phone lookups and concurrent `P2002` unique constraint errors return the exact same `202 Accepted` generic response (`"If the registration details are eligible, a verification email has been sent."`) without leaking account existence or raw database errors.

## 2. Email verification lifecycle

- **Endpoint:** `POST /api/v1/auth/verify-email`
- **Protection:** `CsrfGuard` + `ThrottlerGuard` (`10` requests per `60s`).
- **Execution (`prisma.$transaction`):**
  - Hashes the submitted token via `TokenHasherService.hashToken()`.
  - Confirms `AccountToken` exists, has `purpose = EMAIL_VERIFICATION`, `revokedAt = null`, `consumedAt = null`, and `expiresAt > now`.
  - Confirms `User.status === PENDING_VERIFICATION` (preventing `SUSPENDED` or `DEACTIVATED` accounts from being reactivated).
  - Atomically consumes the token (`updateMany` guarded on `consumedAt: null`, `revokedAt: null`, `expiresAt > now`) and activates the user (`status = ACTIVE`, `emailVerifiedAt = now`, guarded on `status = PENDING_VERIFICATION`).
  - Writes `AuditLog` (`USER_EMAIL_VERIFIED`).
  - Concurrent verification attempts with the same token result in at most one `200 OK` and `400 Bad Request` for all others.

## 3. Login and authentication flow

- **Endpoint:** `POST /api/v1/auth/login`
- **Protection:** `CsrfGuard` + `ThrottlerGuard` (`10` requests per `60s`).
- **Flow:**
  - Normalizes email via `normalizeEmail()`.
  - If no account exists, runs a real Argon2id verification against a pre-warmed dummy hash (`AuthService.getDummyHash()`) to avoid obvious timing differences between unknown-email and wrong-password paths.
  - Verifies password with `PasswordHasherService.verify()`.
  - Rejects `PENDING_VERIFICATION`, `SUSPENDED`, and `DEACTIVATED` accounts with a generic `401 Unauthorized` (`"Invalid email or password"`) without establishing a session, while recording `USER_LOGIN_REJECTED` internally in `AuditLog`.
  - For eligible `ACTIVE` accounts, creates a `Session`, updates `User.lastLoginAt`, writes `AuditLog` (`USER_LOGIN_SUCCEEDED`), sets the session cookie, and returns `PublicUser`.

## 4. Session token storage and validation

- **Generation & storage:** `SessionService` generates a 256-bit CSPRNG token via `TokenHasherService` and stores only its SHA-256 hex digest in `Session.tokenHash`. Raw tokens are never stored in PostgreSQL or logged.
- **Validation (`SessionAuthGuard`):**
  - Extracts `SESSION_COOKIE_NAME` (`revendo_sid` default) from the `Cookie` header.
  - Hashes the token and queries `Session` joined with `SAFE_USER_SELECT`.
  - Rejects missing, unknown, revoked (`revokedAt != null`), expired (`expiresAt <= now`), or non-`ACTIVE` user sessions with `401 Unauthorized`.
  - Updates `Session.lastUsedAt` at most once every 5 minutes to avoid unnecessary database writes on every request.

## 5. Cookie configuration

- **Session cookie (`revendo_sid`):** `HttpOnly: true`, `SameSite: lax` (configurable via `COOKIE_SAME_SITE`), `Path: /`, `Max-Age: SESSION_TTL_HOURS * 3600s` (default `168` hours / 7 days), optional `COOKIE_DOMAIN`.
- **CSRF cookie (`revendo_csrf`):** `HttpOnly: true`, `SameSite: lax`, `Path: /`, `Max-Age: 24h`.
- **Production vs local development:** `resolveCookieSecure(env)` enforces `Secure: true` whenever `NODE_ENV=production` (and `loadEnv` rejects `COOKIE_SECURE=false` in production). Local HTTP development defaults `Secure: false`.

## 6. CSRF protection

- **Strategy:** Signed double-submit cookie (`revendo_csrf`, `HttpOnly: true`) paired with explicit `Origin`/`Referer` allowlist validation (`CsrfGuard`).
- **Bootstrap endpoint:** `GET /api/v1/auth/csrf` issues a 256-bit CSPRNG nonce signed with `HMAC-SHA256(SESSION_SECRET, "csrf:" + nonce)`, sets the `HttpOnly` CSRF cookie, and returns `{ csrfToken }` in the response body (never stored in `localStorage` or `sessionStorage`).
- **Enforcement:** All state-changing auth routes (`POST /auth/register`, `POST /auth/verify-email`, `POST /auth/login`, `POST /auth/logout`) require:
  1. `Origin` (or `Referer` origin when `Origin` is absent) in `resolveCorsOrigins(env)`.
  2. Matching `revendo_csrf` cookie and `X-CSRF-Token` header verified with `timingSafeEqual` and HMAC signature check.

## 7. CORS policy

- Configured in `apps/api/src/app.setup.ts` (`configureHttpApp`) using `resolveCorsOrigins(env)` (`CORS_ORIGINS` comma-separated list, falling back to `WEB_ORIGIN`).
- `credentials: true`, `methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS']`, `allowedHeaders: ['Content-Type', 'X-CSRF-Token']`.
- Wildcard `*` in `CORS_ORIGINS` is explicitly rejected at startup by `loadEnv()`.

## 8. Logout and revocation

- **Endpoint:** `POST /api/v1/auth/logout` (`CsrfGuard` + `ThrottlerGuard`).
- Revokes the matching unrevoked `Session` in PostgreSQL (`revokedAt = now`, `revokedReason = 'USER_LOGOUT'`) and logs `USER_LOGOUT` in `AuditLog`.
- Clears `revendo_sid` using matching cookie attributes (`buildClearCookieOptions`).
- Repeated logout calls are idempotent and return `200 OK`; any subsequent reuse of the revoked token on `GET /api/v1/auth/me` is rejected with `401 Unauthorized`.

## 9. Rate limiting

- `ThrottlerGuard` is registered globally via `APP_GUARD` in `AppModule` (default `120` requests / `60s`), with tighter endpoint overrides on `AuthController`:
  - `POST /auth/register`: `5 / 60s`
  - `POST /auth/verify-email`: `10 / 60s`
  - `POST /auth/verification-email/resend`: `3 / 60s`
  - `POST /auth/password-reset/request`: `3 / 60s`
  - `POST /auth/password-reset/complete`: `5 / 60s`
  - `POST /auth/login`: `10 / 60s`
  - `POST /auth/logout`: `20 / 60s`
  - `GET /auth/csrf`: `30 / 60s`
  - `GET /auth/me`: `60 / 60s`

## 10. Environment variables

See `.env.example` and `apps/api/src/config/env.ts`:
- `SESSION_SECRET` (min 32 chars; default placeholder rejected in production)
- `COOKIE_SECURE`, `COOKIE_SAME_SITE`, `COOKIE_DOMAIN`, `SESSION_COOKIE_NAME`, `CSRF_COOKIE_NAME`
- `SESSION_TTL_HOURS` (default `168`), `EMAIL_VERIFICATION_TTL_HOURS` (default `24`), `PASSWORD_RESET_TTL_MINUTES` (default `30`)
- `WEB_ORIGIN`, `CORS_ORIGINS`
- `EMAIL_PROVIDER` (`test` | `development` | `smtp`), `EMAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE`

## 11. Email provider setup

- `EmailModule` (`apps/api/src/email/`) decouples `EmailService` from transport adapters via `EMAIL_TRANSPORT`:
  - `TestEmailAdapter` (`NODE_ENV=test` / `EMAIL_PROVIDER=test`): in-memory outbox for automated tests.
  - `DevelopmentEmailAdapter` (`NODE_ENV=development` / `EMAIL_PROVIDER=development`): restricted strictly to `NODE_ENV=development`; suppresses external delivery, never logs raw tokens or URLs, and returns `accepted: false`.
  - `UnconfiguredSmtpEmailAdapter` (`smtp`): placeholder that honestly returns `accepted: false` (`provider: 'smtp-unconfigured'`).
- **Limitation:** No production SMTP or transactional email provider (e.g., Postmark, SES, Resend, or authenticated SMTP) is configured or tested in Phase 2.2. Before production launch, wire a real transport implementation in `EmailModule`, configure production credentials in the secret manager, and verify live delivery + SPF/DKIM/DMARC records.

## 12. Development and testing workflow

- Unit tests (`npm test`) cover contracts, env validation, CSRF/cookies, email adapters, and dummy Argon2id timing protection.
- PostgreSQL integration tests (`apps/api/test/auth.integration.spec.ts`) boot the real NestJS HTTP pipeline against PostgreSQL with `TestEmailAdapter` and verify registration, verification (including concurrent consumption), login, session cookies, `/auth/me`, logout, CSRF, CORS, and rate limiting.

## 13. Production deployment requirements

- Terminate TLS at the reverse proxy/load balancer so `Secure` cookies work over HTTPS.
- Replace `SESSION_SECRET` with a high-entropy secret from the hosting secret manager.
- Set explicit `WEB_ORIGIN` / `CORS_ORIGINS` (never `*`).
- Configure a real transactional email provider in `EmailModule` and set `EMAIL_FROM` to a verified domain.

## 14. Known limitations

- Production email transport is not yet wired (`UnconfiguredSmtpEmailAdapter` returns `accepted: false`).
- Rate limiting uses `@nestjs/throttler` default in-memory storage (single-instance); multi-instance production deployments should configure a shared Redis throttler storage.

## 15. Phase 2.5 security hardening updates

- **Duplicate registration timing equalization:** `AuthService.register()` executes dummy Argon2id verification via `getDummyHash()` when an existing email or phone is matched, matching the timing profile of new registrations.
- **Production email provider guard:** `loadEnv()` rejects `EMAIL_PROVIDER=test` and `EMAIL_PROVIDER=development` when `NODE_ENV=production`.
- **5xx error & log redaction:** `AllExceptionsFilter` always returns `"Internal server error"` to clients for `>= 500` responses (even for `HttpException` subclasses), and `redactSensitive()` masks `postgresql://` connection strings alongside secrets and `+254` Kenyan phone numbers.

## 15. Future Phase 2.3 and 2.4 responsibilities

- **Phase 2.3 (Implemented):** Protected route guards/capability decorators (`BUYER`, `VENDOR`, `SUPPORT`, `ADMIN`), resource ownership enforcement, and authenticated account profile/session endpoints. See `docs/authorization.md`.
- **Phase 2.4 (Implemented):** Password recovery (`PASSWORD_RESET` via `AccountToken`) and verification-email resend workflows. See `docs/account-recovery.md`.
