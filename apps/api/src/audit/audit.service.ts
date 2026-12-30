import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AdminAuditLogItem,
  AdminAuditLogListResponse,
  AdminListAuditLogsQuerySchema,
} from '@revendo/contracts';
import { PrismaService } from '../database/prisma.service';

const SAFE_SUMMARY_KEYS = new Set([
  'status',
  'moderationStatus',
  'lifecycleStatus',
  'reason',
  'moderationReason',
  'rejectionReason',
  'suspensionReason',
  'shopName',
  'name',
  'slug',
  'title',
  'purpose',
  'role',
  'fromStatus',
  'toStatus',
]);

function extractSafeSummary(
  before: Prisma.JsonValue | null,
  after: Prisma.JsonValue | null,
): Record<string, unknown> | null {
  const summary: Record<string, unknown> = {};
  const pick = (obj: Prisma.JsonValue | null, prefix: string) => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    for (const [k, v] of Object.entries(obj)) {
      if (!SAFE_SUMMARY_KEYS.has(k)) continue;
      if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        summary[`${prefix}${k}`] = v;
      }
    }
  };
  pick(before, 'before_');
  pick(after, '');
  return Object.keys(summary).length > 0 ? summary : null;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async listAuditLogsAdmin(queryInput: unknown): Promise<AdminAuditLogListResponse> {
    const parsed = AdminListAuditLogsQuerySchema.safeParse(queryInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid audit query parameters',
      );
    }

    const { page, pageSize, entityType, action, actorId, fromDate, toDate } = parsed.data;
    const createdAtFilter: Prisma.DateTimeFilter = {
      ...(fromDate ? { gte: new Date(fromDate) } : {}),
      ...(toDate ? { lte: new Date(toDate) } : {}),
    };
    const where: Prisma.AuditLogWhereInput = {
      ...(entityType ? { entityType } : {}),
      ...(action ? { action: { contains: action, mode: 'insensitive' } } : {}),
      ...(actorId ? { actorId } : {}),
      ...(fromDate || toDate ? { createdAt: createdAtFilter } : {}),
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          actorId: true,
          action: true,
          entityType: true,
          entityId: true,
          before: true,
          after: true,
          createdAt: true,
          actor: {
            select: {
              email: true,
              displayName: true,
            },
          },
        },
      }),
    ]);

    const data: AdminAuditLogItem[] = rows.map((row) => ({
      id: row.id,
      actorId: row.actorId,
      actorEmail: row.actor?.email ?? null,
      actorName: row.actor?.displayName ?? null,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      summary: extractSafeSummary(row.before, row.after),
      createdAt: row.createdAt.toISOString(),
    }));

    return { data, page, pageSize, total };
  }
}
