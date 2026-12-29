import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  InventoryAdjustmentStatus,
  InventoryAdjustmentType,
  ReturnInspectionOutcome,
  ReturnRequestStatus,
} from '@prisma/client';
import type { InventoryAdjustmentSummary } from '@revendo/contracts';
import { PrismaService } from '../database/prisma.service';
import { InventoryService } from './inventory.service';

export interface AuthorizeReturnRestockInput {
  returnItemId: string;
  quantity: number;
  authorizationNote: string;
  idempotencyKey: string;
}

@Injectable()
export class InventoryRestockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventoryService: InventoryService,
  ) {}

  private generateAdjustmentNumber(): string {
    return `ADJ-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(4)
      .toString('hex')
      .toUpperCase()}`;
  }

  private toSummary(row: {
    id: string;
    adjustmentNumber: string;
    type: InventoryAdjustmentType;
    status: InventoryAdjustmentStatus;
    productOfferId: string;
    returnRequestId: string;
    returnItemId: string;
    quantityDelta: number;
    stockBefore: number;
    stockAfter: number;
    inspectionOutcome: ReturnInspectionOutcome;
    authorizedByUserId: string;
    authorizationNote: string;
    idempotencyKey: string;
    createdAt: Date;
  }): InventoryAdjustmentSummary {
    return {
      id: row.id,
      adjustmentNumber: row.adjustmentNumber,
      type: row.type,
      status: row.status,
      productOfferId: row.productOfferId,
      returnRequestId: row.returnRequestId,
      returnItemId: row.returnItemId,
      quantityDelta: row.quantityDelta,
      stockBefore: row.stockBefore,
      stockAfter: row.stockAfter,
      inspectionOutcome: row.inspectionOutcome,
      authorizedByUserId: row.authorizedByUserId,
      authorizationNote: row.authorizationNote,
      idempotencyKey: row.idempotencyKey,
      createdAt: row.createdAt.toISOString(),
    };
  }

  /**
   * Controlled, idempotent restocking boundary for inspected return items.
   * Preserves original CONSUMED InventoryReservation history and only increases
   * ProductOffer.stockQuantity when inspectionOutcome === APPROVED_FOR_RESTOCK.
   */
  async authorizeRestock(
    adminUserId: string,
    input: AuthorizeReturnRestockInput,
  ): Promise<InventoryAdjustmentSummary> {
    if (!Number.isInteger(input.quantity) || input.quantity < 1) {
      throw new BadRequestException('Restock quantity must be a positive integer.');
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Check idempotency key first
      const existingAdj = await tx.inventoryAdjustment.findUnique({
        where: { idempotencyKey: input.idempotencyKey.trim() },
      });
      if (existingAdj) {
        if (existingAdj.returnItemId !== input.returnItemId) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: 'Idempotency key already used for a different return item.',
          });
        }
        return this.toSummary(existingAdj);
      }

      // 2. Lock ReturnItem FOR UPDATE
      await tx.$queryRaw`
        SELECT "id" FROM "ReturnItem" WHERE "id" = ${input.returnItemId} FOR UPDATE
      `;
      const returnItem = await tx.returnItem.findUnique({
        where: { id: input.returnItemId },
        include: {
          returnRequest: {
            select: { id: true, vendorOrderId: true, status: true },
          },
        },
      });
      if (!returnItem) {
        throw new NotFoundException('ReturnItem not found');
      }

      if (
        returnItem.returnRequest.status !== ReturnRequestStatus.INSPECTED &&
        returnItem.returnRequest.status !== ReturnRequestStatus.CLOSED
      ) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'RETURN_NOT_INSPECTED',
          message: `Cannot restock return item while return request is ${returnItem.returnRequest.status}.`,
        });
      }

      if (returnItem.inspectionOutcome !== ReturnInspectionOutcome.APPROVED_FOR_RESTOCK) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'INSPECTION_OUTCOME_NOT_RESTOCKABLE',
          message: `Only APPROVED_FOR_RESTOCK items may be restocked (current outcome: ${returnItem.inspectionOutcome ?? 'NONE'}).`,
        });
      }

      const remainingRestockable =
        returnItem.acceptedQuantity - returnItem.restockedQuantity;
      if (input.quantity > remainingRestockable) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'EXCESS_RESTOCK_QUANTITY',
          message: `Requested restock quantity (${input.quantity}) exceeds remaining eligible inspected quantity (${remainingRestockable}).`,
        });
      }

      // 3. Lock ProductOffer FOR UPDATE in deterministic order
      const offers = await this.inventoryService.lockOffersForUpdate(tx, [
        returnItem.productOfferId,
      ]);
      const offer = offers.get(returnItem.productOfferId);
      if (!offer) {
        throw new NotFoundException('ProductOffer not found');
      }

      const stockBefore = offer.stockQuantity;
      const stockAfter = stockBefore + input.quantity;

      await tx.productOffer.update({
        where: { id: offer.id },
        data: { stockQuantity: { increment: input.quantity } },
      });

      await tx.returnItem.update({
        where: { id: returnItem.id },
        data: { restockedQuantity: { increment: input.quantity } },
      });

      const adjustment = await tx.inventoryAdjustment.create({
        data: {
          adjustmentNumber: this.generateAdjustmentNumber(),
          type: InventoryAdjustmentType.RETURN_RESTOCK,
          status: InventoryAdjustmentStatus.AUTHORIZED_APPLIED,
          productOfferId: offer.id,
          returnRequestId: returnItem.returnRequestId,
          returnItemId: returnItem.id,
          quantityDelta: input.quantity,
          stockBefore,
          stockAfter,
          inspectionOutcome: returnItem.inspectionOutcome,
          authorizedByUserId: adminUserId,
          authorizationNote: input.authorizationNote.trim(),
          idempotencyKey: input.idempotencyKey.trim(),
        },
      });

      await tx.returnEvent.create({
        data: {
          returnRequestId: returnItem.returnRequestId,
          vendorOrderId: returnItem.returnRequest.vendorOrderId,
          actorId: adminUserId,
          actorRole: 'ADMIN',
          action: 'INVENTORY_RESTOCK_AUTHORIZED',
          fromStatus: returnItem.returnRequest.status,
          toStatus: returnItem.returnRequest.status,
          note: `Restocked ${input.quantity} unit(s) to offer ${offer.id} (${stockBefore} -> ${stockAfter}).`,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: 'INVENTORY_RESTOCK_AUTHORIZED',
          entityType: 'InventoryAdjustment',
          entityId: adjustment.id,
          before: { stockQuantity: stockBefore, restockedQuantity: returnItem.restockedQuantity },
          after: {
            stockQuantity: stockAfter,
            restockedQuantity: returnItem.restockedQuantity + input.quantity,
            returnItemId: returnItem.id,
          },
        },
      });

      return this.toSummary(adjustment);
    });
  }
}
