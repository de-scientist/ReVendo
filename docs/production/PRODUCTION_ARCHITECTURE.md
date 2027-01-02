# ReVendo Production Architecture

**Phase:** 7.4 — Production Readiness & Operational Hardening  
**Baseline Commit:** `df4a3c1940b0e2a068ae7457dedcbb5150c39388`  
**Status:** Architecture & Readiness Specification (No Production Deployment Executed)

## 1. Recommended Deployment Topology

ReVendo is a TypeScript monorepo (`@revendo/contracts`, `@revendo/api`, `@revendo/web`) backed by PostgreSQL and Redis. In production, the application should run as **three distinct compute roles** behind a TLS-terminating edge/load balancer:

```text
                        [ Internet / Buyers / Vendors / Admins ]
                                           │
                                     HTTPS (TLS 1.2+)
                                           │
                             ┌─────────────▼─────────────┐
                             │  Reverse Proxy / Edge WAF │
                             └─────────────┬─────────────┘
                                           │
                   ┌───────────────────────┴───────────────────────┐
                   │                                               │
       ┌───────────▼───────────┐                       ┌───────────▼───────────┐
       │   @revendo/web        │   /api/v1/* rewrite   │   @revendo/api (HTTP) │
       │   Next.js 15 (SSR)    ├──────────────────────►│   NestJS 11           │
       │   Port 3000           │   (internal/private)  │   PROCESS_ROLE=api    │
       └───────────────────────┘                       │   WORKERS_ENABLED=false
                                                       └───────────┬───────────┘
                                                                   │
                   ┌───────────────────────────────────────────────┤
                   │                                               │
       ┌───────────▼───────────┐                       ┌───────────▼───────────┐
       │  Managed PostgreSQL   │                       │     Managed Redis     │
       │  (Primary + Backups)  │                       │  (TLS + Auth + RDB/AOF)
       └───────────▲───────────┘                       └───────────▲───────────┘
                   │                                               │
                   └───────────────────────┬───────────────────────┘
                                           │
                             ┌─────────────┴─────────────┐
                             │  @revendo/api (Worker)    │
                             │  PROCESS_ROLE=worker      │
                             │  WORKERS_ENABLED=true     │
                             │  9 BullMQ Queues + Outbox │
                             └───────────────────────────┘
```

## 2. Service Responsibilities & Communication Boundaries

| Component | Package / Runtime | Responsibilities | Inbound Boundary | Outbound Dependencies |
| --- | --- | --- | --- | --- |
| **Web Frontend** | `@revendo/web` (Next.js 15, React 19, Node >= 22) | SSR/CSR storefront, buyer portal, vendor portal, admin portal; rewrites `/api/v1/:path*` to `API_BASE_URL` | Public HTTPS via Edge/Proxy | Internal HTTP/HTTPS to `@revendo/api`; Cloudinary CDN (`res.cloudinary.com`) for images |
| **API Server** | `@revendo/api` (NestJS 11, Express, `PROCESS_ROLE=api`) | Authentication, CSRF, RBAC/SCOPED admin authz, catalogue, cart, checkout, orders, inventory, ledger, webhooks, health endpoints | Edge/Proxy or Web rewrite (`API_PORT`, default `3001`) | PostgreSQL (`DATABASE_URL`), Redis (`REDIS_URL` / `REDIS_HOST`), Cloudinary API, SMTP server, Daraja API (when authorized) |
| **Background Worker** | `@revendo/api` (`PROCESS_ROLE=worker`, `WORKERS_ENABLED=true`) | Polls `OutboxEvent`, dispatches to 9 BullMQ queues, executes idempotent `JobExecution` handlers, runs reconciliation & SLA monitors | No public HTTP ingress required (internal health/liveness only if hosted as service) | PostgreSQL (`DATABASE_URL`), Redis (`REDIS_URL`), SMTP server, Daraja query API (when authorized) |
| **PostgreSQL** | PostgreSQL 16+ | Source of truth for users, sessions, catalogue, orders, inventory reservations, immutable double-entry ledger, outbox, audit logs | Private VPC / internal network only | Automated encrypted backups |
| **Redis** | Redis 7+ | BullMQ queue broker and job state store (`revendo` key prefix) | Private VPC / internal network only | Persistence (AOF/RDB) per managed service |
| **Cloudinary** | External SaaS | Product/vendor media storage & signed direct upload (`MEDIA_STORAGE_PROVIDER=cloudinary`) | Direct browser upload (signed) & CDN delivery | N/A |
| **Transactional Email** | SMTP (`EMAIL_PROVIDER=smtp`) | Verification, password reset, order/return/dispute notifications | Outbound TLS from API/Worker | N/A |
| **Payment Provider** | Safaricom Daraja (M-Pesa) | STK Push, callback webhooks (`/api/v1/payments/webhooks/mpesa`), transaction status query | Inbound HTTPS webhook from Safaricom to API | Outbound HTTPS from API/Worker to Daraja |

## 3. Environment Separation

ReVendo enforces four logical environments:
1. **Local Development (`NODE_ENV=development`):** Local PostgreSQL (`localhost:5432`), optional local Redis (`localhost:6379`), `MEDIA_STORAGE_PROVIDER=local`, `EMAIL_PROVIDER=development`, `PAYMENT_ENVIRONMENT=simulation`.
2. **Automated Testing (`NODE_ENV=test`):** Isolated test PostgreSQL database, `EMAIL_PROVIDER=test`, `MEDIA_STORAGE_PROVIDER=local`, `REDIS_REQUIRED=false` unless explicitly testing BullMQ.
3. **Staging (`NODE_ENV=production` or staging profile with sandbox flags):** Managed PostgreSQL & Redis (separate from production), `PAYMENT_ENVIRONMENT=sandbox`, `PAYMENTS_LIVE_ENABLED=false`, `REFUNDS_LIVE_ENABLED=false`, `PAYOUTS_LIVE_ENABLED=false`, `EMAIL_PROVIDER=smtp` (sandbox/sink), `MEDIA_STORAGE_PROVIDER=cloudinary` (staging folder).
4. **Production (`NODE_ENV=production`):** Managed PostgreSQL & Redis, `COOKIE_SECURE=true`, explicit `https://` `WEB_ORIGIN`, `EMAIL_PROVIDER=smtp`, `MEDIA_STORAGE_PROVIDER=cloudinary`, `REDIS_REQUIRED=true`. Live financial flags (`PAYMENTS_LIVE_ENABLED`, `REFUNDS_LIVE_ENABLED`, `PAYOUTS_LIVE_ENABLED`) remain `false` until separate owner, legal, accounting, and provider approvals are completed.

## 4. Health & Readiness Endpoints

- `GET /api/v1/health` and `GET /api/v1/health/live`: Fast process liveness check (`{ status: 'ok', service: 'revendo-api', version, timestamp }`). Does not query PostgreSQL or Redis.
- `GET /api/v1/health/ready`: Dependency readiness check (`SELECT 1` on PostgreSQL + `PING` on Redis + queue initialization check). Returns HTTP `200` when ready and `503 Service Unavailable` when PostgreSQL fails or when `REDIS_REQUIRED=true` and Redis fails. Does not disclose credentials, hostnames, or stack traces.

## 5. Scaling & Persistence Considerations

- **Stateless API & Web:** Session state is stored in PostgreSQL (`Session` table), not in-memory, so `@revendo/api` and `@revendo/web` can scale horizontally behind a load balancer without sticky sessions.
- **Media Storage:** Local filesystem media (`.local-media`) is prohibited in `NODE_ENV=production` by `env.ts`; production must use Cloudinary (`MEDIA_STORAGE_PROVIDER=cloudinary`).
- **Background Workers:** Multiple worker instances are safe because `OutboxDispatcherService` uses database leases (`lockedUntil`) and `JobExecutionService` enforces PostgreSQL `jobKey` uniqueness (`P2002` + `PROCESSING`/`COMPLETED` state machine).
- **Rate Limiting:** Currently uses NestJS `@nestjs/throttler` in-memory storage per API instance. For multi-instance production scaling, migrating throttler storage to a shared Redis store is recommended (tracked in the Security Remediation Register).
