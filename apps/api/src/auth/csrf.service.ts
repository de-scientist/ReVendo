import { Inject, Injectable } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { APP_ENV } from '../config/app-config.module';
import { AppEnv, resolveCorsOrigins } from '../config/env';

/**
 * Signed double-submit CSRF protection paired with explicit origin allowlist validation.
 * Tokens are HMAC-SHA256 authenticated under SESSION_SECRET and bound to an HttpOnly cookie.
 */
@Injectable()
export class CsrfService {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  issueToken(): string {
    const nonce = randomBytes(32).toString('base64url');
    const sig = this.sign(nonce);
    return `${nonce}.${sig}`;
  }

  verifyToken(cookieToken: string | undefined, headerToken: string | undefined): boolean {
    if (!cookieToken || !headerToken) {
      return false;
    }
    const cookieBuf = Buffer.from(cookieToken, 'utf8');
    const headerBuf = Buffer.from(headerToken, 'utf8');
    if (cookieBuf.length !== headerBuf.length || !timingSafeEqual(cookieBuf, headerBuf)) {
      return false;
    }

    const parts = cookieToken.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return false;
    }

    const expectedSig = this.sign(parts[0]);
    const actualBuf = Buffer.from(parts[1], 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
  }

  isAllowedOrigin(originHeader: string | undefined, refererHeader: string | undefined): boolean {
    const allowed = new Set(resolveCorsOrigins(this.env));
    if (originHeader !== undefined) {
      const normalized = originHeader.trim();
      if (!normalized || normalized === 'null' || normalized === '*') {
        return false;
      }
      return allowed.has(normalized);
    }

    if (refererHeader !== undefined) {
      try {
        const refererOrigin = new URL(refererHeader).origin;
        return allowed.has(refererOrigin);
      } catch {
        return false;
      }
    }

    return true;
  }

  private sign(nonce: string): string {
    return createHmac('sha256', this.env.SESSION_SECRET)
      .update(`csrf:${nonce}`, 'utf8')
      .digest('base64url');
  }
}
