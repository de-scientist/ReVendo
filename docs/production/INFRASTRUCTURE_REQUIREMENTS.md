# ReVendo Infrastructure Requirements

**Phase:** 7.4 — Production Readiness & Operational Hardening  
**Scope:** Technical requirements derived from the current repository implementation (`package.json`, `prisma/schema.prisma`, `apps/api`, `apps/web`).

## 1. Runtime & Build Requirements

- **Node.js:** `>= 22.0.0` (CI uses Node 22; verified locally on Node `v24.21.0`).
- **npm:** `>= 10.0.0` (verified locally on npm `11.19.0`).
- **Workspace Build Order:** `@revendo/contracts` -> `@revendo/api` -> `@revendo/web` (enforced by root `npm run build`).
- **API Startup:** `node dist/main.js` (compiled from `apps/api/src/main.ts` via `tsconfig.build.json`).
- **Web Startup:** `next start -p 3000` (compiled via `next build`).

## 2. Compute & Network Requirements

### 2.1 `@revendo/web` (Next.js 15)
- **Ports:** Listens on `3000` (or platform-assigned port).
- **Network:** Public HTTPS ingress via reverse proxy/CDN; private or HTTPS egress to `API_BASE_URL` for `/api/v1/:path*` rewrites; HTTPS egress to `res.cloudinary.com` for image optimization if enabled.
- **Persistence:** Ephemeral container filesystem is sufficient (`.next` build output only).

### 2.2 `@revendo/api` (NestJS 11 HTTP API)
- **Ports:** Listens on `API_PORT` (default `3001`), bound to `0.0.0.0`.
- **Network:** Ingress from `@revendo/web` (or edge proxy) and Safaricom Daraja webhook ingress (`POST /api/v1/payments/webhooks/mpesa`, 64 KB body limit). Private egress to PostgreSQL and Redis; HTTPS egress to Cloudinary, SMTP, and Daraja.
- **Process Configuration:** `PROCESS_ROLE=api`, `WORKERS_ENABLED=false` when workers are separated into a dedicated process.

### 2.3 `@revendo/api` (Background Worker Process)
- **Command:** `node dist/worker.js` (or `node dist/main.js` with `PROCESS_ROLE=worker` and `WORKERS_ENABLED=true`).
- **Network:** Private egress to PostgreSQL, Redis, SMTP, and Daraja query endpoints. No public HTTP ingress required.
- **Graceful Shutdown:** Must handle `SIGTERM` / `SIGINT` with sufficient termination grace period (`>= 35s` recommended to exceed `QUEUE_JOB_TIMEOUT_MS` default of `30,000 ms`).

## 3. Managed PostgreSQL Requirements

- **Engine:** PostgreSQL 16+ (matches `docker-compose.yml` `postgres:16-alpine` and CI).
- **Migrations:** 19 Prisma migrations (`prisma/migrations/*`), including custom SQL triggers/constraints for financial ledger immutability.
- **Connectivity:** TLS (`sslmode=require` or `verify-full`) in staging/production; connection pooling sized to `(API instances × pool_size) + (Worker instances × pool_size) + migration headroom`.
- **Backups:** Automated daily snapshots + Point-in-Time Recovery (PITR) / WAL archiving encrypted at rest.

## 4. Managed Redis Requirements

- **Engine:** Redis 7+ (matches `docker-compose.yml` `redis:7-alpine`).
- **Connectivity:** `rediss://` (TLS) or `REDIS_TLS_ENABLED=true` with authentication (`REDIS_USERNAME` / `REDIS_PASSWORD`).
- **Eviction Policy:** **`noeviction`** is mandatory for BullMQ so queued jobs and locks are never silently evicted under memory pressure.
- **Persistence:** AOF (`appendonly yes`) or RDB+AOF recommended to survive broker restarts without losing queued jobs.

## 5. External Service Dependencies

| Dependency | Purpose | Current Code Support | Production Prerequisite |
| --- | --- | --- | --- |
| **Cloudinary** | Product/vendor media storage | `CloudinaryMediaStorageAdapter` in `apps/api/src/media/media-storage.adapters.ts` | Production account, API key/secret, upload folder |
| **SMTP Provider** | Transactional emails | `SmtpEmailAdapter` in `apps/api/src/email/` | Verified domain (`SPF`, `DKIM`, `DMARC`), SMTP credentials |
| **Safaricom Daraja** | M-Pesa STK Push & B2C | `MpesaDarajaSandboxProvider` (`PAYMENTS_LIVE_ENABLED=false`) | Production shortcode, passkey, consumer key/secret, B2C approval, HTTPS webhook URL |
| **DNS & TLS** | Custom domain & HTTPS | `WEB_ORIGIN`, `COOKIE_SECURE=true`, `helmet()` | Domain registration, TLS certificates, reverse proxy forwarding `X-Forwarded-*` |

## 6. Cost Categories (No Vendor Commitment)

Production hosting will incur recurring costs across the following categories (provider selection and sizing require owner approval):
1. Compute for `@revendo/web`, `@revendo/api`, and `@revendo/api` worker.
2. Managed PostgreSQL (instance + storage + automated backup retention).
3. Managed Redis (dedicated `noeviction` instance).
4. Cloudinary media storage and bandwidth.
5. Transactional email delivery volume.
6. Log aggregation, metrics, and uptime alerting.
7. Domain registration and TLS/WAF edge services.
