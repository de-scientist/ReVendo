import { loadEnv, redactedEnv, resolveCookieSecure, resolveCorsOrigins, resolveEmailProvider } from './env';

const BASE = {
  DATABASE_URL: 'postgresql://revendo:revendo_local_only@localhost:5432/revendo',
  SESSION_SECRET: 'a'.repeat(32),
};

describe('loadEnv', () => {
  it('applies safe defaults with payments disabled', () => {
    const env = loadEnv({ ...BASE } as NodeJS.ProcessEnv);
    expect(env.PAYMENTS_ENABLED).toBe(false);
    expect(env.PAYMENTS_LIVE_ENABLED).toBe(false);
    expect(env.PAYOUTS_ENABLED).toBe(false);
    expect(env.DARAJA_ENVIRONMENT).toBe('sandbox');
    expect(env.INVENTORY_RESERVATION_TTL_SECONDS).toBe(900);
  });

  it('rejects a short session secret without leaking its value', () => {
    let message = '';
    try {
      loadEnv({ ...BASE, SESSION_SECRET: 'short' } as NodeJS.ProcessEnv);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/SESSION_SECRET/);
    expect(message).not.toContain('short');
  });

  it('rejects production live payments without credentials', () => {
    expect(() =>
      loadEnv({ ...BASE, NODE_ENV: 'production', PAYMENTS_ENABLED: 'true', PAYMENTS_LIVE_ENABLED: 'true' } as NodeJS.ProcessEnv),
    ).toThrow(/DARAJA/);
  });

  it('rejects non-PostgreSQL or malformed DATABASE_URL without leaking its value', () => {
    const secret = `super-secret-${Date.now()}`;
    let message = '';
    try {
      loadEnv({
        DATABASE_URL: `mysql://revendo:${secret}@localhost:3306/revendo`,
        SESSION_SECRET: 'short',
      } as NodeJS.ProcessEnv);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/DATABASE_URL/);
    expect(message).not.toContain(secret);
    expect(message).not.toContain('mysql://');
  });
});

describe('resolveCorsOrigins', () => {
  it('falls back to WEB_ORIGIN when no list is configured', () => {
    expect(resolveCorsOrigins({ WEB_ORIGIN: 'http://localhost:3000' })).toEqual(['http://localhost:3000']);
  });

  it('parses an explicit allow-list', () => {
    expect(
      resolveCorsOrigins({ WEB_ORIGIN: 'http://localhost:3000', CORS_ORIGINS: 'https://a.example, https://b.example' }),
    ).toEqual(['https://a.example', 'https://b.example']);
  });
});

describe('redactedEnv', () => {
  it('redacts secret keys', () => {
    const out = redactedEnv({ SESSION_SECRET: 'abc', NODE_ENV: 'test' });
    expect(out.SESSION_SECRET).toBe('[redacted]');
    expect(out.NODE_ENV).toBe('test');
  });
});

describe('Phase 2.2 auth & CORS env guards', () => {
  it('rejects wildcard (*) in CORS_ORIGINS', () => {
    expect(() =>
      loadEnv({ ...BASE, CORS_ORIGINS: 'http://localhost:3000,*' } as NodeJS.ProcessEnv),
    ).toThrow(/CORS_ORIGINS/);
  });

  it('rejects COOKIE_SECURE=false in production', () => {
    expect(() =>
      loadEnv({ ...BASE, NODE_ENV: 'production', COOKIE_SECURE: 'false' } as NodeJS.ProcessEnv),
    ).toThrow(/COOKIE_SECURE/);
  });

  it('resolves cookie secure flag and email provider by environment', () => {
    expect(resolveCookieSecure({ NODE_ENV: 'production', COOKIE_SECURE: undefined })).toBe(true);
    expect(resolveCookieSecure({ NODE_ENV: 'development', COOKIE_SECURE: undefined })).toBe(false);
    expect(resolveEmailProvider({ NODE_ENV: 'test', EMAIL_PROVIDER: undefined })).toBe('test');
    expect(resolveEmailProvider({ NODE_ENV: 'development', EMAIL_PROVIDER: undefined })).toBe('development');
    expect(resolveEmailProvider({ NODE_ENV: 'production', EMAIL_PROVIDER: undefined })).toBe('smtp');
  });

  it('defaults PASSWORD_RESET_TTL_MINUTES to 30 and enforces bounds', () => {
    const env = loadEnv({ ...BASE } as NodeJS.ProcessEnv);
    expect(env.PASSWORD_RESET_TTL_MINUTES).toBe(30);
    expect(() =>
      loadEnv({ ...BASE, PASSWORD_RESET_TTL_MINUTES: '4' } as NodeJS.ProcessEnv),
    ).toThrow(/PASSWORD_RESET_TTL_MINUTES/);
    expect(() =>
      loadEnv({ ...BASE, PASSWORD_RESET_TTL_MINUTES: '1441' } as NodeJS.ProcessEnv),
    ).toThrow(/PASSWORD_RESET_TTL_MINUTES/);
  });

  it('rejects test or development EMAIL_PROVIDER in production', () => {
    expect(() =>
      loadEnv({ ...BASE, NODE_ENV: 'production', EMAIL_PROVIDER: 'test' } as NodeJS.ProcessEnv),
    ).toThrow(/EMAIL_PROVIDER/);
    expect(() =>
      loadEnv({ ...BASE, NODE_ENV: 'production', EMAIL_PROVIDER: 'development' } as NodeJS.ProcessEnv),
    ).toThrow(/EMAIL_PROVIDER/);
  });
});
