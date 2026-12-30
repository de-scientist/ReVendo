import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AdminPermissionScope, Prisma, UserRole, UserStatus } from '@prisma/client';
import {
  ADMIN_PERMISSIONS,
  AdminAccountDetail,
  AdminAccountListQuerySchema,
  AdminAccountListResponse,
  AdminAccountSummary,
  AdminPermission,
  AdminUpdateAccountStatusSchema,
  AdminUpdatePermissionsSchema,
} from '@revendo/contracts';
import { PrismaService } from '../database/prisma.service';

const ADMIN_ACCOUNT_SELECT = {
  id: true,
  email: true,
  phone: true,
  displayName: true,
  role: true,
  adminPermissionScope: true,
  status: true,
  emailVerifiedAt: true,
  lastLoginAt: true,
  suspendedAt: true,
  deactivatedAt: true,
  createdAt: true,
  sellerProfile: {
    select: {
      id: true,
      shopName: true,
      status: true,
    },
  },
  adminPermissionGrants: {
    select: {
      permission: true,
    },
    orderBy: { permission: 'asc' as const },
  },
} satisfies Prisma.UserSelect;

@Injectable()
export class AdminAccountsService {
  constructor(private readonly prisma: PrismaService) {}

  private toSummary(
    row: Prisma.UserGetPayload<{ select: typeof ADMIN_ACCOUNT_SELECT }>,
    activeSessionCount: number,
  ): AdminAccountSummary {
    const validPerms = new Set<string>(ADMIN_PERMISSIONS);
    return {
      id: row.id,
      email: row.email,
      phone: row.phone,
      displayName: row.displayName,
      role: row.role,
      status: row.status,
      adminPermissionScope: row.adminPermissionScope,
      adminPermissions: row.adminPermissionGrants
        .map((g) => g.permission)
        .filter((p): p is AdminPermission => validPerms.has(p)),
      emailVerifiedAt: row.emailVerifiedAt ? row.emailVerifiedAt.toISOString() : null,
      lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
      suspendedAt: row.suspendedAt ? row.suspendedAt.toISOString() : null,
      deactivatedAt: row.deactivatedAt ? row.deactivatedAt.toISOString() : null,
      activeSessionCount,
      vendorProfile: row.sellerProfile
        ? {
            id: row.sellerProfile.id,
            shopName: row.sellerProfile.shopName,
            status: row.sellerProfile.status,
          }
        : null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listAccounts(queryInput: unknown): Promise<AdminAccountListResponse> {
    const parsed = AdminAccountListQuerySchema.safeParse(queryInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid account query parameters',
      );
    }

    const { page, pageSize, role, status, q } = parsed.data;
    const where: Prisma.UserWhereInput = {
      ...(role ? { role } : {}),
      ...(status ? { status } : {}),
      ...(q
        ? {
            OR: [
              { email: { contains: q, mode: 'insensitive' } },
              { displayName: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: ADMIN_ACCOUNT_SELECT,
      }),
    ]);

    const now = new Date();
    const sessionCounts =
      rows.length > 0
        ? await this.prisma.session.groupBy({
            by: ['userId'],
            where: {
              userId: { in: rows.map((r) => r.id) },
              revokedAt: null,
              expiresAt: { gt: now },
            },
            _count: { _all: true },
          })
        : [];
    const countMap = new Map(sessionCounts.map((s) => [s.userId, s._count._all]));

    return {
      data: rows.map((r) => this.toSummary(r, countMap.get(r.id) ?? 0)),
      page,
      pageSize,
      total,
    };
  }

  async getAccountDetail(userId: string): Promise<AdminAccountDetail> {
    const now = new Date();
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: ADMIN_ACCOUNT_SELECT,
    });
    if (!user) {
      throw new NotFoundException('Account not found');
    }

    const [sessions, recentAuditCount] = await Promise.all([
      this.prisma.session.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: {
          id: true,
          createdAt: true,
          expiresAt: true,
          revokedAt: true,
          userAgent: true,
          ip: true,
        },
      }),
      this.prisma.auditLog.count({
        where: { OR: [{ actorId: userId }, { entityType: 'User', entityId: userId }] },
      }),
    ]);

    const activeCount = sessions.filter((s) => !s.revokedAt && s.expiresAt > now).length;
    return {
      ...this.toSummary(user, activeCount),
      sessions: sessions.map((s) => ({
        id: s.id,
        createdAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        revokedAt: s.revokedAt ? s.revokedAt.toISOString() : null,
        userAgent: s.userAgent ?? null,
        ipAddress: s.ip ?? null,
      })),
      recentAuditCount,
    };
  }

  async suspendAccount(
    actorId: string,
    targetUserId: string,
    body: unknown,
  ): Promise<AdminAccountDetail> {
    const parsed = AdminUpdateAccountStatusSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid suspension input');
    }
    if (actorId === targetUserId) {
      throw new ForbiddenException('Administrators cannot suspend their own account');
    }

    await this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, status: true, role: true },
      });
      if (!target) throw new NotFoundException('Account not found');
      if (target.status !== UserStatus.ACTIVE) {
        throw new BadRequestException(`Cannot suspend account in status ${target.status}`);
      }

      const now = new Date();
      await tx.user.update({
        where: { id: targetUserId },
        data: { status: UserStatus.SUSPENDED, suspendedAt: now },
      });

      await tx.session.updateMany({
        where: { userId: targetUserId, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'ADMIN_ACCOUNT_SUSPENDED' },
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'ADMIN_ACCOUNT_SUSPENDED',
          entityType: 'User',
          entityId: targetUserId,
          before: { status: target.status },
          after: { status: UserStatus.SUSPENDED, reason: parsed.data.reason },
        },
      });
    });

    return this.getAccountDetail(targetUserId);
  }

  async reactivateAccount(
    actorId: string,
    targetUserId: string,
    body: unknown,
  ): Promise<AdminAccountDetail> {
    const parsed = AdminUpdateAccountStatusSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid reactivation input',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, status: true },
      });
      if (!target) throw new NotFoundException('Account not found');
      if (target.status !== UserStatus.SUSPENDED) {
        throw new BadRequestException(`Cannot reactivate account in status ${target.status}`);
      }

      await tx.user.update({
        where: { id: targetUserId },
        data: { status: UserStatus.ACTIVE, suspendedAt: null },
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'ADMIN_ACCOUNT_REACTIVATED',
          entityType: 'User',
          entityId: targetUserId,
          before: { status: target.status },
          after: { status: UserStatus.ACTIVE, reason: parsed.data.reason },
        },
      });
    });

    return this.getAccountDetail(targetUserId);
  }

  async revokeAllSessions(
    actorId: string,
    targetUserId: string,
    body: unknown,
  ): Promise<AdminAccountDetail> {
    const parsed = AdminUpdateAccountStatusSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Reason is required');
    }

    await this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { id: true },
      });
      if (!target) throw new NotFoundException('Account not found');

      const now = new Date();
      const result = await tx.session.updateMany({
        where: { userId: targetUserId, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'ADMIN_REVOKED' },
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'ADMIN_ACCOUNT_SESSIONS_REVOKED',
          entityType: 'User',
          entityId: targetUserId,
          after: { revokedCount: result.count, reason: parsed.data.reason },
        },
      });
    });

    return this.getAccountDetail(targetUserId);
  }

  async updateAdminPermissions(
    actorId: string,
    targetUserId: string,
    body: unknown,
  ): Promise<AdminAccountDetail> {
    const parsed = AdminUpdatePermissionsSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid permissions payload');
    }
    if (actorId === targetUserId) {
      throw new ForbiddenException('Administrators cannot modify their own permissions');
    }

    const uniquePermissions = Array.from(new Set(parsed.data.permissions));

    await this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: targetUserId },
        select: {
          id: true,
          role: true,
          adminPermissionScope: true,
          adminPermissionGrants: { select: { permission: true } },
        },
      });
      if (!target) throw new NotFoundException('Account not found');
      if (target.role !== UserRole.ADMIN) {
        throw new BadRequestException(
          'Granular administrative permissions may only be assigned to ADMIN accounts',
        );
      }

      const beforePermissions = target.adminPermissionGrants.map((g) => g.permission);

      await tx.user.update({
        where: { id: targetUserId },
        data: {
          adminPermissionScope:
            parsed.data.adminPermissionScope === 'SCOPED'
              ? AdminPermissionScope.SCOPED
              : AdminPermissionScope.UNSCOPED_LEGACY,
        },
      });

      await tx.adminPermissionGrant.deleteMany({
        where: { userId: targetUserId },
      });

      if (uniquePermissions.length > 0) {
        await tx.adminPermissionGrant.createMany({
          data: uniquePermissions.map((permission) => ({
            userId: targetUserId,
            permission,
            grantedById: actorId,
            note: parsed.data.note,
          })),
        });
      }

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'ADMIN_PERMISSIONS_UPDATED',
          entityType: 'User',
          entityId: targetUserId,
          before: {
            adminPermissionScope: target.adminPermissionScope,
            permissions: beforePermissions,
          },
          after: {
            adminPermissionScope: parsed.data.adminPermissionScope,
            permissions: uniquePermissions,
            reason: parsed.data.note,
          },
        },
      });
    });

    return this.getAccountDetail(targetUserId);
  }
}
