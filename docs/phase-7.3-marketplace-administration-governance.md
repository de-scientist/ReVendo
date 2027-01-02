# Phase 7.3 — Marketplace Administration, Governance & Platform Operations

## 1. Administrative Architecture

The ReVendo administrative portal (`/admin`) and backend API (`/api/v1/admin/*`) provide centralized marketplace governance across:

- **Overview**: `/admin` (`AdminDashboardController` -> `GET /admin/dashboard`)
- **Marketplace Governance**: Vendor applications, Vendors, Shops, Canonical Products, Offer Moderation, Media Moderation, Account Governance (`/admin/accounts`)
- **Transactions**: Order Oversight (`/admin/orders`), Fulfillment Oversight (`/admin/fulfillments`), Returns, Refunds & Disputes (`/admin/returns`)
- **Finance**: Payments & Reconciliation (`/admin/payments`), Finance & Settlements (`/admin/finance`)
- **Operations**: Queues & Workers (`/admin/operations`)
- **Security & Governance**: Administrative Permissions (`/admin/permissions`), Audit Log (`/admin/audit`)

All administrative routes require an authenticated `ACTIVE` user with `ADMIN` capability (`SessionAuthGuard` + `CapabilitiesGuard`), and all state-changing endpoints enforce `CsrfGuard`.

## 2. Dashboard Capabilities

`GET /admin/dashboard` aggregates live PostgreSQL counts and BigInt financial totals without fabricating revenue, profit, growth, or conversion metrics:

- **Platform Overview**: Active buyers, approved/suspended vendors, pending vendor applications, active/suspended shops, published/pending/draft offers, pending media, active orders, orders awaiting vendor action, open fulfillment exceptions, open returns & disputes, unread operational alerts, failed jobs, and dead-letter outbox events.
- **Financial Governance Overview**: Rendered only when the administrator holds `ADMIN_FINANCE_READ` (or `UNSCOPED_LEGACY`). Clearly distinguishes GMV, Captured Payments, Marketplace Commission, Vendor Payable, Settled Amounts, and Outstanding Payout Instructions, alongside `PAYMENTS_LIVE_ENABLED`, `REFUNDS_LIVE_ENABLED`, and `PAYOUTS_LIVE_ENABLED` flags.
- **Administrative Action Center**: Prioritized queue counts with direct links to each remediation workflow.

## 3. Vendor & Shop Governance

- Reuses `AdminVendorsController` (`/admin/vendors`, `/admin/vendors/applications`) and `AdminShopsController` (`/admin/shops`).
- Enforces `VendorApplicationStatus` (`DRAFT`, `PENDING_REVIEW`, `APPROVED`, `REJECTED`, `SUSPENDED`, `WITHDRAWN`) and `ShopStatus` (`DRAFT`, `ACTIVE`, `SUSPENDED`, `CLOSED`) transitions server-side with `AuditLog` entries.

## 4. Catalogue Moderation

- Preserves strict separation between **Canonical Product** (`/admin/products`, `AdminProductsController`) and **Vendor Offer** (`/admin/offers`, `AdminOffersController`) plus **Media** (`/admin/media`, `AdminMediaController`).
- Moderation actions never mutate historical `OrderItem` prices or `OrderCommissionSnapshot` records.

## 5. Account Administration

- `AdminAccountsController` (`/api/v1/admin/accounts`) & `/admin/accounts`:
  - Paginated search/filtering by `role`, `status`, and query (`email`/`displayName`).
  - Safe detail inspection omitting `passwordHash`, `tokenHash`, and all secrets.
  - Audited `suspend`, `reactivate`, and `revoke-sessions` actions (`CsrfGuard` protected).
  - Self-suspension and self-permission-modification are blocked (`403 Forbidden`).

## 6. Order & Fulfillment Oversight

- `AdminOrdersController` (`/api/v1/admin/orders`) & `/admin/orders`:
  - Inspects `CheckoutGroup`s while preserving separate per-vendor `VendorOrder` boundaries.
  - Displays historical `OrderItem` price & `OrderCommissionSnapshot` (`rateBps`, `commissionMinor`), `InventoryReservation` states, and `CheckoutGroupStatusHistory`.
- `AdminFulfillmentController` (`/api/v1/admin/fulfillments`) oversees delivery/pickup states and exception resolution.

## 7. Returns, Refunds & Dispute Supervision

- Reuses Phase 6.7 `AdminReturnsController`, `AdminRefundsController`, `AdminDisputesController`, and `AdminInventoryRestockController`.
- Preserves separation between return request, receipt, inspection, restock authorization, refund authorization, and simulated execution.

## 8. Financial Governance & Accounting Review Boundary

- Reuses Phase 6.8 `AdminFinanceController` and `AdminPaymentsController`.
- Live financial operations remain strictly disabled:
  - `PAYMENTS_LIVE_ENABLED=false`
  - `REFUNDS_LIVE_ENABLED=false`
  - `PAYOUTS_LIVE_ENABLED=false`
- **Outstanding Accounting Dependency**: Historical payment capture posting mappings remain subject to independent accounting validation prior to any production financial activation.

## 9. Granular Administrative Permissions & Permission Matrix

Introduced via migration `20261231120000_phase7_3_granular_admin_permissions`:
- `User.adminPermissionScope`: `UNSCOPED_LEGACY` (default for backward compatibility with existing bootstrap/test `ADMIN` accounts) vs `SCOPED` (strict least-privilege enforcement).
- `AdminPermissionGrant`: per-user permission grants with `grantedById` and audit `note`.

| Permission | Scope | Enforced Controllers / Handlers |
|---|---|---|
| `ADMIN_PLATFORM_READ` | Dashboard overview | `AdminDashboardController.getSummary` |
| `ADMIN_PLATFORM_MANAGE` | Platform-level settings | Reserved for platform-wide configuration |
| `ADMIN_VENDOR_READ` | Read vendors, apps, shops | `AdminVendorsController` (GET), `AdminShopsController` (GET) |
| `ADMIN_VENDOR_REVIEW` | Reject vendor applications | `AdminVendorsController.rejectApplication` |
| `ADMIN_VENDOR_APPROVE` | Approve vendor applications | `AdminVendorsController.approveApplication` |
| `ADMIN_VENDOR_SUSPEND` | Suspend/reinstate vendors & shops | `AdminVendorsController` (suspend/reinstate), `AdminShopsController` (suspend/reactivate) |
| `ADMIN_CATALOGUE_READ` | Read products, brands, categories, offers, media | `AdminProductsController`, `AdminBrandsController`, `AdminCategoriesController`, `AdminOffersController`, `AdminMediaController` (GET) |
| `ADMIN_CATALOGUE_MODERATE` | Mutate/moderate catalogue & media | `AdminProductsController`, `AdminBrandsController`, `AdminCategoriesController`, `AdminOffersController`, `AdminMediaController` (POST/PATCH/DELETE) |
| `ADMIN_ACCOUNT_READ` | Read user accounts & session metadata | `AdminAccountsController` (GET) |
| `ADMIN_ACCOUNT_MANAGE` | Suspend/reactivate/revoke sessions | `AdminAccountsController` (suspend, reactivate, revoke-sessions) |
| `ADMIN_ORDER_READ` | Read CheckoutGroups & VendorOrders | `AdminOrdersController` (GET) |
| `ADMIN_ORDER_INTERVENE` | Exceptional order intervention | Reserved for explicit audited order interventions |
| `ADMIN_FULFILLMENT_READ` | Read fulfillments & exceptions | `AdminFulfillmentController` (GET) |
| `ADMIN_FULFILLMENT_MANAGE` | Resolve fulfillment exceptions | `AdminFulfillmentController.resolveException` |
| `ADMIN_RETURN_READ` | Read returns & evidence | `AdminReturnsController` (GET) |
| `ADMIN_RETURN_REVIEW` | Resolve returns & authorize restock | `AdminReturnsController.resolveReturn`, `AdminInventoryRestockController.authorizeRestock` |
| `ADMIN_DISPUTE_READ` | Read disputes | `AdminDisputesController` (GET) |
| `ADMIN_DISPUTE_RESOLVE` | Escalate, resolve, submit evidence | `AdminDisputesController` (POST) |
| `ADMIN_FINANCE_READ` | Read ledger, reconciliations, settlements, payments, refunds | `AdminFinanceController` (GET), `AdminPaymentsController` (GET), `AdminRefundsController` (GET) |
| `ADMIN_FINANCE_PREPARE` | Calculate settlements, create holds/accounts/refund requests | `AdminFinanceController` (calculateSettlement, createHold, createAccount), `AdminRefundsController.createRefund` |
| `ADMIN_FINANCE_APPROVE` | Approve/reject/hold settlements, simulate payout, authorize/approve refunds, reverse journals | `AdminFinanceController` (approve/reject/hold/simulatePayout, releaseHold, reverseJournal, deleteAccount), `AdminRefundsController` (approve/reject/authorize/simulate) |
| `ADMIN_FINANCE_RECONCILE` | Scan & resolve reconciliations | `AdminFinanceController` (scan/resolve), `AdminPaymentsController` (resolve/verify-bank/query/paybill), `AdminRefundsController.processCallback` |
| `ADMIN_OPERATIONS_READ` | Read operational health, outbox, jobs, alerts | `AdminOperationsController` (GET) |
| `ADMIN_OPERATIONS_MANAGE` | Requeue outbox, retry jobs, ack alerts, trigger reconciliations | `AdminOperationsController` (POST) |
| `ADMIN_AUDIT_READ` | Read immutable audit logs | `AdminAuditController.listAuditLogs` |
| `ADMIN_PERMISSION_MANAGE` | Manage `SCOPED` admin permissions | `AdminAccountsController.updatePermissions` |

### Maker/Checker Controls
- `ADMIN_FINANCE_PREPARE` and `ADMIN_FINANCE_APPROVE` are separate permissions.
- `SettlementService.approveSettlement` independently enforces `approvedById !== createdById` (self-approval blocked regardless of permission scope) and requires an approval note.
- Administrators cannot modify their own permissions (`targetUserId === actorId` blocked).

## 10. Operational Monitoring & Environment Requirements

- Reuses `AdminOperationsController` (`outbox-dispatch`, `notifications`, `payment-reconciliation`, `refund-reconciliation`, `settlement-reconciliation`, `fulfillment-monitoring`, `return-monitoring`, `dispute-monitoring`, `operational-alerts`).
- **Windows Dev Redis Limitation**: Local Redis (`127.0.0.1:6379`) is not running in the Windows development environment; `/admin/operations` surfaces queue/Redis unavailability explicitly rather than reporting healthy.

## 11. Audit Architecture

- `AuditLog` and `FinancialAuditLog` are append-only; no deletion or edit endpoints exist.
- `AdminAuditController` supports filtering by `entityType`, `action`, `actorId`, `fromDate`, and `toDate`.

## 12. Testing Commands

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
npm run test:integration
npx playwright test e2e/phase7-3-admin-governance.spec.ts
npm run test:e2e --workspace @revendo/web
```

## 13. Outstanding Owner Decisions & Future Operational Work

1. **Legacy Admin Migration**: Migrate existing `UNSCOPED_LEGACY` `ADMIN` accounts to explicit `SCOPED` least-privilege roles prior to production launch.
2. **Accounting Validation**: Complete independent accounting sign-off on payment capture journal mappings before enabling live payments/payouts.
3. **Production Redis**: Provision managed Redis for BullMQ workers before enabling background SLA/reconciliation automation in production.

## 14. Phase 7.3-R Release Closure & Runtime Verification

### 14.1 Runtime & Workspace Configuration
- **Node / npm**: Verified on `v24.21.0` / `npm 11.19.0` (repository `engines`: `node >=22.0.0`, CI `node-version: 22`).
- **Root Cause & Fix**: `@revendo/contracts` previously pointed `"main"` to `./src/index.ts` with no `"build"` script, causing `node dist/main.js` to fail with `ERR_MODULE_NOT_FOUND` on extensionless TypeScript imports under Node 24; `tsx watch` (`esbuild`) also omitted `emitDecoratorMetadata` required by `OutboxService`.
- **Resolution**:
  - Added `"build": "tsc -p tsconfig.json"`, `"main": "./dist/index.js"`, `"types": "./src/index.ts"`, and `"exports"` to `packages/contracts/package.json`.
  - Ordered root `npm run build` to build `@revendo/contracts` before `@revendo/api` and `@revendo/web`.
  - Added `@revendo/contracts` source `moduleNameMapper` / `resolve.alias` in Jest and Vitest configs so unit/integration tests work pre-build in CI.
- **Supported Local Startup**:
  - Build: `npm run build`
  - API (compiled `tsc` output with `emitDecoratorMetadata: true`): `node --env-file=.env apps/api/dist/main.js` (listens on `0.0.0.0:3001`)
  - Frontend: `npm run start --workspace @revendo/web` (listens on `http://localhost:3000`)

### 14.2 Infrastructure & Readiness
- **PostgreSQL**: Verified on `127.0.0.1:5432` (`revendo_phase13_test`); all 19 Prisma migrations applied and up to date (`20261231120000_phase7_3_granular_admin_permissions` verified).
- **Redis & BullMQ**: Verified WSL2 `Ubuntu-24.04` Redis 7.0.15 bound to `127.0.0.1:6379` / `[::1]:6379` (note: WSL2 auto-terminates when no foreground WSL process is running, so a keepalive WSL session is required during local Windows runs).
- **API Readiness (`/api/v1/health/ready`)**: `application: "ok"`, `database: "ok"`, `redis: "ok"`, `queues: "ok"`.
- **Live Financial Flags**: `PAYMENTS_LIVE_ENABLED=false`, `REFUNDS_LIVE_ENABLED=false`, `PAYOUTS_LIVE_ENABLED=false` maintained throughout.

### 14.3 Verification Results
- `npm run typecheck`: Passed (`@revendo/api`, `@revendo/web`, `@revendo/contracts`).
- `npm run lint`: Passed (`@revendo/api`, `@revendo/web`, `@revendo/contracts`).
- `npm run test`: Passed — `@revendo/api` (31 suites, 177 tests), `@revendo/web` (21 files, 45 tests), `@revendo/contracts` (11 suites, 105 tests).
- `npm run test:integration`: Passed — 22 suites, 87 tests (including `phase6-9r-redis-bullmq.integration.spec.ts` covering all 9 queues, retries, backoff, dead-letter, outage/recovery, and `authorization`, `finance`, `payments`, `orders`, `returns-refunds-disputes`).
- **Phase 7.3 Playwright (`e2e/phase7-3-admin-governance.spec.ts`)**: 3/3 passed (Journeys A–J, Journey K security/authorization, Journey L responsive/a11y across `390x844`, `375x812`, `768x1024`, `1366x768`, `1440x900`).
- **Full E2E Suite (`npm run test:e2e --workspace @revendo/web`)**: 25/25 unique specs verified passing (22/25 in single back-to-back run due to `POST /auth/login` `ThrottlerGuard` 10/60s per-IP limit on `127.0.0.1`; the 3 rate-limit-affected specs passed 100% upon re-run after throttle window reset).
- **E2E Fixes Applied**:
  - `apps/web/e2e/phase6-orders.spec.ts`: Updated stale `/vendor/orders` heading assertion from `Vendor Orders (Read-Only)` to `Vendor Orders & Fulfillment` (matching Phase 7.2 UI).
  - `apps/web/e2e/phase7-3-admin-governance.spec.ts`: Updated `apiLogin` helper to fetch `/api/v1/auth/csrf` and pass `x-csrf-token` when re-authenticating on an existing `APIRequestContext`.

### 14.4 Production Prerequisites (Unchanged)
- Local verification does not constitute production deployment verification.
- Independent accounting sign-off on Phase 6.8 payment capture journal mappings, controlled migration of `UNSCOPED_LEGACY` admins to `SCOPED` permissions, and external payment/email provider approvals remain separate pre-production gates.
