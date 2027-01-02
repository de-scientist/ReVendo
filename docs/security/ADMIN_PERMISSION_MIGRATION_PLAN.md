# ReVendo Administrator Permission Migration Plan

**Phase:** 7.4 — Production Readiness & Operational Hardening  
**Related Implementation:** `AdminPermissionScope` (`UNSCOPED_LEGACY` -> `SCOPED`), `AdminPermissionGrant`, `CapabilitiesGuard`, `AdminAccountsService.updateAdminPermissions`, `scripts/admin-permission-audit.mjs`

## 1. Migration Objective

Transition all existing `ADMIN` accounts from `UNSCOPED_LEGACY` (which bypasses `@RequireAdminPermissions`) to `SCOPED` with explicit, least-privilege `AdminPermissionGrant` assignments before production launch.

## 2. Step-by-Step Controlled Transition

1. **Inventory Legacy Admins (Read-Only):**
   Run `node scripts/admin-permission-audit.mjs` against the target non-production/staging database to list every `ADMIN` account, its `adminPermissionScope`, and current grants.
2. **Map Each Account to a Least-Privilege Role:**
   Assign each administrator one of the profiles in [ADMIN_ROLE_MATRIX.md](./ADMIN_ROLE_MATRIX.md). Never assign all 26 permissions as a shortcut, and never assign both `ADMIN_FINANCE_PREPARE` and `ADMIN_FINANCE_APPROVE` to the same user.
3. **Dry-Run Verification:**
   Prepare a JSON migration plan and run `node scripts/admin-permission-audit.mjs --plan <plan.json>` (defaults to dry-run; displays intended transitions without modifying data).
4. **Independent Execution & Audit Evidence:**
   Apply via `POST /api/v1/admin/accounts/:userId/permissions` (by a separate authorized administrator with `ADMIN_PERMISSION_MANAGE`; `AdminAccountsService` blocks self-granting `actorId === targetUserId`). Every change writes an `AuditLog` entry (`ADMIN_PERMISSIONS_UPDATED`) recording `before` and `after` scopes, permissions, `actorId`, and `reason`.
5. **Immediate Session Consistency:**
   `SessionService.validateSession()` loads `adminPermissionScope` and `adminPermissionGrants` from PostgreSQL on every request, so revocations and scope transitions take effect immediately without waiting for session expiry.
6. **Independent Verification:**
   Verify zero `UNSCOPED_LEGACY` accounts remain and test representative `SCOPED` accounts against restricted endpoints.

## 3. Rollback / Recovery Without Privilege Escalation

- **Do not** revert an entire administrator population back to `UNSCOPED_LEGACY`.
- If a `SCOPED` administrator lacks a required permission for a legitimate task, grant only the specific missing `AdminPermission` via `POST /api/v1/admin/accounts/:userId/permissions` with an audit note, after independent approval.
- If an account is compromised or misused, immediately suspend the account and revoke all active sessions (`POST /api/v1/admin/accounts/:userId/suspend` and `/revoke-sessions`).
