import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

/**
 * Password hashing service using Argon2id (OWASP-recommended parameters).
 * Never stores or logs plaintext passwords.
 */
@Injectable()
export class PasswordHasherService {
  private readonly options: argon2.HashOptions = {
    type: argon2.argon2id,
    memoryCost: 19_456, // 19 MiB
    timeCost: 2,
    parallelism: 1,
  };

  async hash(plaintext: string): Promise<string> {
    if (!plaintext) {
      throw new Error('Password plaintext must not be empty');
    }
    return argon2.hash(plaintext, this.options);
  }

  async verify(storedHash: string, plaintext: string): Promise<boolean> {
    if (!storedHash || !plaintext) {
      return false;
    }
    try {
      return await argon2.verify(storedHash, plaintext);
    } catch {
      return false;
    }
  }
}
