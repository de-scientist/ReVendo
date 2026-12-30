import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SellerStatus, UserRole, UserStatus } from '@prisma/client';
import {
  ADMIN_PERMISSIONS,
  AccountCapability,
  AdminPermission,
  PublicUser,
  normalizeEmail,
} from '@revendo/contracts';
import { PrismaService } from '../database/prisma.service';

/**
 * Safe Prisma projection for User queries.
 * Explicitly omits passwordHash and internal lifecycle/security timestamps.
 */
export const SAFE_USER_SELECT = {
  id: true,
  email: true,
  phone: true,
  displayName: true,
  role: true,
  adminPermissionScope: true,
  status: true,
  emailVerifiedAt: true,
  phoneVerifiedAt: true,
  createdAt: true,
  updatedAt: true,
  sellerProfile: {
    select: {
      status: true,
    },
  },
  adminPermissionGrants: {
    select: {
      permission: true,
    },
  },
} satisfies Prisma.UserSelect;

export type SafeUserRecord = Prisma.UserGetPayload<{ select: typeof SAFE_USER_SELECT }>;

export interface AssignPrivilegedRoleInput {
  targetUserId: string;
  newRole: UserRole;
  actorId: string;
  reason?: string;
  ip?: string;
  userAgent?: string;
}

/**
 * Canonical identity service (Phase 2.1).
 * Owns safe user projections, capability resolution, and protected role assignment.
 * Public registration, login, and role-management HTTP endpoints are excluded in Phase 2.1.
 */
@Injectable()
export class IdentityService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Derives active account capabilities from account status, privileged role,
   * and approved vendor status. Suspended, deactivated, or unverified accounts
   * hold no active capabilities.
   */
  resolveCapabilities(user: {
    status: UserStatus;
    role: UserRole;
    sellerProfile?: { status: SellerStatus } | null;
  }): AccountCapability[] {
    if (user.status !== UserStatus.ACTIVE) {
      return [];
    }

    const capabilities: AccountCapability[] = ['BUYER'];

    if (user.sellerProfile?.status === SellerStatus.APPROVED) {
      capabilities.push('VENDOR');
    }
    if (user.role === UserRole.SUPPORT) {
      capabilities.push('SUPPORT');
    }
    if (user.role === UserRole.ADMIN) {
      capabilities.push('ADMIN');
    }

    return capabilities;
  }

  toPublicUser(record: SafeUserRecord): PublicUser {
    const validPermissionSet = new Set<string>(ADMIN_PERMISSIONS);
    const adminPermissions =
      record.status === UserStatus.ACTIVE && record.role === UserRole.ADMIN
        ? record.adminPermissionGrants
            .map((g) => g.permission)
            .filter((p): p is AdminPermission => validPermissionSet.has(p))
        : [];

    return {
      id: record.id,
      email: record.email,
      phone: record.phone,
      displayName: record.displayName,
      role: record.role,
      status: record.status,
      capabilities: this.resolveCapabilities(record),
      adminPermissionScope: record.adminPermissionScope,
      adminPermissions,
      emailVerifiedAt: record.emailVerifiedAt ? record.emailVerifiedAt.toISOString() : null,
      phoneVerifiedAt: record.phoneVerifiedAt ? record.phoneVerifiedAt.toISOString() : null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  async findPublicById(id: string): Promise<PublicUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: SAFE_USER_SELECT,
    });
    return user ? this.toPublicUser(user) : null;
  }

  async findPublicByEmail(email: string): Promise<PublicUser | null> {
    const normalized = normalizeEmail(email);
    const user = await this.prisma.user.findUnique({
      where: { email: normalized },
      select: SAFE_USER_SELECT,
    });
    return user ? this.toPublicUser(user) : null;
  }

  /**
   * Trusted server-side operation for privileged role assignment.
   * Requires an active ADMIN actor and records an immutable AuditLog entry.
   */
  async assignPrivilegedRole(input: AssignPrivilegedRoleInput): Promise<PublicUser> {
    return this.prisma.$transaction(async (tx) => {
      const actor = await tx.user.findUnique({
        where: { id: input.actorId },
        select: { id: true, role: true, status: true },
      });

      if (!actor || actor.status !== UserStatus.ACTIVE || actor.role !== UserRole.ADMIN) {
        throw new ForbiddenException('Only an active administrator may assign account roles');
      }

      const target = await tx.user.findUnique({
        where: { id: input.targetUserId },
        select: { id: true, role: true },
      });

      if (!target) {
        throw new NotFoundException('Target user not found');
      }

      const updated = await tx.user.update({
        where: { id: target.id },
        data: { role: input.newRole },
        select: SAFE_USER_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'USER_ROLE_ASSIGNED',
          entityType: 'User',
          entityId: target.id,
          before: { role: target.role },
          after: { role: input.newRole, reason: input.reason ?? null },
          ip: input.ip ?? null,
          userAgent: input.userAgent ?? null,
        },
      });

      return this.toPublicUser(updated);
    });
  }
}
