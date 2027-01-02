import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AdminPermissionScope, UserRole } from '@prisma/client';
import type { PrismaService } from '../database/prisma.service';
import { AdminAccountsService } from './admin-accounts.service';

describe('AdminAccountsService security boundaries', () => {
  const service = new AdminAccountsService({} as PrismaService);

  it('prevents an administrator from suspending their own account', async () => {
    await expect(
      service.suspendAccount('admin_1', 'admin_1', { reason: 'Self-suspension attempt' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('prevents an administrator from modifying their own permissions (self-grant)', async () => {
    await expect(
      service.updateAdminPermissions('admin_1', 'admin_1', {
        adminPermissionScope: 'SCOPED',
        permissions: ['ADMIN_FINANCE_APPROVE'],
        note: 'Attempt self-grant',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects assigning administrative permissions to non-ADMIN accounts (role escalation)', async () => {
    const prismaMock = {
      $transaction: async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          user: {
            findUnique: jest.fn().mockResolvedValue({
              id: 'user_1',
              role: UserRole.USER,
              adminPermissionScope: AdminPermissionScope.SCOPED,
              adminPermissionGrants: [],
            }),
          },
        }),
    } as unknown as PrismaService;

    const svc = new AdminAccountsService(prismaMock);
    await expect(
      svc.updateAdminPermissions('admin_actor', 'user_1', {
        adminPermissionScope: 'SCOPED',
        permissions: ['ADMIN_ACCOUNT_READ'],
        note: 'Escalation test',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('transitions an UNSCOPED_LEGACY admin to SCOPED with explicit grants and audit log', async () => {
    const updateUser = jest.fn().mockResolvedValue({});
    const deleteGrants = jest.fn().mockResolvedValue({ count: 0 });
    const createGrants = jest.fn().mockResolvedValue({ count: 2 });
    const createAudit = jest.fn().mockResolvedValue({});

    const prismaMock = {
      $transaction: async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          user: {
            findUnique: jest.fn().mockResolvedValue({
              id: 'legacy_admin_1',
              role: UserRole.ADMIN,
              adminPermissionScope: AdminPermissionScope.UNSCOPED_LEGACY,
              adminPermissionGrants: [],
            }),
            update: updateUser,
          },
          adminPermissionGrant: {
            deleteMany: deleteGrants,
            createMany: createGrants,
          },
          auditLog: {
            create: createAudit,
          },
        }),
    } as unknown as PrismaService;

    const svc = new AdminAccountsService(prismaMock);
    jest.spyOn(svc, 'getAccountDetail').mockResolvedValue({
      id: 'legacy_admin_1',
      email: 'legacy@revendo.co.ke',
      displayName: 'Legacy Admin',
      phone: null,
      role: 'ADMIN',
      status: 'ACTIVE',
      emailVerifiedAt: null,
      lastLoginAt: null,
      suspendedAt: null,
      deactivatedAt: null,
      createdAt: new Date().toISOString(),
      activeSessionCount: 1,
      adminPermissionScope: 'SCOPED',
      adminPermissions: ['ADMIN_PLATFORM_READ', 'ADMIN_AUDIT_READ'],
      vendorProfile: null,
      sessions: [],
      recentAuditCount: 0,
    });

    const result = await svc.updateAdminPermissions('admin_actor', 'legacy_admin_1', {
      adminPermissionScope: 'SCOPED',
      permissions: ['ADMIN_PLATFORM_READ', 'ADMIN_AUDIT_READ'],
      note: 'Least-privilege migration to read-only auditor',
    });

    expect(updateUser).toHaveBeenCalledWith({
      where: { id: 'legacy_admin_1' },
      data: { adminPermissionScope: AdminPermissionScope.SCOPED },
    });
    expect(createGrants).toHaveBeenCalled();
    expect(createAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorId: 'admin_actor',
          action: 'ADMIN_PERMISSIONS_UPDATED',
          entityId: 'legacy_admin_1',
        }),
      }),
    );
    expect(result.adminPermissionScope).toBe('SCOPED');
  });
});
