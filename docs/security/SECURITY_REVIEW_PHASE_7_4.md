# ReVendo Application Security Review (Phase 7.4)

**Review Date:** 2027-01-02  
**Baseline Commit:** `df4a3c1940b0e2a068ae7457dedcbb5150c39388`  
**Scope:** Authentication, Sessions, CSRF, Authorization, API Controls, Media Uploads, Operational Endpoints, CI

## 1. Attack Surface Summary

### 1.1 Authentication & Sessions
- **Password Hashing:** Argon2 (`argon2` via `PasswordHasherService`).
- **Session Storage:** Opaque random tokens hashed via `TokenHasherService` and stored in PostgreSQL `Session` table; supports individual logout and admin `revoke-sessions` (`ADMIN_ACCOUNT_SESSIONS_REVOKED`).
- **Cookie Security:** `HttpOnly`, `SameSite=lax` (configurable; `none` requires `COOKIE_SECURE=true`), `Secure` enforced `true` in `NODE_ENV=production`.
- **CSRF Protection:** `CsrfGuard` validates `Origin`/`Referer` allow-list (`CsrfService.isAllowedOrigin`) and double-submit `revendo_csrf` cookie vs `X-CSRF-Token` header on state-changing routes.
- **Rate Limiting:** Global `ThrottlerGuard` (`120 req/min`) plus stricter per-route `@Throttle` on `/auth/register` (`5/min`), `/auth/login` (`10/min`), `/auth/password-reset/request` (`3/min`), `/media/upload-authorizations` (`30/min`), `/admin/accounts` (`20–60/min`), and `/payments/webhooks/mpesa` (`60/min`).

### 1.2 Authorization & Ownership
- **Default-Deny Guard:** `CapabilitiesGuard` denies any route lacking `@RequireCapabilities(...)` (`AUTHORIZATION_POLICY_MISSING`).
- **Granular Admin Scoping:** `@RequireAdminPermissions(...)` enforced for `SCOPED` admins; self-suspension and self-permission-granting blocked in `AdminAccountsService`.
- **Resource Ownership:** `OwnershipService` and service-layer `sellerProfileId` / `userId` checks isolate buyer orders, vendor shops, offers, media assets, returns, disputes, and settlements.

### 1.3 API & Input Security
- **Validation:** Global `ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true })` strips/rejects unknown fields (mass-assignment protection).
- **Payload Size Limits:** `256kb` default JSON, `64kb` for `/api/v1/payments/webhooks/mpesa`, `MEDIA_MAX_FILE_SIZE_BYTES` (`5MB` default) for `/api/v1/media/uploads`.
- **Security Headers & CORS:** `helmet()` enabled globally; `poweredByHeader: false` in Next.js; wildcard `*` CORS rejected in `env.ts`.
- **Error Envelope:** `AllExceptionsFilter` masks 5xx internal error details behind `Internal server error` + `correlationId`.

### 1.4 Upload & Media Security
- **Magic-Byte & Dimension Inspection (`apps/api/src/media/media-validation.ts`):** Validates JPEG/PNG/WebP magic bytes against declared MIME type, rejects HTML/SVG/script/executable payloads, checks min/max dimensions and pixel count, and computes SHA-256 checksum.
- **Path Traversal Prevention:** `sanitizeOriginalFilename()` strips paths for display only; `assertSafeProviderAssetId()` blocks `..`, `\`, and leading `/`.
- **Production Enforcement:** `MEDIA_STORAGE_PROVIDER=local` is blocked in `NODE_ENV=production` by `env.ts`; production requires Cloudinary credentials.

## 2. Findings Summary

No **Critical** findings were identified. One **High** operational/governance finding (legacy `UNSCOPED_LEGACY` admin accounts), two **Medium** findings (`trust proxy` missing in Express behind reverse proxy; in-memory `ThrottlerGuard` across multiple API replicas), and two **Low/Informational** findings were recorded in [SECURITY_REMEDIATION_REGISTER.md](./SECURITY_REMEDIATION_REGISTER.md).
