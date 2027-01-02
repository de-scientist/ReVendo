# ReVendo Release and Deployment Runbook

**Phase:** 7.4 — Production Readiness & Operational Hardening  
**Supported Runtimes:** Node.js `>= 22.0.0`, npm `>= 10.0.0` (CI: Node 22)

## 1. Build & Startup Sequence

```bash
# 1. Clean dependency install
npm ci

# 2. Generate Prisma client & validate schema
npm run db:generate
npx prisma validate --schema prisma/schema.prisma

# 3. Build in strict workspace dependency order (@revendo/contracts -> @revendo/api -> @revendo/web)
npm run build
```

Process startup commands:
- **API:** `npm run start --workspace @revendo/api` (`node dist/main.js`, `PROCESS_ROLE=api`, `WORKERS_ENABLED=false`)
- **Worker:** `npm run start:worker --workspace @revendo/api` (`node dist/worker.js`, `PROCESS_ROLE=worker`, `WORKERS_ENABLED=true`)
- **Web:** `npm run start --workspace @revendo/web` (`next start -p 3000`)

## 2. CI Pipeline Coverage (`.github/workflows/ci.yml`)

- `validate` job: `npm ci`, `db:generate`, `prisma validate`, `typecheck`, `lint`, `npm test --workspaces` (API unit, Web unit, Contracts unit), `npm run build`.
- `postgres-integration` job: PostgreSQL 16 service, `prisma migrate deploy`, `prisma migrate status`, `npm run test:integration`.
- **CI Limitations:** Redis/BullMQ live integration (`phase6-9r-redis-bullmq.integration.spec.ts`) and Playwright browser E2E (`npm run test:e2e --workspace @revendo/web`) require a local/dedicated Redis + running full-stack environment and are executed in dedicated release-verification environments.

## 3. Controlled Deployment Sequence

1. Verify all CI checks pass on the release commit.
2. Confirm pre-migration database backup is completed and verified.
3. Run `npx prisma migrate deploy --schema prisma/schema.prisma` and verify `migrate status`.
4. Deploy Worker process (`dist/worker.js`) and API process (`dist/main.js`), verifying `GET /api/v1/health/ready` returns HTTP `200`.
5. Deploy Web frontend (`@revendo/web`) and verify storefront + `/api/v1/health/ready` proxy routing.
6. Confirm live financial flags (`PAYMENTS_LIVE_ENABLED`, `REFUNDS_LIVE_ENABLED`, `PAYOUTS_LIVE_ENABLED`) match the approved release state.
