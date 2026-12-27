import { TokenHasherService } from './token-hasher.service';

describe('TokenHasherService', () => {
  const tokenHasher = new TokenHasherService();

  it('generates high-entropy opaque tokens and deterministic SHA-256 digests', () => {
    const first = tokenHasher.generateToken();
    const second = tokenHasher.generateToken();

    expect(first.rawToken).not.toBe(first.tokenHash);
    expect(first.rawToken).not.toBe(second.rawToken);
    expect(first.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(tokenHasher.hashToken(first.rawToken)).toBe(first.tokenHash);
  });

  it('rejects empty tokens', () => {
    expect(() => tokenHasher.hashToken('')).toThrow('Token must not be empty');
  });
});
