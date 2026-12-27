import { Inject, Injectable } from '@nestjs/common';
import { Prisma, UserStatus } from '@prisma/client';
import type { PublicUser } from '@revendo/contracts';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { IdentityService, SAFE_USER_SELECT } from '../identity/identity.service';
import { TokenHasherService } from '../identity/token-hasher.service';

const LAST_USED_UPDATE_INTERVAL_MS = 5 * 60 * 1000;

export interface AuthenticatedContext {
  sessionId: string;
  user: PublicUser;
}

export interface CreateSessionInput {
  userId: string;
  ip?: string;
  userAgent?: string;
}

export interface CreatedSession {
  sessionId: string;
  rawToken: string;
  expiresAt: Date;
}

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokenHasher: TokenHasherService,
    private readonly identityService: IdentityService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async createSession(
    tx: Prisma.TransactionClient,
    input: CreateSessionInput,
  ): Promise<CreatedSession> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.env.SESSION_TTL_HOURS * 3600 * 1000);
    const { rawToken, tokenHash } = this.tokenHasher.generateToken();

    const session = await tx.session.create({
      data: {
        userId: input.userId,
        tokenHash,
        ip: input.ip ?? null,
        userAgent: input.userAgent ?? null,
        expiresAt,
        lastUsedAt: now,
      },
      select: { id: true, expiresAt: true },
    });

    return {
      sessionId: session.id,
      rawToken,
      expiresAt: session.expiresAt,
    };
  }

  async validateSession(rawToken: string): Promise<AuthenticatedContext | null> {
    if (!rawToken) {
      return null;
    }

    const tokenHash = this.tokenHasher.hashToken(rawToken);
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        expiresAt: true,
        lastUsedAt: true,
        revokedAt: true,
        user: {
          select: SAFE_USER_SELECT,
        },
      },
    });

    if (!session || session.revokedAt !== null) {
      return null;
    }

    const now = new Date();
    if (session.expiresAt <= now) {
      return null;
    }

    if (session.user.status !== UserStatus.ACTIVE) {
      return null;
    }

    const shouldTouchLastUsed =
      !session.lastUsedAt ||
      now.getTime() - session.lastUsedAt.getTime() >= LAST_USED_UPDATE_INTERVAL_MS;

    if (shouldTouchLastUsed) {
      await this.prisma.session
        .updateMany({
          where: { id: session.id, revokedAt: null },
          data: { lastUsedAt: now },
        })
        .catch(() => undefined);
    }

    return {
      sessionId: session.id,
      user: this.identityService.toPublicUser(session.user),
    };
  }

  async revokeSessionByRawToken(
    rawToken: string,
    reason: string,
    meta?: { ip?: string; userAgent?: string },
  ): Promise<boolean> {
    if (!rawToken) {
      return false;
    }

    const tokenHash = this.tokenHasher.hashToken(rawToken);
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.session.findUnique({
        where: { tokenHash },
        select: { id: true, userId: true, revokedAt: true },
      });

      if (!existing || existing.revokedAt !== null) {
        return false;
      }

      const updated = await tx.session.updateMany({
        where: { id: existing.id, revokedAt: null },
        data: { revokedAt: now, revokedReason: reason },
      });

      if (updated.count === 1) {
        await tx.auditLog.create({
          data: {
            actorId: existing.userId,
            action: 'USER_LOGOUT',
            entityType: 'Session',
            entityId: existing.id,
            after: { revokedReason: reason },
            ip: meta?.ip ?? null,
            userAgent: meta?.userAgent ?? null,
          },
        });
        return true;
      }

      return false;
    });
  }

  async revokeAllUserSessions(
    tx: Prisma.TransactionClient,
    userId: string,
    reason: string,
    now: Date = new Date(),
  ): Promise<number> {
    const result = await tx.session.updateMany({
      where: {
        userId,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
        revokedReason: reason,
      },
    });
    return result.count;
  }
}
