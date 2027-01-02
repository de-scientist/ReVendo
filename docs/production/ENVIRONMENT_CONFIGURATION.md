# ReVendo Environment Configuration Guide

**Phase:** 7.4 — Production Readiness & Operational Hardening  
**Source of Truth:** `apps/api/src/config/env.ts`, `apps/web/next.config.ts`, `.env.example`

## 1. Centralized Startup Validation

`@revendo/api` validates all environment variables at startup via `loadEnv()` in `apps/api/src/config/env.ts` using Zod (`EnvSchema` + `superRefine`):
- Fails fast on missing or invalid variables before NestJS binds HTTP ports.
- Redacts all raw values in Zod error messages so secrets are never printed to stderr/logs.
- Enforces `NODE_ENV=production` hardening rules:
  - `WEB_ORIGIN` must be an explicit `https://` URL and cannot reference `localhost` or `127.0.0.1`.
  - `DATABASE_URL` must use `postgresql://` or `postgres://` and cannot contain the local default password `revendo_local_only`.
  - `REDIS_URL` or `REDIS_HOST` is required when `REDIS_REQUIRED` is enabled (default `true` in production).
  - `SESSION_SECRET` must be at least 32 characters and cannot be the example placeholder.
  - `COOKIE_SECURE` cannot be `false`.
  - `CORS_ORIGINS` cannot contain `*`.
  - `EMAIL_PROVIDER` cannot be `test` or `development`; `SMTP_HOST` and `SMTP_PORT` are required for `smtp`.
  - `MEDIA_STORAGE_PROVIDER` cannot be `local`; `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` are required.
  - `REFUNDS_LIVE_ENABLED=true` and `PAYOUTS_LIVE_ENABLED=true` are unconditionally rejected.
  - `PAYMENTS_LIVE_ENABLED=true` and `PAYMENT_ENVIRONMENT=production` are rejected unless `NODE_ENV=production`, `PAYMENTS_ENABLED=true`, `PAYMENT_PRODUCTION_AUTHORIZED=true`, `DARAJA_ENVIRONMENT=production`, `DARAJA_CALLBACK_URL` (`https://`), and all `DARAJA_*` credentials are present.

## 2. Environment Variable Reference

| Variable | Required In Prod | Sensitive | Default / Example | Notes |
| --- | --- | --- | --- | --- |
| `NODE_ENV` | Yes | No | `production` | `development` \| `test` \| `production` |
| `API_PORT` | No | No | `3001` | API HTTP listen port |
| `PROCESS_ROLE` | No | No | `all` | `all` \| `api` \| `worker` |
| `WEB_ORIGIN` | Yes | No | `https://revendo.co.ke` | Must be `https://` and non-localhost in prod |
| `CORS_ORIGINS` | No | No | *(falls back to `WEB_ORIGIN`)* | Comma-separated origins; `*` is forbidden |
| `API_BASE_URL` | Yes (Web) | No | `http://api.internal:3001/api/v1` | Used by Next.js server-side rewrites and SSR |
| `DATABASE_URL` | Yes | **Yes** | `postgresql://USER:PASS@HOST:5432/DB` | Must not use local dev credentials in prod |
| `REDIS_URL` / `REDIS_HOST` | Yes | **Yes** (URL/Pass) | `rediss://:PASS@HOST:6379` | Required in prod unless `REDIS_REQUIRED=false` |
| `REDIS_TLS_ENABLED` | Recommended | No | `true` (prod) | Enable TLS for managed Redis |
| `REDIS_REQUIRED` | No | No | `true` in prod, `false` otherwise | Controls readiness gate and startup requirement |
| `WORKERS_ENABLED` | No | No | `true` in prod, `false` otherwise | Set `false` on HTTP-only API instances |
| `SESSION_SECRET` | Yes | **Yes** | *(>= 32 random chars)* | Used to sign/verify session & upload tokens |
| `COOKIE_SECURE` | Yes | No | `true` in prod | Enforced `true` in `NODE_ENV=production` |
| `COOKIE_SAME_SITE` | No | No | `lax` | `none` requires `COOKIE_SECURE=true` |
| `COOKIE_DOMAIN` | Optional | No | *(unset)* | Set only if web and API share parent domain |
| `LOG_LEVEL` | No | No | `info` | `debug` \| `info` \| `warn` \| `error` |
| `EMAIL_PROVIDER` | Yes | No | `smtp` | `test` and `development` blocked in prod |
| `EMAIL_FROM` | Yes | No | `ReVendo <no-reply@domain>` | Verified sender address |
| `SMTP_HOST`, `SMTP_PORT` | Yes | No | `smtp.provider.example`, `587` | Required in prod |
| `SMTP_USER`, `SMTP_PASSWORD` | Yes | **Yes** (`PASSWORD`) | *(secret manager)* | SMTP authentication |
| `MEDIA_STORAGE_PROVIDER` | Yes | No | `cloudinary` | `local` blocked in prod |
| `CLOUDINARY_CLOUD_NAME`, `API_KEY`, `API_SECRET` | Yes | **Yes** (`API_SECRET`) | *(secret manager)* | Required in prod |
| `PAYMENTS_LIVE_ENABLED` | Must be `false` | No | `false` | Disabled until Phase 7.4+ owner/provider sign-off |
| `REFUNDS_LIVE_ENABLED` | Must be `false` | No | `false` | Unconditionally blocked in current codebase |
| `PAYOUTS_LIVE_ENABLED` | Must be `false` | No | `false` | Unconditionally blocked in current codebase |
| `PAYMENT_PRODUCTION_AUTHORIZED` | Must be `false` | No | `false` | Explicit secondary gate for live payments |
