import { UnauthorizedException } from '@nestjs/common';
import { loadEnv } from '../config/env';
import type { PrismaService } from '../database/prisma.service';
import type { EmailService } from '../email/email.service';
import { IdentityService } from '../identity/identity.service';
import { PasswordHasherService } from '../identity/password-hasher.service';
import { TokenHasherService } from '../identity/token-hasher.service';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';

describe('AuthService unit protections', () => {
  const env = loadEnv({
    DATABASE_URL: 'postgresql://revendo:revendo_local_only@localhost:5432/revendo',
    SESSION_SECRET: 's'.repeat(32),
    NODE_ENV: 'test',
  } as NodeJS.ProcessEnv);

  it('executes dummy Argon2id password verification when email is unknown', async () => {
    const prismaMock = {
      user: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;

    const passwordHasher = new PasswordHasherService();
    const verifySpy = jest.spyOn(passwordHasher, 'verify');
    const tokenHasher = new TokenHasherService();
    const identityService = new IdentityService(prismaMock);
    const sessionService = new SessionService(prismaMock, tokenHasher, identityService, env);
    const emailService = { sendVerificationEmail: jest.fn() } as unknown as EmailService;

    const authService = new AuthService(
      prismaMock,
      identityService,
      passwordHasher,
      tokenHasher,
      sessionService,
      emailService,
      env,
    );

    await expect(
      authService.login({ email: 'unknown@revendo.co.ke', password: 'wrong-password-123' }),
    ).rejects.toThrow(UnauthorizedException);

    expect(verifySpy).toHaveBeenCalledTimes(1);
    expect(verifySpy.mock.calls[0][0]).toMatch(/^\$argon2id\$/);
    expect(verifySpy.mock.calls[0][1]).toBe('wrong-password-123');
  });
});
