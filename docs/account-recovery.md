# ReVendo Account Recovery & Verification Resend (Phase 2.4)

## 1. Overview

Phase 2.4 implements password recovery and verification-email resend on top of the Phase 2.1–2.3 identity, session, email, and authorization foundation:

- `POST /api/v1/auth/password-reset/request`
- `POST /api/v1/auth/password-reset/complete`
- `POST /api/v1/auth/verification-email/resend`

All three endpoints are protected by `CsrfGuard`, global `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`), and endpoint-specific `ThrottlerGuard` limits.

## 2. Password-reset request flow

- **Endpoint:** `POST /api/v1/auth/password-reset/request` (`202 Accepted`)
- **Validation:** `PasswordResetRequestDto` / `PasswordResetRequestSchema` normalizes `email` via `normalizeEmail()` and rejects unknown fields.
- **Eligibility:** Only `UserStatus.ACTIVE` accounts are eligible for password recovery. Unknown emails, `PENDING_VERIFICATION`, `SUSPENDED`, and `DEACTIVATED` accounts receive the exact same `202 Accepted` response body:
  ```json
  { "message": "If an account with that email exists and is eligible, a password reset email has been sent." }
  ```
- **Token issuance & replacement:**
  - Generates a 256-bit CSPRNG token via `TokenHasherService.generateToken()`.
  - Stores only its SHA-256 hex digest in `AccountToken` with `purpose = AccountTokenPurpose.PASSWORD_RESET`.
  - Validity period is centralized in `PASSWORD_RESET_TTL_MINUTES` (default `30` minutes, bounds `5`–`1440`).
  - Inside `prisma.$transaction`, acquires a row lock (`SELECT id FROM "User" WHERE id = ... FOR UPDATE`), revokes any prior unconsumed/unrevoked `PASSWORD_RESET` tokens for the user (`revokedAt = now`), creates the new token, and writes `PASSWORD_RESET_REQUESTED` to `AuditLog`.
  - Unrelated `EMAIL_VERIFICATION` tokens are never revoked by password-reset requests.
- **Delivery:** Dispatches the reset link (`${WEB_ORIGIN}/reset-password?token=...`) via `EmailService.sendPasswordResetEmail()`. Raw tokens are never returned in HTTP responses or logged.

## 3. Password-reset completion flow

- **Endpoint:** `POST /api/v1/auth/password-reset/complete` (`200 OK`)
- **Validation:** `PasswordResetCompleteDto` / `PasswordResetCompleteRequestSchema` requires `token` (16–256 chars) and `password` (`PasswordSchema`: 10–128 chars), and rejects unknown/privileged fields (`userId`, `role`, `purpose`, etc.).
- **Token & account checks:**
  - Hashes the submitted token via `TokenHasherService.hashToken()`.
  - Rejects missing tokens, wrong-purpose tokens (`purpose !== PASSWORD_RESET`), revoked tokens (`revokedAt != null`), already-consumed tokens (`consumedAt != null`), expired tokens (`expiresAt <= now`), and ineligible accounts (`status !== ACTIVE`) with `400 Bad Request`.
- **Single-use & concurrency protection:**
  - Consumes the token inside `prisma.$transaction` using an atomic conditional `updateMany` guarded on `id`, `purpose = PASSWORD_RESET`, `consumedAt: null`, `revokedAt: null`, and `expiresAt > now`.
  - Under concurrent submissions of the same token, PostgreSQL row locking ensures at most one transaction achieves `count === 1`; all others roll back with `400 Bad Request`.
- **Password update & session revocation:**
  - Hashes the new password with Argon2id via `PasswordHasherService.hash()` and updates `User.passwordHash` (guarded on `status = ACTIVE`).
  - Revokes any other outstanding `PASSWORD_RESET` tokens for the user.
  - Revokes all active `Session` records for the user via `SessionService.revokeAllUserSessions(tx, userId, 'PASSWORD_RESET', now)`.
  - Writes `PASSWORD_RESET_SUCCEEDED` to `AuditLog` in the same transaction.
  - Does **not** silently create a new session; the user must authenticate again via `POST /api/v1/auth/login` with the new password.

## 4. Verification-email resend flow

- **Endpoint:** `POST /api/v1/auth/verification-email/resend` (`202 Accepted`)
- **Validation:** `VerificationEmailResendDto` / `VerificationEmailResendRequestSchema` normalizes `email` via `normalizeEmail()`.
- **Eligibility & enumeration protection:**
  - Only `UserStatus.PENDING_VERIFICATION` accounts receive a new token.
  - Unknown, already `ACTIVE`, `SUSPENDED`, and `DEACTIVATED` accounts receive the exact same `202 Accepted` response body:
    ```json
    { "message": "If the account is eligible for verification, a new verification email has been sent." }
    ```
  - `SUSPENDED` and `DEACTIVATED` accounts are never reactivated.
- **Token handling:**
  - Uses `AccountTokenPurpose.EMAIL_VERIFICATION` and `EMAIL_VERIFICATION_TTL_HOURS` (default `24` hours).
  - Inside `prisma.$transaction` with `FOR UPDATE` user row lock, revokes older unconsumed/unrevoked `EMAIL_VERIFICATION` tokens (`revokedAt = now`), stores the new SHA-256 `tokenHash`, and writes `VERIFICATION_EMAIL_RESEND_REQUESTED` to `AuditLog`.
  - The resent token works with the existing `POST /api/v1/auth/verify-email` endpoint; replaced tokens are rejected.

## 5. Account-enumeration & email-provider failure handling

- Public recovery endpoints never disclose whether an email exists, its lifecycle status, database errors, or email-provider delivery outcomes.
- When `EmailService` returns `accepted: false` (e.g., `DevelopmentEmailAdapter` or `UnconfiguredSmtpEmailAdapter`) or throws an exception:
  - Only `userId` and `provider` are logged (never raw tokens or full URLs).
  - For verification resend failures, `VERIFICATION_EMAIL_RESEND_FAILED` is recorded in `AuditLog`.
  - The HTTP endpoint still returns the generic `202 Accepted` response.

## 6. Rate limiting

Configured via `@Throttle` on `AuthController`:

- `POST /api/v1/auth/password-reset/request`: `3` requests per `60s`
- `POST /api/v1/auth/password-reset/complete`: `5` requests per `60s`
- `POST /api/v1/auth/verification-email/resend`: `3` requests per `60s`

Rate-limit (`429 Too Many Requests`) responses are enforced before business logic and do not reveal account existence.

## 7. Audit events

- `PASSWORD_RESET_REQUESTED`: Recorded inside the issuance transaction for eligible `ACTIVE` accounts.
- `PASSWORD_RESET_SUCCEEDED`: Recorded inside the completion transaction with `{ revokedSessionsCount }`.
- `PASSWORD_RESET_REJECTED`: Recorded outside the rolled-back transaction when a known `AccountToken` is rejected (e.g. `WRONG_PURPOSE`, `TOKEN_REVOKED`, `TOKEN_ALREADY_CONSUMED`, `TOKEN_EXPIRED`, `CONCURRENT_CONSUMPTION`, or ineligible user status).
- `VERIFICATION_EMAIL_RESEND_REQUESTED`: Recorded inside the resend transaction for eligible `PENDING_VERIFICATION` accounts.
- `VERIFICATION_EMAIL_RESEND_FAILED`: Recorded when email transport rejects or throws during verification resend.

Raw tokens, passwords, and session cookie values are never stored in `AuditLog`.

## 8. Security limitations & production requirements

- **In-memory rate limiting:** `@nestjs/throttler` currently uses single-instance in-memory storage. Multi-instance production deployments must configure a shared Redis-backed throttler storage (not implemented or verified in Phase 2.4).
- **Transactional email provider:** Production email delivery uses `UnconfiguredSmtpEmailAdapter` (`accepted: false`) until a real transactional email provider (e.g., Postmark, AWS SES, Resend, or authenticated SMTP) is wired in `EmailModule` and verified with SPF/DKIM/DMARC.
- **Frontend UI:** Password-recovery and verification-resend Next.js pages are excluded from Phase 2.4 and deferred to a subsequent frontend phase.
- **Consolidated acceptance:** See `docs/phase-2-acceptance.md` for Phase 2.5 end-to-end lifecycle verification and frontend integration contracts.
