import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';

export interface GeneratedToken {
  /** Opaque high-entropy token returned to the caller (never persisted or logged). */
  rawToken: string;
  /** SHA-256 hex digest persisted in Session.tokenHash or AccountToken.tokenHash. */
  tokenHash: string;
}

/**
 * Cryptographic helper for opaque session, verification, and recovery tokens.
 * Raw tokens are 256-bit CSPRNG values; only their SHA-256 hex digests are stored.
 */
@Injectable()
export class TokenHasherService {
  generateToken(): GeneratedToken {
    const rawToken = randomBytes(32).toString('base64url');
    return {
      rawToken,
      tokenHash: this.hashToken(rawToken),
    };
  }

  hashToken(rawToken: string): string {
    if (!rawToken) {
      throw new Error('Token must not be empty');
    }
    return createHash('sha256').update(rawToken, 'utf8').digest('hex');
  }
}
