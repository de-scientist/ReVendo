import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MediaLifecycleStatus,
  Prisma,
  ReturnRequestStatus,
} from '@prisma/client';
import type {
  ReturnEligibilityResponse,
  ReturnEvidenceSummary,
  ReturnRequestDetail,
  ReturnRequestListResponse,
} from '@revendo/contracts';
import { PrismaService } from '../database/prisma.service';
import {
  AdminResolveReturnDto,
  ApproveReturnDto,
  CreateReturnRequestDto,
  DispatchReturnDto,
  InspectReturnDto,
  ListReturnsQueryDto,
  ReceiveReturnDto,
  RejectReturnDto,
  RequestReturnInfoDto,
  SubmitReturnEvidenceDto,
  WithdrawReturnDto,
} from './returns.dto';
import { RETURN_FULL_INCLUDE, toReturnRequestDetail } from './returns.mapper';
import { ReturnPolicyService } from './return-policy.service';
import {
  ACTIVE_RETURN_QUANTITY_STATUSES,
  assertValidReturnTransition,
} from './returns.state-machine';

@Injectable()
export class ReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policyService: ReturnPolicyService,
  ) {}

  private generateReturnNumber(): string {
    const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
    return `RET-${Date.now().toString(36).toUpperCase()}-${suffix}`;
  }

  private async getSellerProfileForUser(userId: string) {
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { userId },
      select: { id: true, status: true, shop: { select: { id: true, name: true } } },
    });
    if (!seller) {
      throw new ForbiddenException('Vendor profile not found for this account.');
    }
    return seller;
  }

  // =========================================================================
  // Buyer Operations
  // =========================================================================

  async getBuyerEligibility(
    buyerUserId: string,
    vendorOrderId: string,
  ): Promise<ReturnEligibilityResponse> {
    const vo = await this.prisma.vendorOrder.findFirst({
      where: { id: vendorOrderId, buyerUserId },
      include: {
        items: { orderBy: { id: 'asc' } },
        fulfillment: {
          select: {
            status: true,
            deliveredAt: true,
            collectedAt: true,
            buyerConfirmedAt: true,
          },
        },
      },
    });

    if (!vo) {
      throw new NotFoundException('Order not found');
    }

    const now = new Date();
    const items = await this.policyService.evaluateOrderItemEligibility({
      vendorOrder: {
        id: vo.id,
        status: vo.status,
        sellerProfileId: vo.sellerProfileId,
        fulfillment: vo.fulfillment,
      },
      orderItems: vo.items,
      now,
    });

    return {
      vendorOrderId: vo.id,
      checkoutGroupId: vo.checkoutGroupId,
      vendorOrderNumber: vo.vendorOrderNumber,
      orderStatus: vo.status,
      fulfillmentStatus: vo.fulfillment?.status ?? null,
      evaluatedAt: now.toISOString(),
      hasEligibleItems: items.some((i) => i.eligible && i.remainingEligibleQuantity > 0),
      items,
    };
  }

  async listBuyerOrderReturns(
    buyerUserId: string,
    vendorOrderId: string,
  ): Promise<ReturnRequestDetail[]> {
    const vo = await this.prisma.vendorOrder.findFirst({
      where: { id: vendorOrderId, buyerUserId },
      select: { id: true },
    });
    if (!vo) {
      throw new NotFoundException('Order not found');
    }

    const rows = await this.prisma.returnRequest.findMany({
      where: { vendorOrderId, buyerUserId },
      include: RETURN_FULL_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });

    return rows.map(toReturnRequestDetail);
  }

  async createReturnRequest(
    buyerUserId: string,
    vendorOrderId: string,
    dto: CreateReturnRequestDto,
  ): Promise<ReturnRequestDetail> {
    // Reject duplicate orderItemIds in request
    const seenItemIds = new Set<string>();
    for (const item of dto.items) {
      if (seenItemIds.has(item.orderItemId)) {
        throw new BadRequestException(`Duplicate orderItemId ${item.orderItemId} in return request.`);
      }
      seenItemIds.add(item.orderItemId);
    }

    return this.prisma.$transaction(async (tx) => {
      // Lock VendorOrder row first
      const lockedOrders = await tx.$queryRaw<
        Array<{
          id: string;
          checkoutGroupId: string;
          buyerUserId: string;
          sellerProfileId: string;
          shopId: string;
          status: string;
        }>
      >`
        SELECT "id", "checkoutGroupId", "buyerUserId", "sellerProfileId", "shopId", "status"::text AS "status"
        FROM "VendorOrder"
        WHERE "id" = ${vendorOrderId}
        FOR UPDATE
      `;
      const voRow = lockedOrders[0];
      if (!voRow || voRow.buyerUserId !== buyerUserId) {
        throw new NotFoundException('Order not found');
      }

      // Lock requested OrderItems in ascending ID order
      const sortedItemIds = [...seenItemIds].sort();
      await tx.$queryRaw`
        SELECT "id" FROM "OrderItem"
        WHERE "vendorOrderId" = ${vendorOrderId} AND "id" = ANY(${sortedItemIds})
        ORDER BY "id" ASC
        FOR UPDATE
      `;

      const vo = await tx.vendorOrder.findUniqueOrThrow({
        where: { id: vendorOrderId },
        include: {
          items: { orderBy: { id: 'asc' } },
          fulfillment: {
            select: {
              status: true,
              deliveredAt: true,
              collectedAt: true,
              buyerConfirmedAt: true,
            },
          },
        },
      });

      // Re-compute eligibility inside transaction lock
      const now = new Date();
      const eligibilityItems = await this.policyService.evaluateOrderItemEligibility({
        vendorOrder: {
          id: vo.id,
          status: vo.status,
          sellerProfileId: vo.sellerProfileId,
          fulfillment: vo.fulfillment,
        },
        orderItems: vo.items,
        now,
      });

      const eligibilityMap = new Map(eligibilityItems.map((e) => [e.orderItemId, e]));
      const orderItemMap = new Map(vo.items.map((i) => [i.id, i]));

      let requiresAdminReview = false;
      const itemCreateData: Prisma.ReturnItemCreateWithoutReturnRequestInput[] = [];

      for (const reqItem of dto.items) {
        const orderItem = orderItemMap.get(reqItem.orderItemId);
        const elig = eligibilityMap.get(reqItem.orderItemId);
        if (!orderItem || !elig) {
          throw new BadRequestException(
            `Order item ${reqItem.orderItemId} does not belong to order ${vendorOrderId}.`,
          );
        }

        if (!elig.eligible) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            code: 'RETURN_NOT_ELIGIBLE',
            message: elig.reasons[0] ?? 'Item is not eligible for return.',
          });
        }

        // Re-check active return quantities under lock
        const activeAggregate = await tx.returnItem.aggregate({
          where: {
            orderItemId: orderItem.id,
            returnRequest: { status: { in: ACTIVE_RETURN_QUANTITY_STATUSES } },
          },
          _sum: { requestedQuantity: true },
        });
        const usedQty = activeAggregate._sum.requestedQuantity ?? 0;
        const remainingQty = Math.max(0, orderItem.quantity - usedQty);

        if (reqItem.quantity > remainingQty) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            code: 'EXCESS_RETURN_QUANTITY',
            message: `Requested quantity (${reqItem.quantity}) exceeds remaining eligible quantity (${remainingQty}) for ${orderItem.productName}.`,
          });
        }

        if (elig.requiresAdminReview) {
          requiresAdminReview = true;
        }

        itemCreateData.push({
          orderItem: { connect: { id: orderItem.id } },
          productOffer: { connect: { id: orderItem.productOfferId } },
          product: { connect: { id: orderItem.productId } },
          requestedQuantity: reqItem.quantity,
          unitPriceMinorSnapshot: orderItem.unitPriceMinor,
          currency: orderItem.currency,
        });
      }

      const created = await tx.returnRequest.create({
        data: {
          returnNumber: this.generateReturnNumber(),
          checkoutGroupId: vo.checkoutGroupId,
          vendorOrderId: vo.id,
          buyerUserId,
          sellerProfileId: vo.sellerProfileId,
          shopId: vo.shopId,
          reason: dto.reason,
          explanation: dto.explanation.trim(),
          requestedResolution: dto.requestedResolution,
          status: ReturnRequestStatus.SUBMITTED,
          requiresAdminReview,
          eligibilitySnapshot: {
            evaluatedAt: now.toISOString(),
            items: eligibilityItems.filter((e) => seenItemIds.has(e.orderItemId)),
          } as unknown as Prisma.InputJsonValue,
          submittedAt: now,
          items: { create: itemCreateData },
          events: {
            create: {
              vendorOrderId: vo.id,
              actorId: buyerUserId,
              actorRole: 'BUYER',
              action: 'RETURN_SUBMITTED',
              fromStatus: null,
              toStatus: ReturnRequestStatus.SUBMITTED,
              note: dto.explanation.trim().slice(0, 500),
            },
          },
        },
        include: RETURN_FULL_INCLUDE,
      });

      return toReturnRequestDetail(created);
    });
  }

  async getBuyerReturn(buyerUserId: string, returnId: string): Promise<ReturnRequestDetail> {
    const row = await this.prisma.returnRequest.findFirst({
      where: { id: returnId, buyerUserId },
      include: RETURN_FULL_INCLUDE,
    });
    if (!row) {
      throw new NotFoundException('Return request not found');
    }
    return toReturnRequestDetail(row);
  }

  async withdrawBuyerReturn(
    buyerUserId: string,
    returnId: string,
    dto: WithdrawReturnDto,
  ): Promise<ReturnRequestDetail> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "ReturnRequest" WHERE "id" = ${returnId} FOR UPDATE
      `;
      const existing = await tx.returnRequest.findFirst({
        where: { id: returnId, buyerUserId },
      });
      if (!existing) {
        throw new NotFoundException('Return request not found');
      }

      assertValidReturnTransition(existing.status, ReturnRequestStatus.WITHDRAWN);

      const updated = await tx.returnRequest.update({
        where: { id: returnId },
        data: {
          status: ReturnRequestStatus.WITHDRAWN,
          withdrawnAt: new Date(),
          events: {
            create: {
              vendorOrderId: existing.vendorOrderId,
              actorId: buyerUserId,
              actorRole: 'BUYER',
              action: 'RETURN_WITHDRAWN',
              fromStatus: existing.status,
              toStatus: ReturnRequestStatus.WITHDRAWN,
              note: dto.note?.trim() ?? 'Withdrawn by buyer.',
            },
          },
        },
        include: RETURN_FULL_INCLUDE,
      });

      return toReturnRequestDetail(updated);
    });
  }

  async dispatchBuyerReturn(
    buyerUserId: string,
    returnId: string,
    dto: DispatchReturnDto,
  ): Promise<ReturnRequestDetail> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "ReturnRequest" WHERE "id" = ${returnId} FOR UPDATE
      `;
      const existing = await tx.returnRequest.findFirst({
        where: { id: returnId, buyerUserId },
      });
      if (!existing) {
        throw new NotFoundException('Return request not found');
      }

      assertValidReturnTransition(existing.status, ReturnRequestStatus.IN_TRANSIT);

      const updated = await tx.returnRequest.update({
        where: { id: returnId },
        data: {
          status: ReturnRequestStatus.IN_TRANSIT,
          carrierName: dto.carrierName?.trim() ?? existing.carrierName,
          trackingReference: dto.trackingReference.trim(),
          dispatchedAt: new Date(),
          events: {
            create: {
              vendorOrderId: existing.vendorOrderId,
              actorId: buyerUserId,
              actorRole: 'BUYER',
              action: 'RETURN_DISPATCHED',
              fromStatus: existing.status,
              toStatus: ReturnRequestStatus.IN_TRANSIT,
              note: dto.note?.trim() ?? `Dispatched via ${dto.trackingReference.trim()}`,
            },
          },
        },
        include: RETURN_FULL_INCLUDE,
      });

      return toReturnRequestDetail(updated);
    });
  }

  async submitReturnEvidence(
    actorUserId: string,
    actorRole: 'BUYER' | 'VENDOR' | 'ADMIN',
    returnId: string,
    dto: SubmitReturnEvidenceDto,
  ): Promise<ReturnEvidenceSummary> {
    const returnReq = await this.prisma.returnRequest.findUnique({
      where: { id: returnId },
      include: { items: { select: { id: true } } },
    });
    if (!returnReq) {
      throw new NotFoundException('Return request not found');
    }

    if (actorRole === 'BUYER' && returnReq.buyerUserId !== actorUserId) {
      throw new ForbiddenException('You do not have access to this return request.');
    }
    if (actorRole === 'VENDOR') {
      const seller = await this.getSellerProfileForUser(actorUserId);
      if (returnReq.sellerProfileId !== seller.id) {
        throw new ForbiddenException('You do not have access to this return request.');
      }
    }

    if (
      dto.returnItemId &&
      !returnReq.items.some((item) => item.id === dto.returnItemId)
    ) {
      throw new BadRequestException('returnItemId does not belong to this return request.');
    }

    if (dto.mediaAssetId) {
      const asset = await this.prisma.mediaAsset.findUnique({
        where: { id: dto.mediaAssetId },
        select: { id: true, ownerUserId: true, lifecycleStatus: true },
      });
      if (!asset || asset.ownerUserId !== actorUserId) {
        throw new ForbiddenException('Media asset does not belong to the uploading user.');
      }
      if (asset.lifecycleStatus !== MediaLifecycleStatus.READY) {
        throw new BadRequestException('Media asset must be in READY state before attaching as evidence.');
      }
    }

    const created = await this.prisma.returnEvidence.create({
      data: {
        returnRequestId: returnId,
        returnItemId: dto.returnItemId ?? null,
        uploadedByUserId: actorUserId,
        uploaderRole: actorRole,
        evidenceType: dto.evidenceType,
        mediaAssetId: dto.mediaAssetId ?? null,
        fileReference: dto.fileReference.trim(),
        contentType: dto.contentType?.trim() ?? null,
        checksumSha256: dto.checksumSha256?.trim() ?? null,
        description: dto.description?.trim() ?? null,
      },
    });

    return {
      id: created.id,
      returnRequestId: created.returnRequestId,
      returnItemId: created.returnItemId,
      uploadedByUserId: created.uploadedByUserId,
      uploaderRole: created.uploaderRole,
      evidenceType: created.evidenceType,
      mediaAssetId: created.mediaAssetId,
      fileReference: created.fileReference,
      contentType: created.contentType,
      checksumSha256: created.checksumSha256,
      description: created.description,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async getAuthorizedReturnEvidence(
    actorUserId: string,
    actorRole: 'BUYER' | 'VENDOR' | 'ADMIN',
    returnId: string,
    evidenceId: string,
  ): Promise<ReturnEvidenceSummary> {
    const returnReq = await this.prisma.returnRequest.findUnique({
      where: { id: returnId },
      select: { id: true, buyerUserId: true, sellerProfileId: true },
    });
    if (!returnReq) {
      throw new NotFoundException('Return request not found');
    }

    if (actorRole === 'BUYER' && returnReq.buyerUserId !== actorUserId) {
      throw new ForbiddenException('You do not have access to this return evidence.');
    }
    if (actorRole === 'VENDOR') {
      const seller = await this.getSellerProfileForUser(actorUserId);
      if (returnReq.sellerProfileId !== seller.id) {
        throw new ForbiddenException('You do not have access to this return evidence.');
      }
    }

    const evi = await this.prisma.returnEvidence.findFirst({
      where: { id: evidenceId, returnRequestId: returnId },
    });
    if (!evi) {
      throw new NotFoundException('Return evidence not found');
    }

    return {
      id: evi.id,
      returnRequestId: evi.returnRequestId,
      returnItemId: evi.returnItemId,
      uploadedByUserId: evi.uploadedByUserId,
      uploaderRole: evi.uploaderRole,
      evidenceType: evi.evidenceType,
      mediaAssetId: evi.mediaAssetId,
      fileReference: evi.fileReference,
      contentType: evi.contentType,
      checksumSha256: evi.checksumSha256,
      description: evi.description,
      createdAt: evi.createdAt.toISOString(),
    };
  }

  // =========================================================================
  // Vendor Operations
  // =========================================================================

  async listVendorReturns(
    sellerUserId: string,
    query: ListReturnsQueryDto,
  ): Promise<ReturnRequestListResponse> {
    const seller = await this.getSellerProfileForUser(sellerUserId);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;

    const where: Prisma.ReturnRequestWhereInput = {
      sellerProfileId: seller.id,
      ...(query.status ? { status: query.status } : {}),
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.returnRequest.count({ where }),
      this.prisma.returnRequest.findMany({
        where,
        include: RETURN_FULL_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      data: rows.map(toReturnRequestDetail),
      page,
      pageSize,
      total,
    };
  }

  async getVendorReturn(sellerUserId: string, returnId: string): Promise<ReturnRequestDetail> {
    const seller = await this.getSellerProfileForUser(sellerUserId);
    const row = await this.prisma.returnRequest.findFirst({
      where: { id: returnId, sellerProfileId: seller.id },
      include: RETURN_FULL_INCLUDE,
    });
    if (!row) {
      throw new NotFoundException('Return request not found');
    }
    return toReturnRequestDetail(row);
  }

  async requestVendorInformation(
    sellerUserId: string,
    returnId: string,
    dto: RequestReturnInfoDto,
  ): Promise<ReturnRequestDetail> {
    const seller = await this.getSellerProfileForUser(sellerUserId);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "ReturnRequest" WHERE "id" = ${returnId} FOR UPDATE
      `;
      const existing = await tx.returnRequest.findFirst({
        where: { id: returnId, sellerProfileId: seller.id },
      });
      if (!existing) {
        throw new NotFoundException('Return request not found');
      }

      assertValidReturnTransition(existing.status, ReturnRequestStatus.INFO_REQUESTED);

      const updated = await tx.returnRequest.update({
        where: { id: returnId },
        data: {
          status: ReturnRequestStatus.INFO_REQUESTED,
          reviewedAt: existing.reviewedAt ?? new Date(),
          events: {
            create: {
              vendorOrderId: existing.vendorOrderId,
              actorId: sellerUserId,
              actorRole: 'VENDOR',
              action: 'RETURN_INFO_REQUESTED',
              fromStatus: existing.status,
              toStatus: ReturnRequestStatus.INFO_REQUESTED,
              note: dto.note.trim(),
            },
          },
        },
        include: RETURN_FULL_INCLUDE,
      });

      return toReturnRequestDetail(updated);
    });
  }

  async approveVendorReturn(
    sellerUserId: string,
    returnId: string,
    dto: ApproveReturnDto,
  ): Promise<ReturnRequestDetail> {
    const seller = await this.getSellerProfileForUser(sellerUserId);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "ReturnRequest" WHERE "id" = ${returnId} FOR UPDATE
      `;
      const existing = await tx.returnRequest.findFirst({
        where: { id: returnId, sellerProfileId: seller.id },
        include: { items: true },
      });
      if (!existing) {
        throw new NotFoundException('Return request not found');
      }

      assertValidReturnTransition(existing.status, ReturnRequestStatus.APPROVED);

      const authMap = new Map(
        (dto.items ?? []).map((i) => [i.returnItemId, i.authorizedQuantity]),
      );

      for (const item of existing.items) {
        const authQty = authMap.get(item.id) ?? item.requestedQuantity;
        if (authQty < 1 || authQty > item.requestedQuantity) {
          throw new BadRequestException(
            `Authorized quantity (${authQty}) must be between 1 and requested quantity (${item.requestedQuantity}).`,
          );
        }
        await tx.returnItem.update({
          where: { id: item.id },
          data: { authorizedQuantity: authQty },
        });
      }

      const now = new Date();
      const updated = await tx.returnRequest.update({
        where: { id: returnId },
        data: {
          status: ReturnRequestStatus.APPROVED,
          vendorDecisionNote: dto.note?.trim() ?? 'Approved by vendor.',
          reviewedAt: existing.reviewedAt ?? now,
          approvedAt: now,
          events: {
            create: {
              vendorOrderId: existing.vendorOrderId,
              actorId: sellerUserId,
              actorRole: 'VENDOR',
              action: 'RETURN_APPROVED',
              fromStatus: existing.status,
              toStatus: ReturnRequestStatus.APPROVED,
              note: dto.note?.trim() ?? 'Approved by vendor.',
            },
          },
        },
        include: RETURN_FULL_INCLUDE,
      });

      return toReturnRequestDetail(updated);
    });
  }

  async rejectVendorReturn(
    sellerUserId: string,
    returnId: string,
    dto: RejectReturnDto,
  ): Promise<ReturnRequestDetail> {
    const seller = await this.getSellerProfileForUser(sellerUserId);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "ReturnRequest" WHERE "id" = ${returnId} FOR UPDATE
      `;
      const existing = await tx.returnRequest.findFirst({
        where: { id: returnId, sellerProfileId: seller.id },
      });
      if (!existing) {
        throw new NotFoundException('Return request not found');
      }

      assertValidReturnTransition(existing.status, ReturnRequestStatus.REJECTED);

      const now = new Date();
      const updated = await tx.returnRequest.update({
        where: { id: returnId },
        data: {
          status: ReturnRequestStatus.REJECTED,
          vendorDecisionNote: dto.reason.trim(),
          reviewedAt: existing.reviewedAt ?? now,
          rejectedAt: now,
          events: {
            create: {
              vendorOrderId: existing.vendorOrderId,
              actorId: sellerUserId,
              actorRole: 'VENDOR',
              action: 'RETURN_REJECTED',
              fromStatus: existing.status,
              toStatus: ReturnRequestStatus.REJECTED,
              note: dto.reason.trim(),
            },
          },
        },
        include: RETURN_FULL_INCLUDE,
      });

      return toReturnRequestDetail(updated);
    });
  }

  async receiveVendorReturn(
    sellerUserId: string,
    returnId: string,
    dto: ReceiveReturnDto,
  ): Promise<ReturnRequestDetail> {
    const seller = await this.getSellerProfileForUser(sellerUserId);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "ReturnRequest" WHERE "id" = ${returnId} FOR UPDATE
      `;
      const existing = await tx.returnRequest.findFirst({
        where: { id: returnId, sellerProfileId: seller.id },
        include: { items: true },
      });
      if (!existing) {
        throw new NotFoundException('Return request not found');
      }

      assertValidReturnTransition(existing.status, ReturnRequestStatus.RECEIVED);

      const itemMap = new Map(existing.items.map((i) => [i.id, i]));
      for (const rec of dto.items) {
        const item = itemMap.get(rec.returnItemId);
        if (!item) {
          throw new BadRequestException(`ReturnItem ${rec.returnItemId} not found in return.`);
        }
        if (rec.receivedQuantity < 0 || rec.receivedQuantity > item.authorizedQuantity) {
          throw new BadRequestException(
            `Received quantity (${rec.receivedQuantity}) cannot exceed authorized quantity (${item.authorizedQuantity}).`,
          );
        }
        await tx.returnItem.update({
          where: { id: item.id },
          data: { receivedQuantity: rec.receivedQuantity },
        });
      }

      const now = new Date();
      const updated = await tx.returnRequest.update({
        where: { id: returnId },
        data: {
          status: ReturnRequestStatus.RECEIVED,
          receivedAt: now,
          events: {
            create: {
              vendorOrderId: existing.vendorOrderId,
              actorId: sellerUserId,
              actorRole: 'VENDOR',
              action: 'RETURN_RECEIVED',
              fromStatus: existing.status,
              toStatus: ReturnRequestStatus.RECEIVED,
              note: dto.note?.trim() ?? 'Physical return received by vendor; awaiting inspection.',
            },
          },
        },
        include: RETURN_FULL_INCLUDE,
      });

      return toReturnRequestDetail(updated);
    });
  }

  async inspectVendorReturn(
    sellerUserId: string,
    returnId: string,
    dto: InspectReturnDto,
  ): Promise<ReturnRequestDetail> {
    const seller = await this.getSellerProfileForUser(sellerUserId);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "ReturnRequest" WHERE "id" = ${returnId} FOR UPDATE
      `;
      const existing = await tx.returnRequest.findFirst({
        where: { id: returnId, sellerProfileId: seller.id },
        include: { items: true },
      });
      if (!existing) {
        throw new NotFoundException('Return request not found');
      }

      assertValidReturnTransition(existing.status, ReturnRequestStatus.INSPECTED);

      const itemMap = new Map(existing.items.map((i) => [i.id, i]));
      const now = new Date();

      for (const insp of dto.items) {
        const item = itemMap.get(insp.returnItemId);
        if (!item) {
          throw new BadRequestException(`ReturnItem ${insp.returnItemId} not found in return.`);
        }
        if (insp.inspectedQuantity < 1 || insp.inspectedQuantity > item.receivedQuantity) {
          throw new BadRequestException(
            `Inspected quantity (${insp.inspectedQuantity}) cannot exceed received quantity (${item.receivedQuantity}).`,
          );
        }
        if (insp.acceptedQuantity + insp.rejectedQuantity > insp.inspectedQuantity) {
          throw new BadRequestException(
            'Accepted + rejected quantities cannot exceed inspected quantity.',
          );
        }

        await tx.returnItem.update({
          where: { id: item.id },
          data: {
            inspectedQuantity: insp.inspectedQuantity,
            acceptedQuantity: insp.acceptedQuantity,
            rejectedQuantity: insp.rejectedQuantity,
            inspectionOutcome: insp.inspectionOutcome,
            inspectionNote: insp.inspectionNote.trim(),
            inspectedByUserId: sellerUserId,
            inspectedAt: now,
          },
        });
      }

      const updated = await tx.returnRequest.update({
        where: { id: returnId },
        data: {
          status: ReturnRequestStatus.INSPECTED,
          inspectedAt: now,
          events: {
            create: {
              vendorOrderId: existing.vendorOrderId,
              actorId: sellerUserId,
              actorRole: 'VENDOR',
              action: 'RETURN_INSPECTED',
              fromStatus: existing.status,
              toStatus: ReturnRequestStatus.INSPECTED,
              note: dto.note?.trim() ?? 'Returned items inspected. Restocking requires separate explicit authorization.',
            },
          },
        },
        include: RETURN_FULL_INCLUDE,
      });

      return toReturnRequestDetail(updated);
    });
  }

  // =========================================================================
  // Admin Operations
  // =========================================================================

  async listAdminReturns(query: ListReturnsQueryDto): Promise<ReturnRequestListResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: Prisma.ReturnRequestWhereInput = {
      ...(query.status ? { status: query.status } : {}),
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.returnRequest.count({ where }),
      this.prisma.returnRequest.findMany({
        where,
        include: RETURN_FULL_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      data: rows.map(toReturnRequestDetail),
      page,
      pageSize,
      total,
    };
  }

  async getAdminReturn(returnId: string): Promise<ReturnRequestDetail> {
    const row = await this.prisma.returnRequest.findUnique({
      where: { id: returnId },
      include: RETURN_FULL_INCLUDE,
    });
    if (!row) {
      throw new NotFoundException('Return request not found');
    }
    return toReturnRequestDetail(row);
  }

  async resolveAdminReturn(
    adminUserId: string,
    returnId: string,
    dto: AdminResolveReturnDto,
  ): Promise<ReturnRequestDetail> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "ReturnRequest" WHERE "id" = ${returnId} FOR UPDATE
      `;
      const existing = await tx.returnRequest.findUnique({
        where: { id: returnId },
        include: { items: true },
      });
      if (!existing) {
        throw new NotFoundException('Return request not found');
      }

      const targetStatus =
        dto.decision === 'APPROVE'
          ? ReturnRequestStatus.APPROVED
          : dto.decision === 'REJECT'
            ? ReturnRequestStatus.REJECTED
            : ReturnRequestStatus.CLOSED;

      assertValidReturnTransition(existing.status, targetStatus);

      if (targetStatus === ReturnRequestStatus.APPROVED) {
        const authMap = new Map(
          (dto.items ?? []).map((i) => [i.returnItemId, i.authorizedQuantity]),
        );
        for (const item of existing.items) {
          const authQty = authMap.get(item.id) ?? item.requestedQuantity;
          if (authQty < 1 || authQty > item.requestedQuantity) {
            throw new BadRequestException(
              `Authorized quantity (${authQty}) must be between 1 and requested quantity (${item.requestedQuantity}).`,
            );
          }
          await tx.returnItem.update({
            where: { id: item.id },
            data: { authorizedQuantity: authQty },
          });
        }
      }

      const now = new Date();
      const updated = await tx.returnRequest.update({
        where: { id: returnId },
        data: {
          status: targetStatus,
          adminDecisionNote: dto.explanation.trim(),
          reviewedAt: existing.reviewedAt ?? now,
          approvedAt: targetStatus === ReturnRequestStatus.APPROVED ? now : existing.approvedAt,
          rejectedAt: targetStatus === ReturnRequestStatus.REJECTED ? now : existing.rejectedAt,
          closedAt: targetStatus === ReturnRequestStatus.CLOSED ? now : existing.closedAt,
          events: {
            create: {
              vendorOrderId: existing.vendorOrderId,
              actorId: adminUserId,
              actorRole: 'ADMIN',
              action: `ADMIN_RETURN_${dto.decision}`,
              fromStatus: existing.status,
              toStatus: targetStatus,
              note: dto.explanation.trim(),
            },
          },
        },
        include: RETURN_FULL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: `ADMIN_RETURN_${dto.decision}`,
          entityType: 'ReturnRequest',
          entityId: returnId,
          before: { status: existing.status },
          after: { status: targetStatus, reason: dto.explanation.trim() },
        },
      });

      return toReturnRequestDetail(updated);
    });
  }
}
