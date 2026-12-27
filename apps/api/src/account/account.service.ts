import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import {
  AccountSessionsResponse,
  AuthMessageResponse,
  PublicUser,
  UpdateAccountProfileRequestSchema,
} from '@revendo/contracts';
import type { RequestMetadata } from '../auth/auth.service';
import { OwnershipService } from '../authorization/ownership.service';
import { PrismaService } from '../database/prisma.service';
import { IdentityService, SAFE_USER_SELECT } from '../identity/identity.service';
import { UpdateAccountProfileDto } from './dto/account.dto';

@Injectable()
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identityService: IdentityService,
    private readonly ownershipService: OwnershipService,
  ) {}

  async getProfile(actorId: string): Promise<PublicUser> {
    const user = await this.prisma.user.findFirst({
      where: { id: actorId, status: UserStatus.ACTIVE },
      select: SAFE_USER_SELECT,
    });
    if (!user) {
      throw new NotFoundException('Account not found');
    }
    return this.identityService.toPublicUser(user);
  }

  async updateProfile(
    actorId: string,
    dto: UpdateAccountProfileDto,
    meta: RequestMetadata = {},
  ): Promise<PublicUser> {
    const parsed = UpdateAccountProfileRequestSchema.safeParse({
      displayName: dto.displayName,
    });
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid profile update');
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.user.findFirst({
        where: { id: actorId, status: UserStatus.ACTIVE },
        select: { id: true, displayName: true },
      });
      if (!existing) {
        throw new NotFoundException('Account not found');
      }

      const updated = await tx.user.update({
        where: { id: existing.id },
        data: { displayName: parsed.data.displayName },
        select: SAFE_USER_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'USER_PROFILE_UPDATED',
          entityType: 'User',
          entityId: actorId,
          before: { displayName: existing.displayName },
          after: { displayName: updated.displayName },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.identityService.toPublicUser(updated);
    });
  }

  async listOwnSessions(
    actorId: string,
    currentSessionId: string,
  ): Promise<AccountSessionsResponse> {
    const now = new Date();
    const sessions = await this.prisma.session.findMany({
      where: {
        userId: actorId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        ip: true,
        userAgent: true,
        expiresAt: true,
        lastUsedAt: true,
        createdAt: true,
      },
    });

    return {
      sessions: sessions.map((session) => ({
        id: session.id,
        ip: session.ip,
        userAgent: session.userAgent,
        expiresAt: session.expiresAt.toISOString(),
        lastUsedAt: session.lastUsedAt ? session.lastUsedAt.toISOString() : null,
        createdAt: session.createdAt.toISOString(),
        isCurrent: session.id === currentSessionId,
      })),
    };
  }

  async revokeOwnSession(
    actorId: string,
    sessionId: string,
    meta: RequestMetadata = {},
  ): Promise<AuthMessageResponse> {
    const trimmedId = sessionId.trim();
    if (!trimmedId || trimmedId.length > 30) {
      throw new NotFoundException('Session not found');
    }

    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.session.updateMany({
        where: {
          id: trimmedId,
          userId: actorId,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
          revokedReason: 'USER_SESSION_REVOKED',
        },
      });

      this.ownershipService.assertMutationCount(updated.count, 'Session');

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'USER_SESSION_REVOKED',
          entityType: 'Session',
          entityId: trimmedId,
          after: { revokedReason: 'USER_SESSION_REVOKED' },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return { message: 'Session revoked.' };
    });
  }
}
