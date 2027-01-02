# ReVendo Administrator Role Matrix (Least-Privilege)

**Phase:** 7.4 — Production Readiness & Operational Hardening  
**Source of Truth:** `packages/contracts/src/admin.ts` (`ADMIN_PERMISSIONS`, 26 granular permissions)

## 1. Proposed Least-Privilege Roles

ReVendo enforces `AdminPermissionScope = SCOPED` with explicit `AdminPermissionGrant` records. No production administrator should remain `UNSCOPED_LEGACY`, and no single operational role should hold both `ADMIN_FINANCE_PREPARE` and `ADMIN_FINANCE_APPROVE` (preserving maker/checker separation).

| Role Profile | Intended Personnel | Assigned Permissions | Explicitly Excluded |
| --- | --- | --- | --- |
| **Platform Read-Only Auditor** | Compliance / External Audit / Support Observer | `ADMIN_PLATFORM_READ`, `ADMIN_VENDOR_READ`, `ADMIN_CATALOGUE_READ`, `ADMIN_ACCOUNT_READ`, `ADMIN_ORDER_READ`, `ADMIN_FULFILLMENT_READ`, `ADMIN_RETURN_READ`, `ADMIN_DISPUTE_READ`, `ADMIN_FINANCE_READ`, `ADMIN_OPERATIONS_READ`, `ADMIN_AUDIT_READ` | All `*_MANAGE`, `*_APPROVE`, `*_RESOLVE`, `*_MODERATE`, `*_INTERVENE`, `ADMIN_PERMISSION_MANAGE` |
| **Marketplace & Vendor Governance** | Vendor Onboarding & Trust/Safety Team | `ADMIN_PLATFORM_READ`, `ADMIN_VENDOR_READ`, `ADMIN_VENDOR_REVIEW`, `ADMIN_VENDOR_APPROVE`, `ADMIN_VENDOR_SUSPEND`, `ADMIN_CATALOGUE_READ`, `ADMIN_CATALOGUE_MODERATE`, `ADMIN_ACCOUNT_READ`, `ADMIN_ACCOUNT_MANAGE` | All `ADMIN_FINANCE_*`, `ADMIN_PERMISSION_MANAGE`, `ADMIN_OPERATIONS_MANAGE` |
| **Order, Fulfillment & Dispute Ops** | Customer & Vendor Operations Team | `ADMIN_ORDER_READ`, `ADMIN_ORDER_INTERVENE`, `ADMIN_FULFILLMENT_READ`, `ADMIN_FULFILLMENT_MANAGE`, `ADMIN_RETURN_READ`, `ADMIN_RETURN_REVIEW`, `ADMIN_DISPUTE_READ`, `ADMIN_DISPUTE_RESOLVE` | `ADMIN_FINANCE_APPROVE`, `ADMIN_PERMISSION_MANAGE`, `ADMIN_ACCOUNT_MANAGE` |
| **Finance Preparer (Maker)** | Finance Analyst / Accountant | `ADMIN_FINANCE_READ`, `ADMIN_FINANCE_PREPARE`, `ADMIN_FINANCE_RECONCILE`, `ADMIN_ORDER_READ`, `ADMIN_RETURN_READ` | `ADMIN_FINANCE_APPROVE`, `ADMIN_PERMISSION_MANAGE`, `ADMIN_ACCOUNT_MANAGE` |
| **Finance Approver (Checker)** | Finance Controller / Owner | `ADMIN_FINANCE_READ`, `ADMIN_FINANCE_APPROVE`, `ADMIN_AUDIT_READ` | `ADMIN_FINANCE_PREPARE` (maker/checker separation), `ADMIN_PERMISSION_MANAGE` |
| **Platform Reliability / SRE** | Operations Engineering | `ADMIN_OPERATIONS_READ`, `ADMIN_OPERATIONS_MANAGE`, `ADMIN_PLATFORM_READ`, `ADMIN_AUDIT_READ` | `ADMIN_FINANCE_APPROVE`, `ADMIN_ACCOUNT_MANAGE`, `ADMIN_PERMISSION_MANAGE` |
| **Security & Access Governance** | Designated Security Officer | `ADMIN_ACCOUNT_READ`, `ADMIN_PERMISSION_MANAGE`, `ADMIN_AUDIT_READ` | `ADMIN_FINANCE_PREPARE`, `ADMIN_FINANCE_APPROVE` |
