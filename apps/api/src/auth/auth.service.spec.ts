import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { AccountTokenPurpose, UserStatus } from '@prisma/client';
import { THROTTLER_LIMIT, THROTTLER_TTL } from '@nestjs/throttler/dist/throttler.constants';
import { loadEnv } from '../config/env';
import type { PrismaService } from '../database/prisma.service';
import type { EmailService } from '../email/email.service';
import { IdentityService } from '../identity/identity.service';
import { PasswordHasherService } from '../identity/password-hasher.service';
import { TokenHasherService } from '../identity/token-hasher.service';
import { AuthController } from './auth.controller';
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

  describe('Phase 2.4 password recovery & verification resend unit tests', () => {
    function buildService(overrides?: {
      prisma?: Partial<PrismaService>;
      emailService?: Partial<EmailService>;
    }) {
      const prismaMock = {
        user: {
          findUnique: jest.fn(),
        },
        auditLog: {
          create: jest.fn().mockResolvedValue({ id: 'audit_1' }),
        },
        $transaction: jest.fn(),
        ...overrides?.prisma,
      } as unknown as PrismaService;

      const passwordHasher = new PasswordHasherService();
      const tokenHasher = new TokenHasherService();
      const identityService = new IdentityService(prismaMock);
      const sessionService = new SessionService(prismaMock, tokenHasher, identityService, env);
      const emailService = {
        sendVerificationEmail: jest.fn().mockResolvedValue({ accepted: true, provider: 'test' }),
        sendPasswordResetEmail: jest.fn().mockResolvedValue({ accepted: true, provider: 'test' }),
        ...overrides?.emailService,
      } as unknown as EmailService;

      const authService = new AuthService(
        prismaMock,
        identityService,
        passwordHasher,
        tokenHasher,
        sessionService,
        emailService,
        env,
      );

      return { authService, prismaMock, passwordHasher, tokenHasher, sessionService, emailService };
    }

    it('returns identical generic response for unknown and ineligible accounts on password reset request', async () => {
      const { authService, prismaMock, emailService } = buildService();
      (prismaMock.user.findUnique as jest.Mock).mockResolvedValueOnce(null);
      const unknownRes = await authService.requestPasswordReset({ email: 'unknown@revendo.co.ke' });

      (prismaMock.user.findUnique as jest.Mock).mockResolvedValueOnce({
        id: 'u_pending',
        email: 'pending@revendo.co.ke',
        displayName: 'Pending',
        status: UserStatus.PENDING_VERIFICATION,
      });
      const pendingRes = await authService.requestPasswordReset({ email: 'pending@revendo.co.ke' });

      (prismaMock.user.findUnique as jest.Mock).mockResolvedValueOnce({
        id: 'u_suspended',
        email: 'suspended@revendo.co.ke',
        displayName: 'Suspended',
        status: UserStatus.SUSPENDED,
      });
      const suspendedRes = await authService.requestPasswordReset({
        email: 'suspended@revendo.co.ke',
      });

      expect(unknownRes).toEqual(pendingRes);
      expect(unknownRes).toEqual(suspendedRes);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
      expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it('issues hashed reset token, revokes prior reset tokens, and tolerates email transport failure', async () => {
      const txMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        user: {
          findUnique: jest.fn().mockResolvedValue({ id: 'u_1', status: UserStatus.ACTIVE }),
        },
        accountToken: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          create: jest.fn().mockResolvedValue({ id: 'tok_1' }),
        },
        auditLog: {
          create: jest.fn().mockResolvedValue({ id: 'aud_1' }),
        },
      };

      const { authService, prismaMock, emailService } = buildService({
        emailService: {
          sendPasswordResetEmail: jest.fn().mockRejectedValue(new Error('SMTP down')),
        },
      });

      (prismaMock.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'u_1',
        email: 'buyer@revendo.co.ke',
        displayName: 'Buyer',
        status: UserStatus.ACTIVE,
      });
      (prismaMock.$transaction as jest.Mock).mockImplementation((cb: (tx: unknown) => unknown) =>
        cb(txMock),
      );

      const res = await authService.requestPasswordReset({ email: '  BUYER@ReVendo.CO.KE  ' });
      expect(res.message).toBeDefined();
      expect(txMock.accountToken.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: 'u_1',
            purpose: AccountTokenPurpose.PASSWORD_RESET,
          }),
        }),
      );
      expect(txMock.accountToken.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'u_1',
            purpose: AccountTokenPurpose.PASSWORD_RESET,
            tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
          }),
        }),
      );
      expect(txMock.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ action: 'PASSWORD_RESET_REQUESTED', actorId: 'u_1' }),
        }),
      );
      expect(emailService.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    });

    it('rejects expired, revoked, consumed, wrong-purpose, and concurrent reset tokens', async () => {
      const { authService, prismaMock, tokenHasher } = buildService();
      const { rawToken, tokenHash } = tokenHasher.generateToken();

      const cases = [
        { name: 'missing', record: null, updateCount: 0 },
        {
          name: 'wrong purpose',
          record: {
            id: 't1',
            userId: 'u1',
            purpose: AccountTokenPurpose.EMAIL_VERIFICATION,
            expiresAt: new Date(Date.now() + 60_000),
            consumedAt: null,
            revokedAt: null,
            user: { id: 'u1', status: UserStatus.ACTIVE },
          },
          updateCount: 0,
        },
        {
          name: 'revoked',
          record: {
            id: 't1',
            userId: 'u1',
            purpose: AccountTokenPurpose.PASSWORD_RESET,
            expiresAt: new Date(Date.now() + 60_000),
            consumedAt: null,
            revokedAt: new Date(),
            user: { id: 'u1', status: UserStatus.ACTIVE },
          },
          updateCount: 0,
        },
        {
          name: 'consumed',
          record: {
            id: 't1',
            userId: 'u1',
            purpose: AccountTokenPurpose.PASSWORD_RESET,
            expiresAt: new Date(Date.now() + 60_000),
            consumedAt: new Date(),
            revokedAt: null,
            user: { id: 'u1', status: UserStatus.ACTIVE },
          },
          updateCount: 0,
        },
        {
          name: 'expired',
          record: {
            id: 't1',
            userId: 'u1',
            purpose: AccountTokenPurpose.PASSWORD_RESET,
            expiresAt: new Date(Date.now() - 1_000),
            consumedAt: null,
            revokedAt: null,
            user: { id: 'u1', status: UserStatus.ACTIVE },
          },
          updateCount: 0,
        },
        {
          name: 'concurrent consumption',
          record: {
            id: 't1',
            userId: 'u1',
            purpose: AccountTokenPurpose.PASSWORD_RESET,
            expiresAt: new Date(Date.now() + 60_000),
            consumedAt: null,
            revokedAt: null,
            user: { id: 'u1', status: UserStatus.ACTIVE },
          },
          updateCount: 0,
        },
      ];

      for (const c of cases) {
        const txMock = {
          accountToken: {
            findUnique: jest.fn().mockResolvedValue(c.record),
            updateMany: jest.fn().mockResolvedValue({ count: c.updateCount }),
          },
        };
        (prismaMock.$transaction as jest.Mock).mockImplementation((cb: (tx: unknown) => unknown) =>
          cb(txMock),
        );

        await expect(
          authService.completePasswordReset({
            token: rawToken,
            password: 'new-strong-password-2026',
          }),
        ).rejects.toThrow(BadRequestException);

        expect(txMock.accountToken.findUnique).toHaveBeenCalledWith(
          expect.objectContaining({ where: { tokenHash } }),
        );
      }
    });

    it('hashes new password, consumes token, revokes sessions, and audits on reset completion', async () => {
      const { authService, prismaMock, tokenHasher } = buildService();
      const { rawToken } = tokenHasher.generateToken();

      const txMock = {
        accountToken: {
          findUnique: jest.fn().mockResolvedValue({
            id: 't_ok',
            userId: 'u_ok',
            purpose: AccountTokenPurpose.PASSWORD_RESET,
            expiresAt: new Date(Date.now() + 60_000),
            consumedAt: null,
            revokedAt: null,
            user: { id: 'u_ok', status: UserStatus.ACTIVE },
          }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        user: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 2 }),
        },
        auditLog: {
          create: jest.fn().mockResolvedValue({ id: 'aud_ok' }),
        },
      };
      (prismaMock.$transaction as jest.Mock).mockImplementation((cb: (tx: unknown) => unknown) =>
        cb(txMock),
      );

      const res = await authService.completePasswordReset({
        token: rawToken,
        password: 'new-strong-password-2026',
      });

      expect(res.message).toMatch(/reset successfully/i);
      expect(txMock.user.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'u_ok', status: UserStatus.ACTIVE },
          data: { passwordHash: expect.stringMatching(/^\$argon2id\$/) },
        }),
      );
      expect(txMock.session.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'u_ok', revokedAt: null },
          data: expect.objectContaining({ revokedReason: 'PASSWORD_RESET' }),
        }),
      );
      expect(txMock.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: 'PASSWORD_RESET_SUCCEEDED',
            after: { revokedSessionsCount: 2 },
          }),
        }),
      );
    });

    it('records VERIFICATION_EMAIL_RESEND_FAILED when transport does not accept delivery', async () => {
      const txMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        user: {
          findUnique: jest
            .fn()
            .mockResolvedValue({ id: 'u_pend', status: UserStatus.PENDING_VERIFICATION }),
        },
        accountToken: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          create: jest.fn().mockResolvedValue({ id: 'tok_v' }),
        },
        auditLog: {
          create: jest.fn().mockResolvedValue({ id: 'aud_v' }),
        },
      };
      const { authService, prismaMock } = buildService({
        emailService: {
          sendVerificationEmail: jest
            .fn()
            .mockResolvedValue({ accepted: false, provider: 'smtp-unconfigured' }),
        },
      });
      (prismaMock.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'u_pend',
        email: 'pending@revendo.co.ke',
        displayName: 'Pending',
        status: UserStatus.PENDING_VERIFICATION,
      });
      (prismaMock.$transaction as jest.Mock).mockImplementation((cb: (tx: unknown) => unknown) =>
        cb(txMock),
      );

      const res = await authService.resendVerificationEmail({ email: 'pending@revendo.co.ke' });
      expect(res.message).toBeDefined();
      expect(prismaMock.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: 'VERIFICATION_EMAIL_RESEND_FAILED',
            actorId: 'u_pend',
          }),
        }),
      );
    });

    it('configures strict rate limits on Phase 2.4 controller endpoints', () => {
      const proto = AuthController.prototype;
      expect(Reflect.getMetadata(`${THROTTLER_LIMIT}default`, proto.requestPasswordReset)).toBe(3);
      expect(Reflect.getMetadata(`${THROTTLER_TTL}default`, proto.requestPasswordReset)).toBe(
        60_000,
      );
      expect(Reflect.getMetadata(`${THROTTLER_LIMIT}default`, proto.completePasswordReset)).toBe(5);
      expect(Reflect.getMetadata(`${THROTTLER_TTL}default`, proto.completePasswordReset)).toBe(
        60_000,
      );
      expect(Reflect.getMetadata(`${THROTTLER_LIMIT}default`, proto.resendVerificationEmail)).toBe(
        3,
      );
      expect(Reflect.getMetadata(`${THROTTLER_TTL}default`, proto.resendVerificationEmail)).toBe(
        60_000,
      );
    });
  });

  it('executes dummy Argon2id verification on duplicate registration to prevent timing enumeration', async () => {
    const prismaMock = {
      user: {
        findFirst: jest.fn().mockResolvedValue({ id: 'existing_user' }),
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

    const res = await authService.register({
      email: 'existing@revendo.co.ke',
      password: 'nairobi-secure-pass-2026',
      displayName: 'Existing User',
    });

    expect(res.message).toBe(
      'If the registration details are eligible, a verification email has been sent.',
    );
    expect(verifySpy).toHaveBeenCalledTimes(1);
    expect(verifySpy.mock.calls[0][0]).toMatch(/^\$argon2id\$/);
    expect(emailService.sendVerificationEmail).not.toHaveBeenCalled();
  });
});
