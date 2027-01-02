import { z } from 'zod';

/**
 * Centralized environment validation (Phase 1).
 * - Fail fast on missing/invalid required config.
 * - Never echo secret values in errors or logs.
 * - Production guards: live payments/payouts stay disabled unless
 *   explicitly enabled WITH required credentials + approvals.
 */

const BoolString = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((v) => v === true || v === 'true');

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    WEB_ORIGIN: z.string().url().default('http://localhost:3000'),
    CORS_ORIGINS: z.string().optional(),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    REDIS_URL: z.string().trim().optional(),
    REDIS_HOST: z.string().trim().optional(),
    REDIS_PORT: z.coerce.number().int().min(1).max(65535).default(6379),
    REDIS_USERNAME: z.string().trim().optional(),
    REDIS_PASSWORD: z.string().optional(),
    REDIS_TLS_ENABLED: BoolString.default(false),
    REDIS_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(500).max(60000).default(5000),
    REDIS_MAX_RETRIES: z.coerce.number().int().min(0).max(20).default(3),
    REDIS_KEY_PREFIX: z.string().trim().min(1).max(64).default('revendo'),
    REDIS_REQUIRED: BoolString.optional(),

    // Phase 6.9 / 7.4: Background workers, outbox, reconciliation & SLA monitoring
    PROCESS_ROLE: z.enum(['all', 'api', 'worker']).default('all'),
    WORKERS_ENABLED: BoolString.optional(),
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(5),
    QUEUE_JOB_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300000).default(30000),
    QUEUE_JOB_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
    QUEUE_JOB_BACKOFF_MS: z.coerce.number().int().min(100).max(60000).default(2000),
    OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(500).max(60000).default(2000),
    OUTBOX_BATCH_SIZE: z.coerce.number().int().min(1).max(200).default(25),
    OUTBOX_LEASE_SECONDS: z.coerce.number().int().min(10).max(600).default(60),
    OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
    RECONCILIATION_PAYMENT_INTERVAL_MS: z.coerce.number().int().min(10000).max(86400000).default(300000),
    RECONCILIATION_REFUND_INTERVAL_MS: z.coerce.number().int().min(10000).max(86400000).default(300000),
    RECONCILIATION_SETTLEMENT_INTERVAL_MS: z.coerce.number().int().min(10000).max(86400000).default(900000),
    SLA_MONITOR_INTERVAL_MS: z.coerce.number().int().min(10000).max(86400000).default(300000),
    // SLA thresholds are explicitly unset (undefined) by default until approved by owner.
    SLA_FULFILLMENT_PREP_HOURS: z.coerce.number().int().min(1).max(720).optional(),
    SLA_FULFILLMENT_DELIVERY_HOURS: z.coerce.number().int().min(1).max(720).optional(),
    SLA_RETURN_INSPECTION_HOURS: z.coerce.number().int().min(1).max(720).optional(),
    SLA_DISPUTE_RESPONSE_HOURS: z.coerce.number().int().min(1).max(720).optional(),
    SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
    COOKIE_SECURE: BoolString.optional(),
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    COOKIE_DOMAIN: z.string().trim().min(1).optional(),
    SESSION_COOKIE_NAME: z.string().trim().min(1).default('revendo_sid'),
    CSRF_COOKIE_NAME: z.string().trim().min(1).default('revendo_csrf'),
    SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
    CART_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(90),
    CHECKOUT_QUOTE_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
    // Provisional unapproved default pending JB Mercantile owner decision (OD-05).
    INVENTORY_RESERVATION_TTL_SECONDS: z.coerce.number().int().min(1).max(604800).default(900),
    EMAIL_VERIFICATION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

    // Email delivery (Phase 2.2)
    EMAIL_PROVIDER: z.enum(['test', 'development', 'smtp']).optional(),
    EMAIL_FROM: z.string().trim().min(1).default('ReVendo <no-reply@revendo.local>'),
    SMTP_HOST: z.string().trim().optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    SMTP_SECURE: BoolString.default(false),

    // Media storage & uploads (Phase 3.5)
    MEDIA_STORAGE_PROVIDER: z.enum(['local', 'cloudinary', 'unconfigured']).optional(),
    MEDIA_LOCAL_ROOT: z.string().trim().min(1).default('.local-media'),
    MEDIA_PUBLIC_BASE_URL: z.string().url().optional(),
    MEDIA_UPLOAD_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    MEDIA_MAX_FILE_SIZE_BYTES: z.coerce.number().int().min(1024).max(20_000_000).default(5_242_880),
    CLOUDINARY_CLOUD_NAME: z.string().trim().optional(),
    CLOUDINARY_API_KEY: z.string().trim().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),
    CLOUDINARY_UPLOAD_FOLDER: z.string().trim().min(1).default('revendo'),

    // Payment feature flags — reserved for later phases, disabled for live by default.
    PAYMENT_ENVIRONMENT: z.enum(['simulation', 'sandbox', 'production']).default('simulation'),
    PAYMENT_DEFAULT_CURRENCY: z.literal('KES').default('KES'),
    PAYMENT_SIMULATION_ENABLED: BoolString.default(true),
    PAYMENT_PRODUCTION_AUTHORIZED: BoolString.default(false),
    PAYMENT_WEBHOOK_MAX_AGE_SECONDS: z.coerce.number().int().min(30).max(86400).default(300),
    MPESA_SANDBOX_CONSUMER_KEY: z.string().trim().optional(),
    MPESA_SANDBOX_CONSUMER_SECRET: z.string().optional(),
    MPESA_SANDBOX_SHORTCODE: z.string().trim().optional(),
    MPESA_SANDBOX_PASSKEY: z.string().optional(),
    MPESA_SANDBOX_CALLBACK_URL: z.string().trim().optional(),
    MPESA_SANDBOX_ENVIRONMENT: z.enum(['sandbox']).default('sandbox'),

    PAYMENTS_ENABLED: BoolString.default(false),
    PAYMENTS_LIVE_ENABLED: BoolString.default(false),
    PAYOUTS_ENABLED: BoolString.default(false),
    DARAJA_ENVIRONMENT: z.enum(['sandbox', 'production']).default('sandbox'),
    DARAJA_CONSUMER_KEY: z.string().optional(),
    DARAJA_CONSUMER_SECRET: z.string().optional(),
    DARAJA_SHORTCODE: z.string().optional(),
    DARAJA_PASSKEY: z.string().optional(),
    DARAJA_CALLBACK_URL: z.string().optional(),
    DARAJA_B2C_ENABLED: BoolString.default(false),

    // Phase 6.7: Returns & Refunds (live refund execution is strictly disabled)
    REFUNDS_LIVE_ENABLED: BoolString.default(false),
    REFUND_ENVIRONMENT: z.enum(['simulation', 'disabled']).default('simulation'),
    // Provisional unapproved default pending JB Mercantile owner decision.
    RETURN_DEFAULT_WINDOW_DAYS: z.coerce.number().int().min(1).max(365).default(7),

    // Phase 6.8: Financial Ledger & Settlement (live payout execution is strictly disabled)
    PAYOUTS_LIVE_ENABLED: BoolString.default(false),
    PAYOUT_ENVIRONMENT: z.enum(['simulation', 'disabled']).default('simulation'),
    // Provisional unapproved hold hours (null/0 means unapproved; configurable via SystemSetting)
    SETTLEMENT_DEFAULT_HOLD_HOURS: z.coerce.number().int().min(0).max(720).default(0),
  })
  .superRefine((env, ctx) => {
    if (env.REFUNDS_LIVE_ENABLED) {
      ctx.addIssue({
        code: 'custom',
        message: 'REFUNDS_LIVE_ENABLED=true is blocked in Phase 6.7; real-money refund execution is disabled.',
        path: ['REFUNDS_LIVE_ENABLED'],
      });
    }
    if (env.PAYOUTS_LIVE_ENABLED) {
      ctx.addIssue({
        code: 'custom',
        message: 'PAYOUTS_LIVE_ENABLED=true is blocked in Phase 6.8; real-money payout execution is disabled.',
        path: ['PAYOUTS_LIVE_ENABLED'],
      });
    }
    if (!/^postgres(ql)?:\/\//i.test(env.DATABASE_URL)) {
      ctx.addIssue({
        code: 'custom',
        message: 'DATABASE_URL must be a valid postgresql:// connection string',
        path: ['DATABASE_URL'],
      });
    }
    if (env.REDIS_URL && !/^rediss?:\/\//i.test(env.REDIS_URL)) {
      ctx.addIssue({
        code: 'custom',
        message: 'REDIS_URL must use redis:// or rediss:// scheme',
        path: ['REDIS_URL'],
      });
    }
    if (env.NODE_ENV === 'production' && env.REDIS_REQUIRED !== false && !env.REDIS_URL && !env.REDIS_HOST) {
      ctx.addIssue({
        code: 'custom',
        message: 'Production requires explicit REDIS_URL or REDIS_HOST configuration when REDIS_REQUIRED is enabled',
        path: ['REDIS_URL'],
      });
    }
    const corsEntries = (env.CORS_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (corsEntries.includes('*')) {
      ctx.addIssue({
        code: 'custom',
        message: 'Wildcard (*) CORS origin is not allowed with credentialed requests',
        path: ['CORS_ORIGINS'],
      });
    }
    if (env.COOKIE_SAME_SITE === 'none' && env.COOKIE_SECURE === false) {
      ctx.addIssue({
        code: 'custom',
        message: 'COOKIE_SAME_SITE=none requires COOKIE_SECURE=true',
        path: ['COOKIE_SECURE'],
      });
    }
    // Fail closed if production payment environment is requested without explicit authorization gate.
    if (env.PAYMENT_ENVIRONMENT === 'production') {
      if (
        env.NODE_ENV !== 'production' ||
        env.PAYMENTS_LIVE_ENABLED !== true ||
        env.PAYMENT_PRODUCTION_AUTHORIZED !== true
      ) {
        ctx.addIssue({
          code: 'custom',
          message:
            'PAYMENT_ENVIRONMENT=production is blocked unless NODE_ENV=production, PAYMENTS_LIVE_ENABLED=true, and PAYMENT_PRODUCTION_AUTHORIZED=true',
          path: ['PAYMENT_ENVIRONMENT'],
        });
      }
    }
    if (env.MPESA_SANDBOX_CALLBACK_URL && !/^https:\/\//i.test(env.MPESA_SANDBOX_CALLBACK_URL)) {
      if (env.NODE_ENV === 'production') {
        ctx.addIssue({
          code: 'custom',
          message: 'MPESA_SANDBOX_CALLBACK_URL must use HTTPS',
          path: ['MPESA_SANDBOX_CALLBACK_URL'],
        });
      }
    }
    // Production must never start with live payments unless every gate is satisfied.
    if (env.NODE_ENV === 'production') {
      if (!/^https:\/\//i.test(env.WEB_ORIGIN) || /localhost|127\.0\.0\.1/i.test(env.WEB_ORIGIN)) {
        ctx.addIssue({
          code: 'custom',
          message: 'WEB_ORIGIN must be an explicit https:// origin (not localhost) in production',
          path: ['WEB_ORIGIN'],
        });
      }
      if (env.DATABASE_URL.includes('revendo_local_only')) {
        ctx.addIssue({
          code: 'custom',
          message: 'DATABASE_URL cannot use the local development default password in production',
          path: ['DATABASE_URL'],
        });
      }
      if (env.COOKIE_SECURE === false) {
        ctx.addIssue({
          code: 'custom',
          message: 'COOKIE_SECURE cannot be false in production',
          path: ['COOKIE_SECURE'],
        });
      }
      if (env.PAYMENTS_LIVE_ENABLED === true) {
        if (env.PAYMENTS_ENABLED !== true || env.PAYMENT_PRODUCTION_AUTHORIZED !== true) {
          ctx.addIssue({
            code: 'custom',
            message: 'PAYMENTS_LIVE_ENABLED requires PAYMENTS_ENABLED=true and PAYMENT_PRODUCTION_AUTHORIZED=true',
            path: ['PAYMENTS_LIVE_ENABLED'],
          });
        }
        if (env.DARAJA_ENVIRONMENT !== 'production') {
          ctx.addIssue({
            code: 'custom',
            message: 'Live payments require DARAJA_ENVIRONMENT=production',
            path: ['DARAJA_ENVIRONMENT'],
          });
        }
        if (!env.DARAJA_CALLBACK_URL || !/^https:\/\//i.test(env.DARAJA_CALLBACK_URL)) {
          ctx.addIssue({
            code: 'custom',
            message: 'DARAJA_CALLBACK_URL must be an explicit https:// URL for live payments',
            path: ['DARAJA_CALLBACK_URL'],
          });
        }
        for (const key of ['DARAJA_CONSUMER_KEY', 'DARAJA_CONSUMER_SECRET', 'DARAJA_SHORTCODE', 'DARAJA_PASSKEY'] as const) {
          if (!env[key]) {
            ctx.addIssue({ code: 'custom', message: `${key} is required for live payments`, path: [key] });
          }
        }
      }
      if (env.PAYOUTS_ENABLED === true && env.DARAJA_B2C_ENABLED !== true) {
        ctx.addIssue({
          code: 'custom',
          message: 'PAYOUTS_ENABLED requires DARAJA_B2C_ENABLED=true',
          path: ['DARAJA_B2C_ENABLED'],
        });
      }
      if (env.SESSION_SECRET === 'replace-with-at-least-32-random-characters') {
        ctx.addIssue({
          code: 'custom',
          message: 'SESSION_SECRET must be replaced in production',
          path: ['SESSION_SECRET'],
        });
      }
      if (env.EMAIL_PROVIDER === 'test' || env.EMAIL_PROVIDER === 'development') {
        ctx.addIssue({
          code: 'custom',
          message: 'EMAIL_PROVIDER cannot be test or development in production',
          path: ['EMAIL_PROVIDER'],
        });
      } else if (!env.SMTP_HOST || !env.SMTP_PORT) {
        ctx.addIssue({
          code: 'custom',
          message: 'SMTP_HOST and SMTP_PORT are required when EMAIL_PROVIDER=smtp in production',
          path: ['SMTP_HOST'],
        });
      }
      if (env.MEDIA_STORAGE_PROVIDER === 'local') {
        ctx.addIssue({
          code: 'custom',
          message: 'MEDIA_STORAGE_PROVIDER cannot be local in production',
          path: ['MEDIA_STORAGE_PROVIDER'],
        });
      } else if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
        ctx.addIssue({
          code: 'custom',
          message: 'CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET are required in production',
          path: ['MEDIA_STORAGE_PROVIDER'],
        });
      }
    }
    if (env.MEDIA_STORAGE_PROVIDER === 'cloudinary') {
      for (const key of ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'] as const) {
        if (!env[key]) {
          ctx.addIssue({
            code: 'custom',
            message: `${key} is required when MEDIA_STORAGE_PROVIDER=cloudinary`,
            path: [key],
          });
        }
      }
    }
  });

export type AppEnv = z.infer<typeof EnvSchema>;

const SECRET_KEYS = new Set([
  'SESSION_SECRET',
  'DATABASE_URL',
  'REDIS_URL',
  'REDIS_PASSWORD',
  'DARAJA_CONSUMER_SECRET',
  'DARAJA_PASSKEY',
  'MPESA_SANDBOX_CONSUMER_SECRET',
  'MPESA_SANDBOX_PASSKEY',
  'CLOUDINARY_API_SECRET',
  'SMTP_PASSWORD',
]);

/** Parse + validate process.env. Throws a redacted Error on failure (no secret values). */
export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = EnvSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    // Intentionally omit raw values — they may contain secrets.
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}

/** Allowed CORS origins: explicit CORS_ORIGINS list, else WEB_ORIGIN fallback. */
export function resolveCorsOrigins(env: Pick<AppEnv, 'WEB_ORIGIN' | 'CORS_ORIGINS'>): string[] {
  const list = (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => Boolean(s) && s !== '*');
  return list.length > 0 ? [...new Set(list)] : [env.WEB_ORIGIN];
}

/** Resolve Secure flag for auth/CSRF cookies (always true in production). */
export function resolveCookieSecure(env: Pick<AppEnv, 'NODE_ENV' | 'COOKIE_SECURE'>): boolean {
  if (env.NODE_ENV === 'production') {
    return true;
  }
  return env.COOKIE_SECURE ?? false;
}

/** Resolve effective email provider mode from environment. */
export function resolveEmailProvider(
  env: Pick<AppEnv, 'NODE_ENV' | 'EMAIL_PROVIDER'>,
): 'test' | 'development' | 'smtp' {
  if (env.EMAIL_PROVIDER) {
    return env.EMAIL_PROVIDER;
  }
  if (env.NODE_ENV === 'test') {
    return 'test';
  }
  if (env.NODE_ENV === 'production') {
    return 'smtp';
  }
  return 'development';
}

/** Resolve effective media storage provider mode from environment. */
export function resolveMediaStorageProvider(
  env: Pick<
    AppEnv,
    'NODE_ENV' | 'MEDIA_STORAGE_PROVIDER' | 'CLOUDINARY_CLOUD_NAME' | 'CLOUDINARY_API_KEY' | 'CLOUDINARY_API_SECRET'
  >,
): 'local' | 'cloudinary' | 'unconfigured' {
  if (env.MEDIA_STORAGE_PROVIDER) {
    return env.MEDIA_STORAGE_PROVIDER;
  }
  if (env.NODE_ENV === 'test' || env.NODE_ENV === 'development') {
    return 'local';
  }
  if (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) {
    return 'cloudinary';
  }
  return 'unconfigured';
}

/** Redact secret keys from an env-like record for safe logging. */
export function redactedEnv(env: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.keys(env).map((k) => [k, SECRET_KEYS.has(k) ? '[redacted]' : String(env[k] ?? '')]),
  );
}

export interface ResolvedRedisConfig {
  configured: boolean;
  url?: string;
  host?: string;
  port: number;
  username?: string;
  password?: string;
  tlsEnabled: boolean;
  connectTimeoutMs: number;
  maxRetries: number;
  keyPrefix: string;
}

/**
 * Resolve Redis connection options from validated env.
 * In production, never silently falls back to localhost.
 */
export function resolveRedisConfig(env: AppEnv): ResolvedRedisConfig {
  const hasExplicitUrl = Boolean(env.REDIS_URL);
  const hasExplicitHost = Boolean(env.REDIS_HOST);

  if (!hasExplicitUrl && !hasExplicitHost) {
    if (env.NODE_ENV === 'production') {
      return {
        configured: false,
        port: env.REDIS_PORT,
        tlsEnabled: env.REDIS_TLS_ENABLED,
        connectTimeoutMs: env.REDIS_CONNECT_TIMEOUT_MS,
        maxRetries: env.REDIS_MAX_RETRIES,
        keyPrefix: env.REDIS_KEY_PREFIX,
      };
    }
    return {
      configured: true,
      host: 'localhost',
      port: env.REDIS_PORT,
      username: env.REDIS_USERNAME,
      password: env.REDIS_PASSWORD,
      tlsEnabled: env.REDIS_TLS_ENABLED,
      connectTimeoutMs: env.REDIS_CONNECT_TIMEOUT_MS,
      maxRetries: env.REDIS_MAX_RETRIES,
      keyPrefix: env.REDIS_KEY_PREFIX,
    };
  }

  return {
    configured: true,
    url: env.REDIS_URL,
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    username: env.REDIS_USERNAME,
    password: env.REDIS_PASSWORD,
    tlsEnabled: env.REDIS_TLS_ENABLED,
    connectTimeoutMs: env.REDIS_CONNECT_TIMEOUT_MS,
    maxRetries: env.REDIS_MAX_RETRIES,
    keyPrefix: env.REDIS_KEY_PREFIX,
  };
}

export function resolveRedisRequired(env: AppEnv): boolean {
  if (env.REDIS_REQUIRED !== undefined) {
    return env.REDIS_REQUIRED;
  }
  return env.NODE_ENV === 'production';
}

export function resolveWorkersEnabled(env: AppEnv): boolean {
  if (env.WORKERS_ENABLED !== undefined) {
    return env.WORKERS_ENABLED;
  }
  if (env.PROCESS_ROLE === 'api') {
    return false;
  }
  if (env.PROCESS_ROLE === 'worker') {
    return true;
  }
  return env.NODE_ENV === 'production';
}
