import 'reflect-metadata';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { UserRole, UserStatus } from '@prisma/client';
import { OwnershipService } from '../authorization/ownership.service';
import { PrismaService } from '../database/prisma.service';
import { IdentityService } from '../identity/identity.service';
import { AccountService } from './account.service';

describe('AccountService', () => {
  const identityService = new IdentityService({} as PrismaService);
  const ownershipService = new OwnershipService();

  it('rejects invalid displayName in updateProfile before touching the database', async () => {
    const prisma = { $transaction: jest.fn() } as unknown as PrismaService;
    const service = new AccountService(prisma, identityService, ownershipService);

    await expect(service.updateProfile('user_1', { displayName: 'A' })).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('updates only displayName for ACTIVE user and records AuditLog', async () => {
    const now = new Date();
    const tx = {
      user: {
        findFirst: jest.fn().mockResolvedValue({ id: 'user_1', displayName: 'Old Name' }),
        update: jest.fn().mockResolvedValue({
          id: 'user_1',
          email: 'amina@revendo.co.ke',
          phone: '+254712345678',
          displayName: 'New Name',
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: now,
          phoneVerifiedAt: null,
          createdAt: now,
          updatedAt: now,
          sellerProfile: null,
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaService;

    const service = new AccountService(prisma, identityService, ownershipService);
    const updated = await service.updateProfile('user_1', { displayName: '  New Name  ' });

    expect(updated.displayName).toBe('New Name');
    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'user_1' },
        data: { displayName: 'New Name' },
      }),
    );
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorId: 'user_1',
          action: 'USER_PROFILE_UPDATED',
        }),
      }),
    );
  });

  it('throws 404 NotFoundException when revoking a session not owned by actorId', async () => {
    const tx = {
      session: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaService;

    const service = new AccountService(prisma, identityService, ownershipService);
    await expect(service.revokeOwnSession('user_a', 'session_belonging_to_user_b')).rejects.toThrow(
      NotFoundException,
    );
    expect(tx.session.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'session_belonging_to_user_b',
          userId: 'user_a',
          revokedAt: null,
        },
      }),
    );
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});
