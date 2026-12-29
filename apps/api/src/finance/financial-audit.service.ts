import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { redactSensitive } from '../common/logging/redact.util';
import { PrismaService } from '../database/prisma.service';
import type { FinanceDbClient } from './finance.constants';

export interface RecordFinancialAuditParams {
  actorId?: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
  reason?: string | null;
  correlationId?: string | null;
}

@Injectable()
export class FinancialAuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(
    db: FinanceDbClient,
    params: RecordFinancialAuditParams,
  ): Promise<void> {
    await db.financialAuditLog.create({
      data: {
        actorId: params.actorId ?? null,
        actorRole: params.actorRole,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        beforeState: params.beforeState
          ? (redactSensitive(params.beforeState) as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        afterState: params.afterState
          ? (redactSensitive(params.afterState) as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        reason: params.reason ?? null,
        correlationId: params.correlationId ?? null,
      },
    });
  }

  async listAuditLogs(params: {
    page: number;
    pageSize: number;
    entityType?: string;
    entityId?: string;
    action?: string;
  }) {
    const where: Prisma.FinancialAuditLogWhereInput = {
      ...(params.entityType ? { entityType: params.entityType } : {}),
      ...(params.entityId ? { entityId: params.entityId } : {}),
      ...(params.action ? { action: params.action } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.financialAuditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
      this.prisma.financialAuditLog.count({ where }),
    ]);

    return {
      data: rows.map((r) => ({
        id: r.id,
        actorId: r.actorId,
        actorRole: r.actorRole,
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        beforeState: (r.beforeState as Record<string, unknown> | null) ?? null,
        afterState: (r.afterState as Record<string, unknown> | null) ?? null,
        reason: r.reason,
        correlationId: r.correlationId,
        createdAt: r.createdAt.toISOString(),
      })),
      page: params.page,
      pageSize: params.pageSize,
      total,
    };
  }
}
