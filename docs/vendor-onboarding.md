# Vendor Onboarding & Approval (Phase 3.1)

> **Scope & Readiness Note:** Phase 3.1 implements the vendor application and administrative approval lifecycle on top of ReVendo's Phase 2 identity, session, CSRF, capability authorization, and audit infrastructure. Vendor shop management (Phase 3.2), canonical products (Phase 3.3), and vendor offers (Phase 3.4) follow in subsequent subphases.

---

## 1. Domain Model & Separation of Concerns

ReVendo separates **application workflow state** (`VendorApplication`) from **vendor account capability state** (`SellerProfile`):

| Entity | Enum / Field | Purpose |
| --- | --- | --- |
| `VendorApplication` | `VendorApplicationStatus` (`DRAFT`, `PENDING_REVIEW`, `APPROVED`, `REJECTED`, `SUSPENDED`, `WITHDRAWN`) | Tracks the onboarding submission, review metadata, rejection/suspension/withdrawal reasons, and supporting document references. |
| `SellerProfile` | `SellerStatus` (`PENDING`, `APPROVED`, `SUSPENDED`) | Authoritative vendor account record read by `IdentityService.resolveCapabilities()` to grant or withhold the `VENDOR` capability. |

- An ordinary `ACTIVE` user (`BUYER` capability) applies using their existing account — no separate vendor user account is created.
- Applicant contact details (`id`, `displayName`, `email`, `phone`) are sourced directly from `User` rather than duplicated as mutable client-supplied fields.
- Business registration numbers (`businessRegistrationNumber`) and supporting document references (`supportingDocuments`) are optional in Phase 3.1.

---

## 2. State Machine & Authorized Actors

| Current State | Action | Authorized Actor | Resulting State | Side Effects |
| --- | --- | --- | --- | --- |
| *(none)* or `REJECTED` / `WITHDRAWN` | Create (`POST /vendors/applications`) | Applicant (`BUYER`) | `DRAFT` | Writes `AuditLog` (`VENDOR_APPLICATION_CREATED` / `VENDOR_APPLICATION_RECREATED`). |
| `DRAFT` or `REJECTED` | Update (`PATCH /vendors/me/application`) | Applicant (`BUYER`) | Unchanged | Ownership-scoped update; writes `AuditLog` (`VENDOR_APPLICATION_UPDATED`). |
| `DRAFT` or `REJECTED` | Submit / Reapply (`POST /vendors/me/application/submit`) | Applicant (`BUYER`) | `PENDING_REVIEW` | Clears prior `rejectionReason`; sets `submittedAt`; writes `AuditLog`. |
| `PENDING_REVIEW` | Approve (`POST /admin/vendors/applications/:applicationId/approve`) | `ADMIN` (not applicant) | `APPROVED` | Atomic `updateMany` from `PENDING_REVIEW`; upserts `SellerProfile` to `APPROVED` (grants `VENDOR` capability); writes `AuditLog`. |
| `PENDING_REVIEW` | Reject (`POST /admin/vendors/applications/:applicationId/reject`) | `ADMIN` (not applicant) | `REJECTED` | Records `rejectionReason`; writes `AuditLog`. |
| `APPROVED` | Suspend (`POST /admin/vendors/:vendorId/suspend`) | `ADMIN` (not vendor owner) | `SUSPENDED` | Atomically sets `SellerProfile.status = SUSPENDED` (removes `VENDOR` capability), updates `VendorApplication.status = SUSPENDED`, and suspends any `DRAFT`/`ACTIVE` `Shop`; writes `AuditLog`. |
| `SUSPENDED` | Reinstate (`POST /admin/vendors/:vendorId/reinstate`) | `ADMIN` (not vendor owner) | `APPROVED` | Atomically sets `SellerProfile.status = APPROVED` (restores `VENDOR` capability) and `VendorApplication.status = APPROVED`; `SUSPENDED` shops remain `SUSPENDED` until explicit admin reactivation (`docs/vendor-shops.md`); writes `AuditLog` (`VENDOR_REINSTATED`). |
| `DRAFT`, `PENDING_REVIEW`, `APPROVED` | Withdraw (`POST /vendors/me/application/withdraw`) | Applicant / Vendor (`BUYER`) | `WITHDRAWN` | If `APPROVED`, sets `SellerProfile.status = SUSPENDED` (removes `VENDOR` capability); writes `AuditLog`. |

### Concurrency & Security Guarantees

- **Self-approval prevention:** `approveApplicationAdmin` and `rejectApplicationAdmin` reject requests where `application.userId === actorId` (`403 Forbidden`). `suspendVendorAdmin` similarly blocks self-suspension.
- **Atomic transitions:** State transitions use conditional `updateMany` (`where: { id, status: EXPECTED }`) inside `prisma.$transaction(...)` so concurrent approval/rejection requests cannot produce inconsistent states (`409 Conflict`).
- **Duplicate protection:** A user with an existing `DRAFT`, `PENDING_REVIEW`, `APPROVED`, or `SUSPENDED` application receives `409 Conflict` on `POST /vendors/applications`.
- **Capability freshness:** `SessionAuthGuard` recomputes `capabilities` from PostgreSQL on every request. Approval grants `VENDOR` immediately; suspension or withdrawal revokes `VENDOR` immediately.

---

## 3. API Endpoints (`/api/v1`)

### Applicant / Vendor Endpoints (`@RequireCapabilities('BUYER')`)

| Method & Path | Guards | Request Contract | Response Contract |
| --- | --- | --- | --- |
| `POST /api/v1/vendors/applications` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | `CreateVendorApplicationRequestSchema` | `VendorApplicationResponseSchema` (`201`) |
| `GET /api/v1/vendors/me/application` | `SessionAuthGuard`, `CapabilitiesGuard` | — | `VendorApplicationResponseSchema` (`200`) |
| `PATCH /api/v1/vendors/me/application` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | `UpdateVendorApplicationRequestSchema` | `VendorApplicationResponseSchema` (`200`) |
| `POST /api/v1/vendors/me/application/submit` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | — | `VendorApplicationResponseSchema` (`200`) |
| `POST /api/v1/vendors/me/application/withdraw` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | `WithdrawVendorApplicationRequestSchema` | `VendorApplicationResponseSchema` (`200`) |

### Administrative Endpoints (`@RequireCapabilities('ADMIN')`)

| Method & Path | Guards | Request / Query Contract | Response Contract |
| --- | --- | --- | --- |
| `GET /api/v1/admin/vendors/applications` | `SessionAuthGuard`, `CapabilitiesGuard` | `AdminListVendorApplicationsQuerySchema` | `AdminVendorApplicationListResponseSchema` (`200`) |
| `GET /api/v1/admin/vendors/applications/:applicationId` | `SessionAuthGuard`, `CapabilitiesGuard` | — | `VendorApplicationResponseSchema` (`200`) |
| `POST /api/v1/admin/vendors/applications/:applicationId/approve` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | — | `VendorApplicationResponseSchema` (`200`) |
| `POST /api/v1/admin/vendors/applications/:applicationId/reject` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | `RejectVendorApplicationRequestSchema` | `VendorApplicationResponseSchema` (`200`) |
| `POST /api/v1/admin/vendors/:vendorId/suspend` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | `SuspendVendorRequestSchema` | `SellerProfileSummarySchema` (`200`) |
| `POST /api/v1/admin/vendors/:vendorId/reinstate` | `CsrfGuard`, `SessionAuthGuard`, `CapabilitiesGuard` | `ReinstateVendorRequestSchema` | `SellerProfileSummarySchema` (`200`) |

---

## 4. Legal & Compliance Items Requiring Human Review

- **Business Registration & KRA PIN Policy (Kenya):** Phase 3.1 treats `businessRegistrationNumber` and `supportingDocuments` as optional so sole-proprietor IT traders are not blocked. JB Mercantile legal/compliance must confirm whether specific turnover thresholds, KRA PIN collection, or Certificate of Registration / Business Permit verification are required prior to payout enablement (Phase 5+).
- **Data Protection Act (Kenya, 2019):** Supporting document references (`supportingDocuments`) must not store sensitive national ID numbers or unredacted personal documents in plain metadata; dedicated document upload/access policies should be reviewed before collecting KYC files.
- **Suspension & Withdrawal Notice Periods:** Legal/operations should define whether vendor suspension or voluntary withdrawal requires a cooling-off period or open-order settlement gate once orders/escrow are introduced in Phase 4+.
