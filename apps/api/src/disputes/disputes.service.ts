import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DisputeEvidenceVisibility,
  DisputeStatus,
  MediaLifecycleStatus,
  Prisma,
} from '@prisma/client';
import type {
  DisputeDetail,
  DisputeEvidenceSummary,
  DisputeListResponse,
} from '@revendo/contracts';
import { PrismaService } from '../database/prisma.service';
import {
  CreateDisputeDto,
  EscalateDisputeDto,
  ListDisputesQueryDto,
  ResolveDisputeDto,
  SubmitDisputeEvidenceDto,
} from './disputes.dto';
import { DISPUTE_FULL_INCLUDE, toDisputeDetail } from './disputes.mapper';
import { assertValidDisputeTransition } from './disputes.state-machine';

@Injectable()
export class DisputesService {
  constructor(private readonly prisma: PrismaService) {}

  private generateDisputeNumber(): string {
    return `DSP-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(4)
      .toString('hex')
      .toUpperCase()}`;
  }

  private async getSellerProfileForUser(userId: string) {
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!seller) {
      throw new ForbiddenException('Vendor profile not found for this account.');
    }
    return seller;
  }

  async openReturnDispute(
    buyerUserId: string,
    returnId: string,
    dto: CreateDisputeDto,
  ): Promise<DisputeDetail> {
    const ret = await this.prisma.returnRequest.findFirst({
      where: { id: returnId, buyerUserId },
      select: { id: true, vendorOrderId: true },
    });
    if (!ret) {
      throw new NotFoundException('Return request not found');
    }

    return this.openOrderDispute(buyerUserId, ret.vendorOrderId, {
      ...dto,
      returnRequestId: ret.id,
    });
  }

  async openOrderDispute(
    buyerUserId: string,
    vendorOrderId: string,
    dto: CreateDisputeDto,
  ): Promise<DisputeDetail> {
    const vo = await this.prisma.vendorOrder.findFirst({
      where: { id: vendorOrderId, buyerUserId },
      select: {
        id: true,
        checkoutGroupId: true,
        buyerUserId: true,
        sellerProfileId: true,
        shopId: true,
      },
    });
    if (!vo) {
      throw new NotFoundException('Order not found');
    }

    if (dto.returnRequestId) {
      const ret = await this.prisma.returnRequest.findFirst({
        where: { id: dto.returnRequestId, vendorOrderId: vo.id },
        select: { id: true },
      });
      if (!ret) {
        throw new BadRequestException('returnRequestId does not belong to this order.');
      }
    }

    if (dto.refundId) {
      const ref = await this.prisma.refund.findFirst({
        where: { id: dto.refundId, vendorOrderId: vo.id },
        select: { id: true },
      });
      if (!ref) {
        throw new BadRequestException('refundId does not belong to this order.');
      }
    }

    const created = await this.prisma.dispute.create({
      data: {
        disputeNumber: this.generateDisputeNumber(),
        checkoutGroupId: vo.checkoutGroupId,
        vendorOrderId: vo.id,
        fulfillmentId: dto.fulfillmentId ?? null,
        returnRequestId: dto.returnRequestId ?? null,
        refundId: dto.refundId ?? null,
        openedByUserId: buyerUserId,
        openedByRole: 'BUYER',
        buyerUserId: vo.buyerUserId,
        sellerProfileId: vo.sellerProfileId,
        shopId: vo.shopId,
        category: dto.category,
        status: DisputeStatus.OPEN,
        title: dto.title.trim(),
        description: dto.description.trim(),
        events: {
          create: {
            actorId: buyerUserId,
            actorRole: 'BUYER',
            action: 'DISPUTE_OPENED',
            fromStatus: null,
            toStatus: DisputeStatus.OPEN,
            note: dto.title.trim(),
          },
        },
      },
      include: DISPUTE_FULL_INCLUDE,
    });

    return toDisputeDetail(created, 'BUYER');
  }

  async listBuyerOrderDisputes(
    buyerUserId: string,
    vendorOrderId: string,
  ): Promise<DisputeDetail[]> {
    const rows = await this.prisma.dispute.findMany({
      where: { vendorOrderId, buyerUserId },
      include: DISPUTE_FULL_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => toDisputeDetail(r, 'BUYER'));
  }

  async getBuyerDispute(buyerUserId: string, disputeId: string): Promise<DisputeDetail> {
    const row = await this.prisma.dispute.findFirst({
      where: { id: disputeId, buyerUserId },
      include: DISPUTE_FULL_INCLUDE,
    });
    if (!row) {
      throw new NotFoundException('Dispute not found');
    }
    return toDisputeDetail(row, 'BUYER');
  }

  async listVendorDisputes(
    sellerUserId: string,
    query: ListDisputesQueryDto,
  ): Promise<DisputeListResponse> {
    const seller = await this.getSellerProfileForUser(sellerUserId);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: Prisma.DisputeWhereInput = {
      sellerProfileId: seller.id,
      ...(query.status ? { status: query.status } : {}),
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.dispute.count({ where }),
      this.prisma.dispute.findMany({
        where,
        include: DISPUTE_FULL_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      data: rows.map((r) => toDisputeDetail(r, 'VENDOR')),
      page,
      pageSize,
      total,
    };
  }

  async submitEvidence(
    actorUserId: string,
    actorRole: 'BUYER' | 'VENDOR' | 'ADMIN',
    disputeId: string,
    dto: SubmitDisputeEvidenceDto,
  ): Promise<DisputeEvidenceSummary> {
    const dispute = await this.prisma.dispute.findUnique({
      where: { id: disputeId },
      select: { id: true, buyerUserId: true, sellerProfileId: true, status: true },
    });
    if (!dispute) {
      throw new NotFoundException('Dispute not found');
    }

    if (actorRole === 'BUYER' && dispute.buyerUserId !== actorUserId) {
      throw new ForbiddenException('You do not have access to this dispute.');
    }
    if (actorRole === 'VENDOR') {
      const seller = await this.getSellerProfileForUser(actorUserId);
      if (dispute.sellerProfileId !== seller.id) {
        throw new ForbiddenException('You do not have access to this dispute.');
      }
    }

    let visibility = dto.visibility ?? DisputeEvidenceVisibility.SHARED_PARTIES;
    if (actorRole === 'BUYER' && visibility === DisputeEvidenceVisibility.VENDOR_AND_ADMIN) {
      throw new ForbiddenException('Buyers cannot submit VENDOR_AND_ADMIN restricted evidence.');
    }
    if (actorRole === 'VENDOR' && visibility === DisputeEvidenceVisibility.BUYER_AND_ADMIN) {
      throw new ForbiddenException('Vendors cannot submit BUYER_AND_ADMIN restricted evidence.');
    }
    if (actorRole !== 'ADMIN' && visibility === DisputeEvidenceVisibility.ADMIN_ONLY) {
      visibility = DisputeEvidenceVisibility.SHARED_PARTIES;
    }

    if (dto.mediaAssetId) {
      const asset = await this.prisma.mediaAsset.findUnique({
        where: { id: dto.mediaAssetId },
        select: { id: true, ownerUserId: true, lifecycleStatus: true },
      });
      if (!asset || asset.ownerUserId !== actorUserId) {
        throw new ForbiddenException('Media asset does not belong to the submitting user.');
      }
      if (asset.lifecycleStatus !== MediaLifecycleStatus.READY) {
        throw new BadRequestException('Media asset must be READY before attaching.');
      }
    }

    const created = await this.prisma.disputeEvidence.create({
      data: {
        disputeId,
        submittedByUserId: actorUserId,
        submitterRole: actorRole,
        evidenceType: dto.evidenceType,
        visibility,
        mediaAssetId: dto.mediaAssetId ?? null,
        fileReference: dto.fileReference.trim(),
        contentType: dto.contentType?.trim() ?? null,
        checksumSha256: dto.checksumSha256?.trim() ?? null,
        description: dto.description?.trim() ?? null,
      },
    });

    return {
      id: created.id,
      disputeId: created.disputeId,
      submittedByUserId: created.submittedByUserId,
      submitterRole: created.submitterRole,
      evidenceType: created.evidenceType,
      visibility: created.visibility,
      mediaAssetId: created.mediaAssetId,
      fileReference: created.fileReference,
      contentType: created.contentType,
      checksumSha256: created.checksumSha256,
      description: created.description,
      createdAt: created.createdAt.toISOString(),
    };
  }

  // =========================================================================
  // Admin Investigation, Escalation & Resolution
  // =========================================================================

  async listAdminDisputes(query: ListDisputesQueryDto): Promise<DisputeListResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: Prisma.DisputeWhereInput = {
      ...(query.status ? { status: query.status } : {}),
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.dispute.count({ where }),
      this.prisma.dispute.findMany({
        where,
        include: DISPUTE_FULL_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      data: rows.map((r) => toDisputeDetail(r, 'ADMIN')),
      page,
      pageSize,
      total,
    };
  }

  async getAdminDispute(disputeId: string): Promise<DisputeDetail> {
    const row = await this.prisma.dispute.findUnique({
      where: { id: disputeId },
      include: DISPUTE_FULL_INCLUDE,
    });
    if (!row) {
      throw new NotFoundException('Dispute not found');
    }
    return toDisputeDetail(row, 'ADMIN');
  }

  async escalateAdminDispute(
    adminUserId: string,
    disputeId: string,
    dto: EscalateDisputeDto,
  ): Promise<DisputeDetail> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Dispute" WHERE "id" = ${disputeId} FOR UPDATE`;
      const existing = await tx.dispute.findUnique({ where: { id: disputeId } });
      if (!existing) {
        throw new NotFoundException('Dispute not found');
      }

      assertValidDisputeTransition(existing.status, DisputeStatus.ESCALATED);

      const now = new Date();
      const updated = await tx.dispute.update({
        where: { id: disputeId },
        data: {
          status: DisputeStatus.ESCALATED,
          assignedAdminUserId: adminUserId,
          escalatedAt: now,
          events: {
            create: {
              actorId: adminUserId,
              actorRole: 'ADMIN',
              action: 'DISPUTE_ESCALATED',
              fromStatus: existing.status,
              toStatus: DisputeStatus.ESCALATED,
              note: dto.reason.trim(),
            },
          },
        },
        include: DISPUTE_FULL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: 'DISPUTE_ESCALATED',
          entityType: 'Dispute',
          entityId: disputeId,
          before: { status: existing.status },
          after: { status: DisputeStatus.ESCALATED, reason: dto.reason.trim() },
        },
      });

      return toDisputeDetail(updated, 'ADMIN');
    });
  }

  async resolveAdminDispute(
    adminUserId: string,
    disputeId: string,
    dto: ResolveDisputeDto,
  ): Promise<DisputeDetail> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Dispute" WHERE "id" = ${disputeId} FOR UPDATE`;
      const existing = await tx.dispute.findUnique({
        where: { id: disputeId },
        include: { resolution: true },
      });
      if (!existing) {
        throw new NotFoundException('Dispute not found');
      }

      if (existing.resolution) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'DUPLICATE_DISPUTE_RESOLUTION',
          message: 'Dispute has already been resolved.',
        });
      }

      assertValidDisputeTransition(existing.status, DisputeStatus.RESOLVED);

      const now = new Date();
      const appealDeadlineAt = dto.appealEligible
        ? new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
        : null;

      await tx.disputeResolution.create({
        data: {
          disputeId: existing.id,
          outcome: dto.outcome,
          rationale: dto.rationale.trim(),
          resolvedByUserId: adminUserId,
          financialConsequence: dto.financialConsequence.trim(),
          returnConsequence: dto.returnConsequence.trim(),
          inventoryConsequence: dto.inventoryConsequence.trim(),
          appealEligible: dto.appealEligible ?? true,
          appealDeadlineAt,
          resolvedAt: now,
        },
      });

      const updated = await tx.dispute.update({
        where: { id: disputeId },
        data: {
          status: DisputeStatus.RESOLVED,
          assignedAdminUserId: adminUserId,
          resolvedAt: now,
          events: {
            create: {
              actorId: adminUserId,
              actorRole: 'ADMIN',
              action: 'DISPUTE_RESOLVED',
              fromStatus: existing.status,
              toStatus: DisputeStatus.RESOLVED,
              note: `${dto.outcome}: ${dto.rationale.trim().slice(0, 400)}`,
            },
          },
        },
        include: DISPUTE_FULL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: 'DISPUTE_RESOLVED',
          entityType: 'Dispute',
          entityId: disputeId,
          before: { status: existing.status },
          after: {
            status: DisputeStatus.RESOLVED,
            outcome: dto.outcome,
            financialConsequence: dto.financialConsequence.trim(),
            inventoryConsequence: dto.inventoryConsequence.trim(),
          },
        },
      });

      return toDisputeDetail(updated, 'ADMIN');
    });
  }
}
