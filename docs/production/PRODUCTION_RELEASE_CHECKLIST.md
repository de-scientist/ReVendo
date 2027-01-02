# ReVendo Production Release Checklist

**Phase:** 7.4 — Production Readiness & Operational Hardening

- [ ] **Owner, Legal & Accounting Gates:** All relevant items in [OWNER_DECISIONS_REGISTER.md](./OWNER_DECISIONS_REGISTER.md) (`ACC-01`, `LEG-01..03`, `OD-01..08`, `PRV-01..02`) formally signed off before live financial activation.
- [ ] **Secrets & Environment:** Production secret manager populated; zero placeholder secrets; `NODE_ENV=production` validation passes; `COOKIE_SECURE=true`.
- [ ] **Financial Flags:** `PAYMENTS_LIVE_ENABLED`, `REFUNDS_LIVE_ENABLED`, `PAYOUTS_LIVE_ENABLED` confirmed `false` unless explicitly authorized for a controlled financial go-live.
- [ ] **Admin Governance:** Zero `UNSCOPED_LEGACY` admin accounts remaining (verified via `scripts/admin-permission-audit.mjs`); maker/checker separation enforced.
- [ ] **Database:** Pre-release backup completed and verified; `prisma migrate deploy` and `migrate status` clean.
- [ ] **CI & Regression:** `typecheck`, `lint`, unit tests, integration tests, `build`, and Playwright regression green.
- [ ] **Observability & Workers:** `GET /api/v1/health/ready` returns `200`; all 9 BullMQ queues initialized; worker process running (`PROCESS_ROLE=worker`); alerts active.
