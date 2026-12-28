import 'reflect-metadata';
import { ForbiddenException, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SellerStatus, UserRole, UserStatus } from '@prisma/client';
import { AppModule } from '../app.module';
import { PrismaService } from '../database/prisma.service';
import { IdentityModule } from './identity.module';
import { IdentityService, SAFE_USER_SELECT } from './identity.service';
import { PasswordHasherService } from './password-hasher.service';
import { TokenHasherService } from './token-hasher.service';

describe('IdentityModule & IdentityService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('initializes IdentityModule with expected DI providers in AppModule', async () => {
    process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ?? 'postgresql://revendo:revendo@localhost:5432/revendo_test';
    process.env.SESSION_SECRET =
      process.env.SESSION_SECRET ?? 'unit-test-session-secret-32-chars!!';

    jest.spyOn(PrismaService.prototype, '$connect').mockResolvedValue(undefined);
    jest.spyOn(PrismaService.prototype, '$disconnect').mockResolvedValue(undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
    try {
      const identityModule = app.select(IdentityModule);
      expect(identityModule.get(IdentityService)).toBeInstanceOf(IdentityService);
      expect(identityModule.get(PasswordHasherService)).toBeInstanceOf(PasswordHasherService);
      expect(identityModule.get(TokenHasherService)).toBeInstanceOf(TokenHasherService);
    } finally {
      await app.close();
    }
  });

  it('never includes passwordHash in SAFE_USER_SELECT', () => {
    expect('passwordHash' in SAFE_USER_SELECT).toBe(false);
  });

  it('resolves capabilities according to lifecycle status, role, and vendor approval', () => {
    const service = new IdentityService({} as PrismaService);

    expect(
      service.resolveCapabilities({
        status: UserStatus.PENDING_VERIFICATION,
        role: UserRole.USER,
        sellerProfile: { status: SellerStatus.APPROVED },
      }),
    ).toEqual([]);

    expect(
      service.resolveCapabilities({
        status: UserStatus.SUSPENDED,
        role: UserRole.ADMIN,
        sellerProfile: null,
      }),
    ).toEqual([]);

    expect(
      service.resolveCapabilities({
        status: UserStatus.ACTIVE,
        role: UserRole.USER,
        sellerProfile: null,
      }),
    ).toEqual(['BUYER']);

    expect(
      service.resolveCapabilities({
        status: UserStatus.ACTIVE,
        role: UserRole.USER,
        sellerProfile: { status: SellerStatus.PENDING },
      }),
    ).toEqual(['BUYER']);

    expect(
      service.resolveCapabilities({
        status: UserStatus.ACTIVE,
        role: UserRole.USER,
        sellerProfile: { status: SellerStatus.APPROVED },
      }),
    ).toEqual(['BUYER', 'VENDOR']);

    expect(
      service.resolveCapabilities({
        status: UserStatus.ACTIVE,
        role: UserRole.SUPPORT,
        sellerProfile: { status: SellerStatus.APPROVED },
      }),
    ).toEqual(['BUYER', 'VENDOR', 'SUPPORT']);

    expect(
      service.resolveCapabilities({
        status: UserStatus.ACTIVE,
        role: UserRole.ADMIN,
        sellerProfile: null,
      }),
    ).toEqual(['BUYER', 'ADMIN']);
  });

  it('blocks non-admin actors from assigning privileged roles', async () => {
    const mockTx = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user_1',
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
        }),
      },
    };
    const mockPrisma = {
      $transaction: jest.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
    } as unknown as PrismaService;

    const service = new IdentityService(mockPrisma);

    await expect(
      service.assignPrivilegedRole({
        targetUserId: 'user_2',
        newRole: UserRole.ADMIN,
        actorId: 'user_1',
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
