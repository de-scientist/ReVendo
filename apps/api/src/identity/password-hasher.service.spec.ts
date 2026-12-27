import { PasswordHasherService } from './password-hasher.service';

describe('PasswordHasherService', () => {
  const hasher = new PasswordHasherService();

  it('hashes passwords with Argon2id and verifies matching plaintext', async () => {
    const password = 'nairobi-it-marketplace-2026';
    const hash1 = await hasher.hash(password);
    const hash2 = await hasher.hash(password);

    expect(hash1).toMatch(/^\$argon2id\$/);
    expect(hash1).not.toContain(password);
    expect(hash1).not.toBe(hash2); // random per-hash salt

    await expect(hasher.verify(hash1, password)).resolves.toBe(true);
    await expect(hasher.verify(hash1, 'wrong-password')).resolves.toBe(false);
  });

  it('rejects empty plaintext and malformed stored hashes safely', async () => {
    await expect(hasher.hash('')).rejects.toThrow('Password plaintext must not be empty');
    await expect(hasher.verify('not-a-valid-hash', 'anything')).resolves.toBe(false);
    await expect(hasher.verify('$argon2id$v=19$m=19456,t=2,p=1$bad$bad', '')).resolves.toBe(false);
  });
});
