import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  NotificationExternalStatus,
  Prisma,
  UserRole,
  UserStatus,
} from '@prisma/client';
import {
  type MarkNotificationsReadRequest,
  MarkNotificationsReadRequestSchema,
  type NotificationItem,
  NotificationListQuerySchema,
  type NotificationListResponse,
  type NotificationRecipientRole,
  type UnreadCountResponse,
} from '@revendo/contracts';
import { getCorrelationId } from '../common/logging/correlation.context';
import { logStructured } from '../common/logging/structured-logger';
import { PrismaService } from '../database/prisma.service';
import { OutboxService } from '../outbox/outbox.service';

export interface CreateNotificationInput {
  recipientUserId: string;
  recipientRole: NotificationRecipientRole;
  type: string;
  title: string;
  body: string;
  metadata?: Record<string, unknown> | null;
  entityType?: string | null;
  entityId?: string | null;
  dedupeKey: string;
  correlationId?: string | null;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outboxService: OutboxService,
  ) {}

  /**
   * Publishes a notification event to the transactional outbox inside an existing DB transaction.
   */
  async enqueueNotificationInTx(
    tx: Prisma.TransactionClient,
    input: CreateNotificationInput,
  ): Promise<{ outboxEventId: string; deduplicated: boolean }> {
    const res = await this.outboxService.recordEvent(tx, {
      eventType: `notification.${input.type.toLowerCase()}`,
      aggregateType: input.entityType ?? 'Notification',
      aggregateId: input.entityId ?? input.recipientUserId,
      queueName: 'notifications',
      dedupeKey: `notif-outbox:${input.dedupeKey}`,
      correlationId: input.correlationId ?? getCorrelationId() ?? null,
      payload: {
        recipientUserId: input.recipientUserId,
        recipientRole: input.recipientRole,
        type: input.type,
        title: input.title,
        body: input.body,
        metadata: input.metadata ?? null,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        dedupeKey: input.dedupeKey,
      },
    });
    return { outboxEventId: res.id, deduplicated: res.deduplicated };
  }

  /**
   * Idempotently persists an in-app notification using dedupeKey.
   * Safe under at-least-once delivery and job retries.
   */
  async createNotificationIdempotent(
    input: CreateNotificationInput,
  ): Promise<{ notification: NotificationItem; deduplicated: boolean }> {
    const correlationId = input.correlationId ?? getCorrelationId() ?? null;
    try {
      const created = await this.prisma.notification.create({
        data: {
          recipientUserId: input.recipientUserId,
          recipientRole: input.recipientRole,
          type: input.type,
          title: input.title.slice(0, 200),
          body: input.body.slice(0, 1000),
          metadata:
            input.metadata && typeof input.metadata === 'object'
              ? (input.metadata as Prisma.InputJsonValue)
              : Prisma.JsonNull,
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
          dedupeKey: input.dedupeKey,
          emailStatus: NotificationExternalStatus.NOT_APPLICABLE,
          correlationId,
        },
      });

      logStructured(this.logger, 'info', {
        event: 'notification.created',
        module: 'NotificationsService',
        correlationId,
        aggregateType: input.entityType ?? 'Notification',
        aggregateId: input.entityId ?? created.id,
        eventType: input.type,
        outcome: 'created',
      });

      return { notification: this.toDto(created), deduplicated: false };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const existing = await this.prisma.notification.findUnique({
          where: { dedupeKey: input.dedupeKey },
        });
        if (existing) {
          return { notification: this.toDto(existing), deduplicated: true };
        }
      }
      throw err;
    }
  }

  async notifyAdmins(input: Omit<CreateNotificationInput, 'recipientUserId' | 'recipientRole'>): Promise<number> {
    const admins = await this.prisma.user.findMany({
      where: {
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      },
      select: { id: true },
    });

    let count = 0;
    for (const admin of admins) {
      const res = await this.createNotificationIdempotent({
        ...input,
        recipientUserId: admin.id,
        recipientRole: 'ADMIN',
        dedupeKey: `${input.dedupeKey}:admin:${admin.id}`,
      });
      if (!res.deduplicated) count++;
    }
    return count;
  }

  async listForUser(
    userId: string,
    queryInput: unknown,
  ): Promise<NotificationListResponse> {
    const parsed = NotificationListQuerySchema.safeParse(queryInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid notification query parameters',
      );
    }

    const { page, pageSize, unreadOnly, role } = parsed.data;
    const where: Prisma.NotificationWhereInput = {
      recipientUserId: userId,
      ...(unreadOnly ? { isRead: false } : {}),
      ...(role ? { recipientRole: role } : {}),
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.notification.count({ where }),
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      data: rows.map((r) => this.toDto(r)),
      page,
      pageSize,
      total,
    };
  }

  async getUnreadCount(userId: string): Promise<UnreadCountResponse> {
    const unreadCount = await this.prisma.notification.count({
      where: {
        recipientUserId: userId,
        isRead: false,
      },
    });
    return { unreadCount };
  }

  async getNotificationForUser(
    userId: string,
    notificationId: string,
  ): Promise<NotificationItem> {
    const row = await this.prisma.notification.findFirst({
      where: {
        id: notificationId,
        recipientUserId: userId,
      },
    });
    if (!row) {
      throw new NotFoundException('Notification not found');
    }
    return this.toDto(row);
  }

  async markOneRead(
    userId: string,
    notificationId: string,
  ): Promise<NotificationItem> {
    const existing = await this.prisma.notification.findFirst({
      where: {
        id: notificationId,
        recipientUserId: userId,
      },
    });
    if (!existing) {
      throw new NotFoundException('Notification not found');
    }
    if (existing.isRead) {
      return this.toDto(existing);
    }

    const updated = await this.prisma.notification.update({
      where: { id: existing.id },
      data: {
        isRead: true,
        readAt: new Date(),
      },
    });
    return this.toDto(updated);
  }

  async markManyRead(
    userId: string,
    rawBody: unknown,
  ): Promise<{ updatedCount: number }> {
    const parsed = MarkNotificationsReadRequestSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid mark-read request payload',
      );
    }

    const dto: MarkNotificationsReadRequest = parsed.data;
    if (!dto.all && (!dto.ids || dto.ids.length === 0)) {
      throw new BadRequestException('Provide either ids or all=true');
    }

    const now = new Date();
    const where: Prisma.NotificationWhereInput = {
      recipientUserId: userId,
      isRead: false,
      ...(dto.all ? {} : { id: { in: dto.ids } }),
    };

    const res = await this.prisma.notification.updateMany({
      where,
      data: {
        isRead: true,
        readAt: now,
      },
    });

    return { updatedCount: res.count };
  }

  toDto(row: {
    id: string;
    recipientUserId: string;
    recipientRole: string;
    type: string;
    title: string;
    body: string;
    metadata: Prisma.JsonValue | null;
    entityType: string | null;
    entityId: string | null;
    isRead: boolean;
    readAt: Date | null;
    emailStatus: NotificationExternalStatus;
    createdAt: Date;
  }): NotificationItem {
    return {
      id: row.id,
      recipientUserId: row.recipientUserId,
      recipientRole: row.recipientRole as NotificationRecipientRole,
      type: row.type,
      title: row.title,
      body: row.body,
      metadata:
        row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : null,
      entityType: row.entityType,
      entityId: row.entityId,
      isRead: row.isRead,
      readAt: row.readAt?.toISOString() ?? null,
      emailStatus: row.emailStatus,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
