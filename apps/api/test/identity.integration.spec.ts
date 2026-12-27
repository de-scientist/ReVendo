import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { AccountTokenPurpose, Prisma, SellerStatus, UserRole, UserStatus } from '@prisma/client';
import { PrismaService } from '../src/database/prisma.service';
import { IdentityService } from '../src/identity/identity.service';
import { PasswordHasherService } from '../src/identity/password-hasher.service';
import { TokenHasherService } from '../src/identity/token-hasher.service';

describe('Identity persistence & constraints (PostgreSQL)', () => {
  let prisma: PrismaService;
  let identityService: IdentityService;
  let passwordHasher: PasswordHasherService;
  let tokenHasher: TokenHasherService;
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();
    identityService = new IdentityService(prisma);
    passwordHasher = new PasswordHasherService();
    tokenHasher = new TokenHasherService();
  });

  afterEach(async () => {
    if (createdUserIds.length === 0) return;
    // Clean up test records in dependency order (SellerProfile & AuditLog use Restrict/SetNull).
    await prisma.auditLog.deleteMany({
      where: {
        OR: [{ actorId: { in: createdUserIds } }, { entityId: { in: createdUserIds } }],
      },
    });
    await prisma.sellerProfile.deleteMany({
      where: { userId: { in: createdUserIds } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: createdUserIds } },
    });
    createdUserIds.length = 0;
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  it('persists canonical User with defaults, hashed credentials, and safe public projection', async () => {
    const hash = await passwordHasher.hash('nairobi-secure-pass-2026');
    const suffix = Date.now().toString();
    const user = await prisma.user.create({
      data: {
        email: `buyer.${suffix}@revendo.co.ke`,
        phone: `+2547${suffix.slice(-8)}`,
        passwordHash: hash,
        displayName: 'Amina Hassan',
      },
    });
    createdUserIds.push(user.id);

    expect(user.role).toBe(UserRole.USER);
    expect(user.status).toBe(UserStatus.PENDING_VERIFICATION);

    const publicUser = await identityService.findPublicByEmail(`  BUYER.${suffix}@REVENDO.CO.KE `);
    expect(publicUser).not.toBeNull();
    expect(publicUser?.capabilities).toEqual([]);
    expect('passwordHash' in (publicUser as unknown as Record<string, unknown>)).toBe(false);
  });

  it('enforces unique email and phone constraints', async () => {
    const hash = await passwordHasher.hash('nairobi-secure-pass-2026');
    const suffix = `${Date.now()}1`;
    const email = `unique.${suffix}@revendo.co.ke`;
    const phone = `+2547${suffix.slice(-8)}`;

    const user = await prisma.user.create({
      data: { email, phone, passwordHash: hash, displayName: 'First User' },
    });
    createdUserIds.push(user.id);

    await expect(
      prisma.user.create({
        data: { email, passwordHash: hash, displayName: 'Dup Email' },
      }),
    ).rejects.toThrow(Prisma.PrismaClientKnownRequestError);

    await expect(
      prisma.user.create({
        data: { email: `other.${suffix}@revendo.co.ke`, phone, passwordHash: hash, displayName: 'Dup Phone' },
      }),
    ).rejects.toThrow(Prisma.PrismaClientKnownRequestError);
  });

  it('supports one-person-one-account vendor capability, hashed sessions, and single-use account tokens', async () => {
    const hash = await passwordHasher.hash('nairobi-secure-pass-2026');
    const suffix = `${Date.now()}2`;
    const user = await prisma.user.create({
      data: {
        email: `vendor.${suffix}@revendo.co.ke`,
        passwordHash: hash,
        displayName: 'Kamau Tech',
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    createdUserIds.push(user.id);

    await prisma.sellerProfile.create({
      data: {
        userId: user.id,
        shopName: 'Kamau Computers Nairobi',
        status: SellerStatus.APPROVED,
      },
    });

    const publicUser = await identityService.findPublicById(user.id);
    expect(publicUser?.capabilities).toEqual(['BUYER', 'VENDOR']);

    const sessionToken = tokenHasher.generateToken();
    const session = await prisma.session.create({
      data: {
        userId: user.id,
        tokenHash: sessionToken.tokenHash,
        expiresAt: new Date(Date.now() + 3_600_000),
        lastUsedAt: new Date(),
      },
    });
    expect(session.tokenHash).toBe(sessionToken.tokenHash);

    const verifyToken = tokenHasher.generateToken();
    const accountToken = await prisma.accountToken.create({
      data: {
        userId: user.id,
        purpose: AccountTokenPurpose.EMAIL_VERIFICATION,
        tokenHash: verifyToken.tokenHash,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    expect(accountToken.consumedAt).toBeNull();
  });

  it('enforces privileged role assignment through active ADMIN and writes AuditLog', async () => {
    const hash = await passwordHasher.hash('nairobi-secure-pass-2026');
    const suffix = `${Date.now()}3`;

    const admin = await prisma.user.create({
      data: {
        email: `admin.${suffix}@revendo.co.ke`,
        passwordHash: hash,
        displayName: 'Platform Admin',
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      },
    });
    const member = await prisma.user.create({
      data: {
        email: `member.${suffix}@revendo.co.ke`,
        passwordHash: hash,
        displayName: 'Support Candidate',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
      },
    });
    createdUserIds.push(admin.id, member.id);

    await expect(
      identityService.assignPrivilegedRole({
        targetUserId: admin.id,
        newRole: UserRole.ADMIN,
        actorId: member.id,
      }),
    ).rejects.toThrow(ForbiddenException);

    const updated = await identityService.assignPrivilegedRole({
      targetUserId: member.id,
      newRole: UserRole.SUPPORT,
      actorId: admin.id,
      reason: 'Onboarded to support desk',
    });

    expect(updated.role).toBe(UserRole.SUPPORT);
    expect(updated.capabilities).toEqual(['BUYER', 'SUPPORT']);

    const logs = await prisma.auditLog.findMany({
      where: { entityType: 'User', entityId: member.id, action: 'USER_ROLE_ASSIGNED' },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0].actorId).toBe(admin.id);
  });
});
