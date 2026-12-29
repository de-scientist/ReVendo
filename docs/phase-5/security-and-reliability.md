# Phase 5 — Security & Reliability Architecture

This document extends ReVendo's existing security baseline (`docs/security.md`, `SessionAuthGuard`, `CsrfGuard`, `CapabilitiesGuard`, `OwnershipService`, `AuditLog`, `IdempotencyKey`) to transactional commerce.

---

## 1. Authentication, Authorization & Ownership
- **Guard Pipeline:** Every authenticated transactional endpoint enforces:
  `ThrottlerGuard` -> `CsrfGuard` (for cookie-authenticated mutations) -> `SessionAuthGuard` -> `CapabilitiesGuard` -> `OwnershipService`.
- **Ownership Rules:**
  - **Buyer:** Can only read/mutate their own `Cart`, `CheckoutGroup`, `VendorOrder`, `Dispute`, `ReturnRequest`.
  - **Vendor:** Can only read/fulfil `VendorOrder`s where `vendorOrder.sellerProfileId === auth.user.sellerProfileId`, and verify `CollectionVerification` for their own `Shop`.
  - **Admin:** Explicit administrative capabilities (`ADMIN_ORDERS_READ`, `ADMIN_PAYMENTS_VERIFY`, `ADMIN_COMMISSION_MANAGE`, `ADMIN_SETTLEMENTS_MANAGE`, `ADMIN_DISPUTES_RESOLVE`). Self-approval of own vendor/payout actions is blocked.

---

## 2. Idempotency & Replay Protection
- **API Mutations:** `POST /checkout`, `POST /payments/intents/:id/attempts`, `POST /admin/settlements`, `POST /refunds` require an `Idempotency-Key` header persisted in `IdempotencyKey` (`key`, `ownerType`, `ownerId`, `statusCode`, `response`, `expiresAt`).
- **Ledger Double-Posting:** `LedgerTransaction.sourceKey` (`UNIQUE`) guarantees at-most-once accounting impact.
- **Webhook Replay Protection:**
  - Verify provider signature/HMAC and timestamp tolerance (where supported) or IP allowlist + mTLS + active `queryTransaction` corroboration.
  - Deduplicate via `@@unique([provider, providerEventId])` on `PaymentEvent`.

---

## 3. Database Transaction Safety & Concurrency
- **PostgreSQL Source of Truth:** All durable state lives in PostgreSQL. Redis is **never** the sole source of truth for orders, stock, payments, or balances.
- **Locking Order:** Multi-offer inventory locks (`SELECT ... FOR UPDATE`) always acquire `ProductOffer` locks in ascending `offerId` order to prevent deadlocks.
- **No External I/O in Transactions:** Daraja HTTP calls, bank APIs, and emails never execute inside `prisma.$transaction`.

---

## 4. Background Jobs, Retries & Dead-Letter Handling (BullMQ + Redis)
| Queue | Job | Retry Policy | DLQ / Alerting |
|---|---|---|---|
| `inventory` | `reservation.expire` (cron 60s) | 3 attempts, exp backoff | Alert ops on repeated failure |
| `payments` | `payment-event.process` | 5 attempts, exp backoff | Move to `payments-dlq`; admin alert |
| `payments` | `payment.reconcile-pending` (cron 2m) | 3 attempts | Flag `RECONCILIATION_REQUIRED` |
| `settlements` | `settlement.release-holds` (cron 1h) | 3 attempts | Idempotent via `sourceKey` |
| `notifications` | `order.email` / `collection.code` | 5 attempts | Log failure; never block order state |

---

## 5. PII Minimization, Error Sanitization & Observability
- **PII Minimization:** Store only necessary delivery address fields in `OrderAddressSnapshot`; mask M-Pesa phone numbers (`+2547****1234`) and bank account numbers in vendor/admin views where full numbers are not operationally required.
- **Credential Hygiene:** Never store Daraja consumer secrets, passkeys, raw webhook secrets, or raw collection codes in `AuditLog` or `PaymentEvent` error logs.
- **Error Sanitization:** Use existing `sanitizeDatabaseError()` and `redactSensitive()` utilities; return generic sanitized error messages to clients with a `correlationId`.
- **Observability:** Structured JSON logs with `correlationId`, `checkoutGroupId`, `vendorOrderId`, `paymentIntentId`, and `ledgerTransactionId` (never PII or secrets).
