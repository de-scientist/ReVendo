# ReVendo Identity Architecture (Phase 2.1)

## 1. Existing identity architecture discovered (Phase 1 baseline)

The Phase 1 foundation (`prisma/schema.prisma`, migration `20251012000000_phase1_foundation`) already provided:

- `User`: `cuid()` `VARCHAR(30)` primary key, unique `email`, optional unique `phone`, `passwordHash`, `displayName`, `role` (`USER | ADMIN`), `emailVerifiedAt`, `phoneVerifiedAt`, and timestamps.
- `SellerProfile`: 1:1 relation to `User` (`userId` unique, `onDelete: Restrict`), `shopName`, `bio`, `status` (`PENDING | APPROVED | SUSPENDED`).
- `Session`: `userId` (`onDelete: Cascade`), `tokenHash` (unique), `ip`, `userAgent`, `expiresAt`, `revokedAt`, `createdAt`.
- `AuditLog` and `IdempotencyKey` infrastructure.
- `@revendo/contracts`: `KenyaPhoneSchema` and `normalizeKenyaPhone()` for Kenyan E.164 (`+254...`) normalization.
- `apps/api/src/common/logging/redact.util.ts`: `redactSensitive()` for stripping secrets/tokens/passwords and masking `+254...` numbers in logs.

Gaps identified in Phase 1:

- `User` lacked an explicit lifecycle `status` enum (`PENDING_VERIFICATION`, `ACTIVE`, `SUSPENDED`, `DEACTIVATED`) and lifecycle timestamps (`suspendedAt`, `deactivatedAt`, `lastLoginAt`).
- `UserRole` lacked `SUPPORT`.
- `Session` lacked `lastUsedAt` and `revokedReason`.
- No persistence model existed for single-use email verification or password recovery tokens (`AccountToken`).
- No `IdentityModule` or `PasswordHasherService` / `TokenHasherService` existed in `apps/api`, and no identity/capability contracts existed in `@revendo/contracts`.

## 2. Changes introduced in Phase 2.1

- **Prisma schema (`prisma/schema.prisma`) & forward-only migration (`20261227062500_phase2_1_identity_foundation`):**
  - Added `UserStatus` (`PENDING_VERIFICATION`, `ACTIVE`, `SUSPENDED`, `DEACTIVATED`).
  - Added `SUPPORT` to `UserRole` (`USER`, `SUPPORT`, `ADMIN`).
  - Added `status`, `suspendedAt`, `deactivatedAt`, `lastLoginAt`, and `[status, createdAt]` index to `User`.
  - Added `lastUsedAt`, `revokedReason`, and `[userId, revokedAt, expiresAt]` index to `Session`.
  - Added `AccountTokenPurpose` (`EMAIL_VERIFICATION`, `PASSWORD_RESET`) and `AccountToken` model.
- **Shared contracts (`packages/contracts`):**
  - Added `UserRoleSchema`, `UserStatusSchema`, `SellerStatusSchema`, `AccountCapabilitySchema`, `EmailSchema`, `normalizeEmail()`, `DisplayNameSchema`, `PasswordSchema`, and `PublicUserSchema`.
- **NestJS `IdentityModule` (`apps/api/src/identity/`):**
  - `PasswordHasherService` (Argon2id via `argon2`).
  - `TokenHasherService` (256-bit CSPRNG opaque tokens + SHA-256 hex digests).
  - `IdentityService` (`SAFE_USER_SELECT`, `resolveCapabilities()`, `toPublicUser()`, `findPublicById()`, `findPublicByEmail()`, and server-side-only `assignPrivilegedRole()`).

## 3. Account and capability model

ReVendo follows **one person, one account**:

- **Canonical identity (`User.id`):** Opaque `cuid()` primary key. Email and phone are unique normalized attributes, never the primary database key.
- **Account lifecycle (`User.status`):**
  - `PENDING_VERIFICATION` — default for newly registered accounts awaiting email verification.
  - `ACTIVE` — verified account in good standing.
  - `SUSPENDED` — restricted by support/admin (`suspendedAt` recorded).
  - `DEACTIVATED` — deactivated account (`deactivatedAt` recorded).
- **Resolved capabilities (`AccountCapability`):**
  - `BUYER` — granted to every `ACTIVE` account.
  - `VENDOR` — granted to an `ACTIVE` account with an `APPROVED` `SellerProfile`.
  - `SUPPORT` — granted to an `ACTIVE` account with `role = SUPPORT`.
  - `ADMIN` — granted to an `ACTIVE` account with `role = ADMIN`.
  - Inactive (`PENDING_VERIFICATION`, `SUSPENDED`, `DEACTIVATED`) accounts resolve `[]` active capabilities.

This allows a single person to hold multiple legitimate capabilities (e.g., `BUYER` + `VENDOR`, or `BUYER` + `SUPPORT`) without separate accounts or an overengineered RBAC/ABAC table graph.

## 4. Vendor-profile relationship

`SellerProfile` remains a separate 1:1 model (`SellerProfile.userId -> User.id`, `onDelete: Restrict`). Vendor business attributes (`shopName`, `bio`, `status`) live on `SellerProfile`, keeping personal identity distinct from vendor business state. Vendor capability is derived from `SellerProfile.status === APPROVED`, not from a public registration role choice.

## 5. Privileged-role assignment boundaries

- Public registration (Phase 2.2) will always create `UserRole.USER` and `UserStatus.PENDING_VERIFICATION`.
- `User.role` is never accepted from public registration or profile-update DTOs.
- `IdentityService.assignPrivilegedRole()` is a server-side-only method (not exposed on any HTTP controller in Phase 2.1) that requires an `ACTIVE` `ADMIN` actor and atomically updates `User.role` alongside an `AuditLog` (`USER_ROLE_ASSIGNED`) record inside `prisma.$transaction`.

## 6. Credential and session storage strategy

- **Passwords:** Hashed with **Argon2id** (`memoryCost: 19456`, `timeCost: 2`, `parallelism: 1`) via `PasswordHasherService`. Plaintext passwords are never stored or logged, and `SAFE_USER_SELECT` / `PublicUserSchema` exclude `passwordHash`.
- **Sessions:** Opaque 256-bit CSPRNG tokens generated via `TokenHasherService`; only their SHA-256 hex digests are stored in `Session.tokenHash`. `Session` tracks `expiresAt`, `lastUsedAt`, `revokedAt`, and `revokedReason`. Raw tokens are never logged.

## 7. Verification and recovery data strategy

`AccountToken` persists single-use tokens for `EMAIL_VERIFICATION` and `PASSWORD_RESET`:

- Only `tokenHash` (SHA-256 hex of a 256-bit CSPRNG token) is stored.
- `expiresAt` enforces bounded lifetime.
- `consumedAt` enforces single-use consumption.
- `revokedAt` invalidates superseded or cancelled tokens.

## 8. Migration details

- Migration: `prisma/migrations/20261227062500_phase2_1_identity_foundation/migration.sql`
- Forward-only DDL preserving all Phase 1 tables, columns, constraints, and records.

## 9. Security considerations

- **No credential leakage:** `SAFE_USER_SELECT` and `PublicUserSchema` omit `passwordHash` and internal security fields.
- **Timing & account-enumeration protections (guidance for Phases 2.2+):**
  - Login (Phase 2.2) must run a constant-cost Argon2id dummy verify when an email is not found so response timing does not leak account existence.
  - Registration, email verification resend, and password reset endpoints must return generic, non-enumerating responses regardless of whether an email exists.
  - Mutations authenticated by HTTP-only cookies must enforce CSRF protection and rate limiting.

## 10. Deferred work for Phases 2.2–2.6

- **Phase 2.2 (Implemented):** Registration (`POST /api/v1/auth/register`), email verification (`POST /api/v1/auth/verify-email`) with `EmailModule` abstraction, login (`POST /api/v1/auth/login`), logout (`POST /api/v1/auth/logout`), current user (`GET /api/v1/auth/me`), opaque hashed sessions, CSRF (`GET /api/v1/auth/csrf` + `CsrfGuard`), CORS, and rate limiting (`ThrottlerGuard`). See `docs/authentication.md`.
- **Phase 2.3 (Implemented):** Capability decorators/guards (`BUYER`, `VENDOR`, `SUPPORT`, `ADMIN`) and protected account endpoints (`docs/authorization.md`).
- **Phase 2.4 (Implemented):** Password recovery (`PASSWORD_RESET`) and verification resend workflows (`docs/account-recovery.md`).
- **Phase 2.5 (Implemented):** Security hardening and end-to-end identity acceptance (`docs/phase-2-acceptance.md`).
- **Phase 3+ (Deferred):** Vendor onboarding workflow, support/admin account-moderation endpoints, and Next.js auth UI.
