# Local development (Windows PowerShell)

## Prerequisites

- Node.js 22 LTS + npm 10 (`node --version`, `npm --version`).
- Git.
- PostgreSQL 16+: either Docker Desktop (optional, uses `postgres:16-alpine` via `docker-compose.yml`) or a local PostgreSQL installation (verified on PostgreSQL 18.6 on Windows).
- No payment, Cloudinary, or SMTP credentials needed for Phase 1.

## Initial setup

```powershell
Copy-Item .env.example .env
# Edit .env: set SESSION_SECRET to a long random value (32+ chars).
npm install
```

## Infrastructure

### Option A — Docker Compose

```powershell
docker compose up -d postgres redis     # core services
docker compose ps                       # inspect
docker compose --profile mail up -d     # optional MailHog (UI http://localhost:8025)
docker compose down                     # stop (data kept in named volumes)
```

### Option B — Local PostgreSQL installation (without Docker)

If Docker is unavailable, use a local PostgreSQL 16+ service and create a dedicated ReVendo role and database (do not reuse databases belonging to other projects):

```powershell
pg_isready -h localhost -p 5432
psql -U postgres -h localhost -p 5432 -c "CREATE ROLE revendo WITH LOGIN PASSWORD '<local-only-password>';" -c "CREATE DATABASE revendo_phase13_test OWNER revendo ENCODING 'UTF8';"
```

Point `DATABASE_URL` in your local `.env` (never committed) to `postgresql://revendo:<local-only-password>@localhost:5432/revendo_phase13_test`.

Without any PostgreSQL instance, the web app and API typecheck/unit tests still run; only migrations, live health readiness checks, and integration tests need PostgreSQL.

## Database

```powershell
npm run db:generate                                   # Prisma Client
npx prisma validate --schema prisma/schema.prisma     # schema check
npx prisma migrate deploy --schema prisma/schema.prisma # apply existing migrations safely
npx prisma migrate status --schema prisma/schema.prisma # verify migration history
```

Never run `prisma db push` or `prisma migrate reset` as the routine developer workflow, and never migrate an unknown or production database from a dev machine.

## Run

```powershell
npm run dev:api   # http://localhost:3001/api/v1/health (liveness) & /health/ready (DB readiness)
npm run dev:web   # http://localhost:3000
```

Verify endpoints against a running API:

- `GET http://localhost:3001/api/v1/health` and `GET http://localhost:3001/api/v1/health/live` → HTTP `200` (`status: "ok"`), independent of database availability.
- `GET http://localhost:3001/api/v1/health/ready` → HTTP `200` (`checks: { application: "ok", database: "ok" }`) when PostgreSQL is reachable, or HTTP `503` (`checks: { application: "ok", database: "error" }`) when PostgreSQL is unavailable.

Note: `PrismaService` connects to PostgreSQL during NestJS startup (`onModuleInit`), so `npm run dev:api` requires a reachable PostgreSQL instance configured via `DATABASE_URL` in `.env`. Unit tests (`npm test`) mock `$connect`, `$disconnect`, and `$queryRaw` and run without a live database.

## Integration tests, outage & graceful shutdown verification

Run the real PostgreSQL integration suite (requires `DATABASE_URL` pointing to a migrated disposable PostgreSQL database):

```powershell
$env:DATABASE_URL = "postgresql://revendo:<local-only-password>@localhost:5432/revendo_phase13_test"
npm run test:integration
```

`apps/api/test/postgres.integration.spec.ts` verifies:
- `PrismaService` connection and real `SELECT 1` + schema/migration table inspection.
- NestJS startup against PostgreSQL and `/api/v1/health/ready` (`200` healthy → `503` during controlled TCP outage → `200` after restoration, with no credentials leaked).
- Graceful shutdown (`app.close()` / `PrismaService.onModuleDestroy()`).

## Quality gates

```powershell
npm run typecheck
npm run lint
npm run test
npm run test:integration   # requires disposable PostgreSQL DATABASE_URL
npm run build
```

## Safe cleanup

- Docker: `docker compose down` stops containers while preserving `revendo_postgres_data`. Avoid `docker compose down -v` unless intentionally wiping local dev data.
- Local PostgreSQL: keep `postgresql-x64-*` running for other local projects; only remove a disposable ReVendo test database if you explicitly created it for temporary verification.

## Known limitations (Phase 1)

- On Windows hosts without Docker, `docker compose` is not available and local PostgreSQL is used instead.
- On Windows, Node.js `process.kill(pid, 'SIGTERM')` terminates with exit code `1` after NestJS `enableShutdownHooks()` completes `PrismaService.onModuleDestroy()`; `app.close()` and POSIX `SIGTERM` exit with code `0`.
- Playwright e2e is deferred: no browser suite is claimed until browsers + both apps can run coherently in CI.
