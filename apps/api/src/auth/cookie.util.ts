import type { CookieOptions } from 'express';
import { AppEnv, resolveCookieSecure } from '../config/env';

/** Parse an HTTP Cookie header into key/value pairs without throwing on malformed percent-encoding. */
export function parseCookies(header: string | undefined): Record<string, string> {
  if (!header) {
    return {};
  }
  const cookies: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

function baseCookieOptions(env: AppEnv): CookieOptions {
  return {
    httpOnly: true,
    sameSite: env.COOKIE_SAME_SITE,
    secure: resolveCookieSecure(env),
    path: '/',
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

export function buildSessionCookieOptions(env: AppEnv): CookieOptions {
  return {
    ...baseCookieOptions(env),
    maxAge: env.SESSION_TTL_HOURS * 3600 * 1000,
  };
}

export function buildClearCookieOptions(env: AppEnv): CookieOptions {
  return baseCookieOptions(env);
}

export function buildCsrfCookieOptions(env: AppEnv): CookieOptions {
  return {
    ...baseCookieOptions(env),
    maxAge: 24 * 3600 * 1000,
  };
}
