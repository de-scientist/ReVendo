import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { AppEnv } from '../config/env';
import { loadEnv } from '../config/env';
import { buildClearCookieOptions, buildSessionCookieOptions, parseCookies } from './cookie.util';
import { CsrfGuard } from './csrf.guard';
import { CsrfService } from './csrf.service';

function makeEnv(overrides: Partial<Record<string, string>> = {}): AppEnv {
  const prodDefaults =
    overrides.NODE_ENV === 'production'
      ? {
          DATABASE_URL: 'postgresql://revendo:prod-secret-pass@db.internal:5432/revendo',
          WEB_ORIGIN: 'https://revendo.co.ke',
          REDIS_URL: 'rediss://:redis-pass@redis.internal:6379',
          SMTP_HOST: 'smtp.provider.example',
          SMTP_PORT: '587',
          CLOUDINARY_CLOUD_NAME: 'revendo-prod',
          CLOUDINARY_API_KEY: 'key',
          CLOUDINARY_API_SECRET: 'secret',
        }
      : {};
  return loadEnv({
    DATABASE_URL: 'postgresql://revendo:revendo_local_only@localhost:5432/revendo',
    SESSION_SECRET: 's'.repeat(32),
    WEB_ORIGIN: 'http://localhost:3000',
    ...prodDefaults,
    ...overrides,
  } as NodeJS.ProcessEnv);
}

describe('CsrfService & Cookie helpers', () => {
  it('issues and verifies HMAC-signed CSRF tokens with timing-safe checks', () => {
    const env = makeEnv();
    const csrf = new CsrfService(env);
    const token = csrf.issueToken();

    expect(csrf.verifyToken(token, token)).toBe(true);
    expect(csrf.verifyToken(token, undefined)).toBe(false);
    expect(csrf.verifyToken(undefined, token)).toBe(false);
    expect(csrf.verifyToken(token, `${token}tampered`)).toBe(false);
    expect(csrf.verifyToken('forged.sig', 'forged.sig')).toBe(false);
  });

  it('validates Origin and Referer against explicit CORS allowlist', () => {
    const env = makeEnv({ CORS_ORIGINS: 'http://localhost:3000,https://revendo.co.ke' });
    const csrf = new CsrfService(env);

    expect(csrf.isAllowedOrigin('http://localhost:3000', undefined)).toBe(true);
    expect(csrf.isAllowedOrigin('https://revendo.co.ke', undefined)).toBe(true);
    expect(csrf.isAllowedOrigin('https://evil.example', undefined)).toBe(false);
    expect(csrf.isAllowedOrigin('null', undefined)).toBe(false);
    expect(csrf.isAllowedOrigin('*', undefined)).toBe(false);
    expect(csrf.isAllowedOrigin(undefined, 'https://revendo.co.ke/login')).toBe(true);
    expect(csrf.isAllowedOrigin(undefined, 'https://evil.example/phish')).toBe(false);
  });

  it('parses cookies safely and builds matching session/clear cookie attributes', () => {
    expect(parseCookies('revendo_sid=abc%2B123; revendo_csrf=xyz.123')).toEqual({
      revendo_sid: 'abc+123',
      revendo_csrf: 'xyz.123',
    });
    expect(parseCookies(undefined)).toEqual({});

    const prodEnv = makeEnv({ NODE_ENV: 'production', COOKIE_DOMAIN: '.revendo.co.ke' });
    const setOpts = buildSessionCookieOptions(prodEnv);
    const clearOpts = buildClearCookieOptions(prodEnv);
    expect(setOpts.httpOnly).toBe(true);
    expect(setOpts.secure).toBe(true);
    expect(setOpts.sameSite).toBe('lax');
    expect(setOpts.path).toBe('/');
    expect(setOpts.domain).toBe('.revendo.co.ke');
    expect(clearOpts).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      domain: '.revendo.co.ke',
    });
  });

  it('CsrfGuard rejects missing token and untrusted origin', () => {
    const env = makeEnv();
    const csrf = new CsrfService(env);
    const guard = new CsrfGuard(csrf, env);

    const makeCtx = (headers: Record<string, string | undefined>): ExecutionContext =>
      ({
        switchToHttp: () => ({
          getRequest: () => ({ headers }),
        }),
      }) as unknown as ExecutionContext;

    expect(() => guard.canActivate(makeCtx({ origin: 'https://evil.example' }))).toThrow(
      ForbiddenException,
    );
    expect(() => guard.canActivate(makeCtx({ origin: 'http://localhost:3000' }))).toThrow(
      ForbiddenException,
    );

    const token = csrf.issueToken();
    expect(
      guard.canActivate(
        makeCtx({
          origin: 'http://localhost:3000',
          cookie: `${env.CSRF_COOKIE_NAME}=${token}`,
          'x-csrf-token': token,
        }),
      ),
    ).toBe(true);
  });
});
