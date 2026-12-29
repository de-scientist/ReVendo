import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  CartStatus,
  CheckoutGroupStatus,
  CheckoutQuoteStatus,
  InventoryReservationStatus,
  Prisma,
  SellerStatus,
  VendorOrderStatus,
} from '@prisma/client';
import {
  type BuyerVendorOrderResponse,
  type CheckoutGroupDetail,
  type CheckoutGroupListResponse,
  type CheckoutGroupPolicySnapshot,
  DEFAULT_CURRENCY,
  type OrderCreationErrorDetail,
  type VendorPortalOrderListResponse,
} from '@revendo/contracts';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { NotificationsService } from '../notifications/notifications.service';
import { evaluateOfferEligibility } from '../offers/offers.visibility';
import {
  toBuyerVendorOrderResponse,
  toCheckoutGroupDetail,
  toCheckoutGroupSummary,
  toVendorOrderDetail,
} from './orders.mapper';
import { CHECKOUT_GROUP_FULL_INCLUDE, OrdersRepository } from './orders.repository';
import type {
  CancelOrderDto,
  ListBuyerOrdersQueryDto,
  ListVendorOrdersQueryDto,
} from './dto/orders.dto';
import { ReservationExpirationService } from './reservation-expiration.service';

interface StoredOrderIdempotencyRecord {
  requestFingerprint?: string;
  body?: CheckoutGroupDetail;
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersRepo: OrdersRepository,
    private readonly inventoryService: InventoryService,
    private readonly expirationService: ReservationExpirationService,
    @Inject(APP_ENV) private readonly env: AppEnv,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  async convertQuoteToOrder(
    buyerUserId: string,
    quoteId: string,
    rawIdempotencyKey?: string,
  ): Promise<CheckoutGroupDetail> {
    const normalizedQuoteId = quoteId.trim();
    if (!normalizedQuoteId || normalizedQuoteId.length > 30) {
      throw new NotFoundException('Checkout quote not found');
    }

    const normalizedKey = this.normalizeIdempotencyKey(rawIdempotencyKey);
    const requestFingerprint = this.computeFingerprint({
      op: 'CONVERT_QUOTE',
      quoteId: normalizedQuoteId,
    });

    return this.prisma.$transaction(async (tx) => {
      let scopedIdempotencyKey: string | null = null;
      if (normalizedKey) {
        const idempotencyResult = await this.acquireIdempotencyKey(
          tx,
          'CONVERT_QUOTE',
          buyerUserId,
          normalizedKey,
          requestFingerprint,
        );
        if (idempotencyResult.cachedBody) {
          return idempotencyResult.cachedBody;
        }
        scopedIdempotencyKey = idempotencyResult.scopedKey;
      }

      const now = new Date();

      // 1. Lock the quote FOR UPDATE and verify buyer ownership
      const lockedQuoteRows = await tx.$queryRaw<
        Array<{ id: string; status: CheckoutQuoteStatus; expiresAt: Date }>
      >`
        SELECT "id", "status", "expiresAt"
        FROM "CheckoutQuote"
        WHERE "id" = ${normalizedQuoteId} AND "buyerUserId" = ${buyerUserId}
        FOR UPDATE
      `;

      if (lockedQuoteRows.length === 0) {
        throw new NotFoundException('Checkout quote not found');
      }

      const quote = await tx.checkoutQuote.findUniqueOrThrow({
        where: { id: normalizedQuoteId },
        include: {
          cart: {
            select: {
              id: true,
              userId: true,
              status: true,
            },
          },
          vendorGroups: {
            orderBy: [{ shopName: 'asc' }, { id: 'asc' }],
            include: {
              items: {
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                include: {
                  commissionSnapshot: true,
                },
              },
            },
          },
        },
      });

      // 2. Validate quote lifecycle state
      if (quote.status === CheckoutQuoteStatus.CONVERTED) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'QUOTE_ALREADY_CONVERTED',
          message: 'This checkout quote has already been converted into an order.',
        });
      }

      if (quote.status === CheckoutQuoteStatus.SUPERSEDED) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'QUOTE_SUPERSEDED',
          message: 'This checkout quote has been superseded by a newer quote.',
        });
      }

      if (quote.status === CheckoutQuoteStatus.CANCELLED) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'QUOTE_CANCELLED',
          message: 'This checkout quote has been cancelled.',
        });
      }

      if (quote.status === CheckoutQuoteStatus.INVALIDATED) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'QUOTE_INVALIDATED',
          message: 'This checkout quote is no longer valid.',
        });
      }

      if (quote.status === CheckoutQuoteStatus.EXPIRED || quote.expiresAt <= now) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'QUOTE_EXPIRED',
          message: 'This checkout quote has expired. Please refresh your quote.',
        });
      }

      if (quote.vendorGroups.length === 0 || quote.itemCount <= 0) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'QUOTE_EMPTY',
          message: 'Checkout quote contains no eligible items.',
        });
      }

      if (quote.cart.userId !== buyerUserId) {
        throw new ForbiddenException('Cart and quote ownership mismatch');
      }

      // 3. Commercial readiness gate: commission and merchandise pricing are mandatory
      if (!quote.pricingReady || !quote.commissionReady) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: quote.commissionReady
            ? 'COMMERCIAL_POLICY_UNRESOLVED'
            : 'COMMISSION_POLICY_UNAVAILABLE',
          message: quote.commissionReady
            ? 'Required commercial pricing policies are unresolved.'
            : 'Commission policy is unavailable for one or more items in this quote.',
          blockingPolicies: quote.commissionReady ? ['PRICING'] : ['COMMISSION_RULE'],
        });
      }

      const allQuoteItems = quote.vendorGroups.flatMap((group) => group.items);
      for (const item of allQuoteItems) {
        if (!item.commissionSnapshot) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            code: 'COMMISSION_POLICY_UNAVAILABLE',
            message: `Commission snapshot is missing for ${item.productName}.`,
            blockingPolicies: ['COMMISSION_RULE'],
          });
        }
      }

      // 4. Lock all referenced ProductOffer rows in deterministic ascending offerId order
      const offerIds = allQuoteItems.map((item) => item.productOfferId);
      const lockedOffers = await this.inventoryService.lockOffersForUpdate(tx, offerIds);

      // Load live eligibility relations for all referenced offers
      const liveOffers = await tx.productOffer.findMany({
        where: { id: { in: [...new Set(offerIds)] } },
        select: {
          id: true,
          priceMinor: true,
          currency: true,
          stockQuantity: true,
          reservedQuantity: true,
          status: true,
          sellerProfileId: true,
          shopId: true,
          productId: true,
          shop: {
            select: {
              id: true,
              name: true,
              status: true,
            },
          },
          sellerProfile: {
            select: {
              id: true,
              userId: true,
              status: true,
              user: { select: { status: true } },
            },
          },
          product: {
            select: {
              id: true,
              name: true,
              status: true,
              brand: { select: { status: true } },
              category: { select: { status: true } },
            },
          },
        },
      });
      const liveOfferMap = new Map(liveOffers.map((o) => [o.id, o]));

      // 5. Revalidate eligibility and price match against quote snapshots
      const validationFailures: OrderCreationErrorDetail[] = [];

      for (const item of allQuoteItems) {
        const liveOffer = liveOfferMap.get(item.productOfferId);
        const lockedOffer = lockedOffers.get(item.productOfferId);

        if (!liveOffer || !lockedOffer) {
          validationFailures.push({
            code: 'OFFER_UNAVAILABLE',
            message: `${item.productName} is no longer available.`,
            productOfferId: item.productOfferId,
            productName: item.productName,
          });
          continue;
        }

        if (liveOffer.sellerProfile.userId === buyerUserId) {
          validationFailures.push({
            code: 'SELF_PURCHASE_NOT_ALLOWED',
            message: `You cannot place an order for your own offer (${item.productName}).`,
            productOfferId: item.productOfferId,
            productName: item.productName,
          });
          continue;
        }

        const eligibility = evaluateOfferEligibility(liveOffer);
        if (!eligibility.isEligible) {
          const reason = eligibility.reasons[0];
          const mappedCode =
            reason === 'SHOP_UNAVAILABLE'
              ? 'SHOP_UNAVAILABLE'
              : reason === 'VENDOR_UNAVAILABLE' || reason === 'VENDOR_ACCOUNT_INACTIVE'
                ? 'VENDOR_UNAVAILABLE'
                : reason === 'PRODUCT_INACTIVE' ||
                    reason === 'BRAND_INACTIVE' ||
                    reason === 'CATEGORY_INACTIVE'
                  ? 'PRODUCT_UNAVAILABLE'
                  : 'OFFER_UNAVAILABLE';
          validationFailures.push({
            code: mappedCode,
            message: `${item.productName} is no longer eligible (${reason}).`,
            productOfferId: item.productOfferId,
            productName: item.productName,
          });
          continue;
        }

        if (liveOffer.currency !== DEFAULT_CURRENCY || item.currency !== DEFAULT_CURRENCY) {
          validationFailures.push({
            code: 'OFFER_UNAVAILABLE',
            message: `${item.productName} has an unsupported currency.`,
            productOfferId: item.productOfferId,
            productName: item.productName,
          });
          continue;
        }

        if (lockedOffer.priceMinor !== item.unitPriceMinor) {
          validationFailures.push({
            code: 'PRICE_CHANGED',
            message: `Price for ${item.productName} has changed since this quote was prepared. Please refresh your quote.`,
            productOfferId: item.productOfferId,
            productName: item.productName,
          });
        }
      }

      if (validationFailures.length > 0) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: validationFailures[0].code,
          message: validationFailures[0].message,
          issues: validationFailures,
        });
      }

      // 6. Create CheckoutGroup, VendorOrders, OrderItems, OrderCommissionSnapshots
      const reservationTtlSeconds = this.env.INVENTORY_RESERVATION_TTL_SECONDS;
      const reservationExpiresAt = new Date(now.getTime() + reservationTtlSeconds * 1000);
      const orderNumber = this.generateOrderNumber(now);

      const policySnapshot: CheckoutGroupPolicySnapshot = {
        deliveryPolicyStatus: 'UNRESOLVED',
        taxPolicyStatus: 'UNRESOLVED',
        paymentMethodReady: false,
        reservationTtlSeconds,
        reservationTtlOwnerApproved: false,
      };

      const checkoutGroup = await tx.checkoutGroup.create({
        data: {
          orderNumber,
          buyerUserId,
          sourceQuoteId: quote.id,
          status: CheckoutGroupStatus.AWAITING_PAYMENT,
          currency: DEFAULT_CURRENCY,
          itemCount: quote.itemCount,
          totalQuantity: quote.totalQuantity,
          vendorOrderCount: quote.vendorGroupCount,
          merchandiseSubtotalMinor: quote.merchandiseSubtotalMinor,
          deliveryTotalMinor: null,
          taxTotalMinor: null,
          paymentFeeMinor: null,
          grandTotalMinor: null,
          paymentStatus: 'UNPAID',
          policySnapshot: policySnapshot as unknown as Prisma.InputJsonValue,
          reservationExpiresAt,
        },
      });

      await tx.checkoutGroupStatusHistory.create({
        data: {
          checkoutGroupId: checkoutGroup.id,
          previousStatus: null,
          newStatus: CheckoutGroupStatus.AWAITING_PAYMENT,
          actorType: 'BUYER',
          actorUserId: buyerUserId,
          reason: 'ORDER_CREATED_FROM_QUOTE',
        },
      });

      const reserveInputs = [];

      for (let idx = 0; idx < quote.vendorGroups.length; idx += 1) {
        const group = quote.vendorGroups[idx];
        const vendorOrderNumber = `${orderNumber}-${idx + 1}`;

        let voCommissionTotal = 0n;
        let voVendorProceedsTotal = 0n;
        for (const item of group.items) {
          if (item.commissionSnapshot) {
            voCommissionTotal += item.commissionSnapshot.commissionMinor;
            voVendorProceedsTotal += item.commissionSnapshot.vendorProceedsMinor;
          }
        }

        const vendorOrder = await tx.vendorOrder.create({
          data: {
            vendorOrderNumber,
            checkoutGroupId: checkoutGroup.id,
            buyerUserId,
            sellerProfileId: group.sellerProfileId,
            shopId: group.shopId,
            shopName: group.shopName,
            shopSlug: group.shopSlug,
            shopCounty: group.shopCounty,
            shopTown: group.shopTown,
            status: VendorOrderStatus.AWAITING_PAYMENT,
            currency: DEFAULT_CURRENCY,
            itemCount: group.itemCount,
            totalQuantity: group.totalQuantity,
            merchandiseSubtotalMinor: group.merchandiseSubtotalMinor,
            deliveryFeeMinor: null,
            commissionTotalMinor: voCommissionTotal,
            vendorProceedsTotalMinor: voVendorProceedsTotal,
            reservationExpiresAt,
          },
        });

        await tx.orderStatusHistory.create({
          data: {
            vendorOrderId: vendorOrder.id,
            previousStatus: null,
            newStatus: VendorOrderStatus.AWAITING_PAYMENT,
            actorType: 'BUYER',
            actorUserId: buyerUserId,
            reason: 'ORDER_CREATED_FROM_QUOTE',
          },
        });

        for (const qItem of group.items) {
          const orderItem = await tx.orderItem.create({
            data: {
              vendorOrderId: vendorOrder.id,
              sourceQuoteItemId: qItem.id,
              productId: qItem.productId,
              productOfferId: qItem.productOfferId,
              shopId: qItem.shopId,
              sellerProfileId: qItem.sellerProfileId,
              categoryId: qItem.categoryId,
              productName: qItem.productName,
              productSlug: qItem.productSlug,
              productModel: qItem.productModel,
              brandName: qItem.brandName,
              shopName: qItem.shopName,
              vendorSku: qItem.vendorSku,
              condition: qItem.condition,
              warrantyType: qItem.warrantyType,
              warrantyDurationMonths: qItem.warrantyDurationMonths,
              returnPolicyType: qItem.returnPolicyType,
              returnWindowDays: qItem.returnWindowDays,
              quantity: qItem.quantity,
              unitPriceMinor: qItem.unitPriceMinor,
              lineSubtotalMinor: qItem.lineSubtotalMinor,
              currency: DEFAULT_CURRENCY,
            },
          });

          if (qItem.commissionSnapshot) {
            await tx.orderCommissionSnapshot.create({
              data: {
                orderItemId: orderItem.id,
                vendorOrderId: vendorOrder.id,
                commissionRuleId: qItem.commissionSnapshot.commissionRuleId,
                ruleScope: qItem.commissionSnapshot.ruleScope,
                ruleVersion: qItem.commissionSnapshot.ruleVersion,
                rateBps: qItem.commissionSnapshot.rateBps,
                fixedFeeMinor: qItem.commissionSnapshot.fixedFeeMinor,
                applyToDelivery: qItem.commissionSnapshot.applyToDelivery,
                baseAmountMinor: qItem.commissionSnapshot.baseAmountMinor,
                commissionMinor: qItem.commissionSnapshot.commissionMinor,
                vendorProceedsMinor: qItem.commissionSnapshot.vendorProceedsMinor,
                currency: DEFAULT_CURRENCY,
                roundingMode: qItem.commissionSnapshot.roundingMode,
                calculatedAt: qItem.commissionSnapshot.calculatedAt,
              },
            });
          }

          reserveInputs.push({
            productOfferId: qItem.productOfferId,
            productName: qItem.productName,
            checkoutGroupId: checkoutGroup.id,
            vendorOrderId: vendorOrder.id,
            orderItemId: orderItem.id,
            quantity: qItem.quantity,
          });
        }

        await tx.auditLog.create({
          data: {
            actorId: buyerUserId,
            action: 'VENDOR_ORDER_CREATED',
            entityType: 'VendorOrder',
            entityId: vendorOrder.id,
            after: {
              vendorOrderNumber,
              checkoutGroupId: checkoutGroup.id,
              shopId: group.shopId,
              merchandiseSubtotalMinor: group.merchandiseSubtotalMinor.toString(),
            },
          },
        });

        if (this.notificationsService) {
          const seller = await tx.sellerProfile.findUnique({
            where: { id: vendorOrder.sellerProfileId },
            select: { userId: true },
          });
          if (seller) {
            await this.notificationsService.enqueueNotificationInTx(tx, {
              recipientUserId: seller.userId,
              recipientRole: 'VENDOR',
              type: 'VENDOR_NEW_ORDER',
              title: `New order ${vendorOrderNumber}`,
              body: `A new order (${vendorOrderNumber}) for ${group.shopName} has been placed and is awaiting payment.`,
              entityType: 'VendorOrder',
              entityId: vendorOrder.id,
              dedupeKey: `vendor-new-order:${vendorOrder.id}`,
              metadata: {
                vendorOrderId: vendorOrder.id,
                vendorOrderNumber,
                checkoutGroupId: checkoutGroup.id,
              },
            });
          }
        }
      }

      if (this.notificationsService) {
        await this.notificationsService.enqueueNotificationInTx(tx, {
          recipientUserId: buyerUserId,
          recipientRole: 'BUYER',
          type: 'ORDER_CREATED',
          title: `Order ${orderNumber} created`,
          body: `Your order ${orderNumber} has been created and is awaiting payment confirmation.`,
          entityType: 'CheckoutGroup',
          entityId: checkoutGroup.id,
          dedupeKey: `order-created:${checkoutGroup.id}:buyer`,
          metadata: {
            checkoutGroupId: checkoutGroup.id,
            orderNumber,
          },
        });
      }

      // 7. Atomically reserve inventory (aborts whole transaction on any stock shortfall)
      const reservations = await this.inventoryService.reserveForOrderItems(
        tx,
        reserveInputs,
        reservationExpiresAt,
        lockedOffers,
      );

      // 8. Mark quote CONVERTED and cart CONVERTED
      await tx.checkoutQuote.update({
        where: { id: quote.id },
        data: {
          status: CheckoutQuoteStatus.CONVERTED,
          convertedAt: now,
        },
      });

      if (quote.cart.status === CartStatus.ACTIVE) {
        await tx.cart.update({
          where: { id: quote.cart.id },
          data: { status: CartStatus.CONVERTED },
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: buyerUserId,
          action: 'CHECKOUT_GROUP_CREATED',
          entityType: 'CheckoutGroup',
          entityId: checkoutGroup.id,
          after: {
            orderNumber,
            sourceQuoteId: quote.id,
            vendorOrderCount: quote.vendorGroupCount,
            merchandiseSubtotalMinor: quote.merchandiseSubtotalMinor.toString(),
            reservationCount: reservations.length,
            reservationExpiresAt: reservationExpiresAt.toISOString(),
          },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: buyerUserId,
          action: 'CHECKOUT_QUOTE_CONVERTED',
          entityType: 'CheckoutQuote',
          entityId: quote.id,
          before: { status: CheckoutQuoteStatus.READY },
          after: {
            status: CheckoutQuoteStatus.CONVERTED,
            checkoutGroupId: checkoutGroup.id,
          },
        },
      });

      const fullGroup = await tx.checkoutGroup.findUniqueOrThrow({
        where: { id: checkoutGroup.id },
        include: CHECKOUT_GROUP_FULL_INCLUDE,
      });

      const response = toCheckoutGroupDetail(fullGroup);

      if (scopedIdempotencyKey) {
        await this.completeIdempotencyKey(tx, scopedIdempotencyKey, requestFingerprint, response);
      }

      return response;
    });
  }

  async getCheckoutGroup(
    buyerUserId: string,
    checkoutGroupId: string,
  ): Promise<CheckoutGroupDetail> {
    const existing = await this.ordersRepo.findCheckoutGroupByIdForBuyer(
      checkoutGroupId,
      buyerUserId,
    );
    if (!existing) {
      throw new NotFoundException('Checkout group not found');
    }

    const now = new Date();
    if (
      existing.status === CheckoutGroupStatus.AWAITING_PAYMENT &&
      existing.reservationExpiresAt <= now
    ) {
      await this.expirationService.expireDueReservations({
        now,
        checkoutGroupId: existing.id,
      });
      const refreshed = await this.ordersRepo.findCheckoutGroupByIdForBuyer(
        checkoutGroupId,
        buyerUserId,
      );
      if (!refreshed) {
        throw new NotFoundException('Checkout group not found');
      }
      return toCheckoutGroupDetail(refreshed);
    }

    return toCheckoutGroupDetail(existing);
  }

  async listBuyerOrders(
    buyerUserId: string,
    query: ListBuyerOrdersQueryDto,
  ): Promise<CheckoutGroupListResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;

    const [rows, total] = await this.ordersRepo.listCheckoutGroupsForBuyer(buyerUserId, {
      page,
      pageSize,
      status: query.status,
    });

    return {
      data: rows.map(toCheckoutGroupSummary),
      page,
      pageSize,
      total,
    };
  }

  async getBuyerVendorOrder(
    buyerUserId: string,
    orderId: string,
  ): Promise<BuyerVendorOrderResponse> {
    const existing = await this.ordersRepo.findVendorOrderByIdForBuyer(orderId, buyerUserId);
    if (!existing) {
      throw new NotFoundException('Order not found');
    }

    const now = new Date();
    if (
      existing.status === VendorOrderStatus.AWAITING_PAYMENT &&
      existing.reservationExpiresAt <= now
    ) {
      await this.expirationService.expireDueReservations({
        now,
        checkoutGroupId: existing.checkoutGroupId,
      });
      const refreshed = await this.ordersRepo.findVendorOrderByIdForBuyer(orderId, buyerUserId);
      if (!refreshed) {
        throw new NotFoundException('Order not found');
      }
      return toBuyerVendorOrderResponse(refreshed);
    }

    return toBuyerVendorOrderResponse(existing);
  }

  async cancelVendorOrder(
    buyerUserId: string,
    orderId: string,
    dto: CancelOrderDto,
  ): Promise<BuyerVendorOrderResponse> {
    const reason = dto.reason?.trim() || 'BUYER_CANCELLED';
    const now = new Date();

    const updatedId = await this.prisma.$transaction(async (tx) => {
      const lockedVo = await this.ordersRepo.lockVendorOrderForBuyer(orderId, buyerUserId, tx);
      if (!lockedVo) {
        throw new NotFoundException('Order not found');
      }

      const lockedGroup = await this.ordersRepo.lockCheckoutGroupForBuyer(
        lockedVo.checkoutGroupId,
        buyerUserId,
        tx,
      );
      if (!lockedGroup) {
        throw new NotFoundException('Checkout group not found');
      }

      if (
        lockedGroup.paymentStatus !== 'UNPAID' ||
        lockedGroup.status === CheckoutGroupStatus.PAID
      ) {
        throw new ConflictException('Paid orders cannot be cancelled via unpaid cancellation.');
      }

      const committedOrConsumedCount = await tx.inventoryReservation.count({
        where: {
          vendorOrderId: lockedVo.id,
          status: {
            in: [InventoryReservationStatus.COMMITTED, InventoryReservationStatus.CONSUMED],
          },
        },
      });
      if (committedOrConsumedCount > 0) {
        throw new ConflictException(
          'Committed or consumed reservations cannot be released via unpaid cancellation.',
        );
      }

      // Idempotent retry: already cancelled -> return without double-releasing stock
      if (lockedVo.status === VendorOrderStatus.CANCELLED) {
        return lockedVo.id;
      }

      if (lockedVo.status !== VendorOrderStatus.AWAITING_PAYMENT) {
        throw new ConflictException(
          `Order in status ${lockedVo.status} cannot be cancelled.`,
        );
      }

      const reservations = await tx.inventoryReservation.findMany({
        where: {
          vendorOrderId: lockedVo.id,
          status: InventoryReservationStatus.ACTIVE,
        },
        select: { id: true },
      });

      const releaseResult = await this.inventoryService.releaseReservations(
        tx,
        reservations.map((r) => r.id),
        'RELEASED',
        reason,
        now,
      );

      await tx.vendorOrder.update({
        where: { id: lockedVo.id },
        data: {
          status: VendorOrderStatus.CANCELLED,
          cancelledAt: now,
          cancellationReason: reason,
        },
      });

      await tx.orderStatusHistory.create({
        data: {
          vendorOrderId: lockedVo.id,
          previousStatus: VendorOrderStatus.AWAITING_PAYMENT,
          newStatus: VendorOrderStatus.CANCELLED,
          actorType: 'BUYER',
          actorUserId: buyerUserId,
          reason,
        },
      });

      await this.recomputeCheckoutGroupStatusAfterCancel(
        tx,
        lockedGroup.id,
        lockedGroup.status,
        buyerUserId,
        reason,
        now,
      );

      await tx.auditLog.create({
        data: {
          actorId: buyerUserId,
          action: 'VENDOR_ORDER_CANCELLED',
          entityType: 'VendorOrder',
          entityId: lockedVo.id,
          before: { status: VendorOrderStatus.AWAITING_PAYMENT },
          after: {
            status: VendorOrderStatus.CANCELLED,
            reason,
            releasedReservationCount: releaseResult.releasedCount,
            releasedOfferQuantities: releaseResult.releasedOfferQuantities,
          },
        },
      });

      return lockedVo.id;
    });

    const refreshed = await this.ordersRepo.findVendorOrderByIdForBuyer(updatedId, buyerUserId);
    if (!refreshed) {
      throw new NotFoundException('Order not found');
    }
    return toBuyerVendorOrderResponse(refreshed);
  }

  async cancelCheckoutGroup(
    buyerUserId: string,
    checkoutGroupId: string,
    dto: CancelOrderDto,
  ): Promise<CheckoutGroupDetail> {
    const reason = dto.reason?.trim() || 'BUYER_CANCELLED_GROUP';
    const now = new Date();

    const updatedGroupId = await this.prisma.$transaction(async (tx) => {
      const lockedGroup = await this.ordersRepo.lockCheckoutGroupForBuyer(
        checkoutGroupId,
        buyerUserId,
        tx,
      );
      if (!lockedGroup) {
        throw new NotFoundException('Checkout group not found');
      }

      if (
        lockedGroup.paymentStatus !== 'UNPAID' ||
        lockedGroup.status === CheckoutGroupStatus.PAID
      ) {
        throw new ConflictException('Paid orders cannot be cancelled via unpaid cancellation.');
      }

      const committedOrConsumedCount = await tx.inventoryReservation.count({
        where: {
          checkoutGroupId: lockedGroup.id,
          status: {
            in: [InventoryReservationStatus.COMMITTED, InventoryReservationStatus.CONSUMED],
          },
        },
      });
      if (committedOrConsumedCount > 0) {
        throw new ConflictException(
          'Committed or consumed reservations cannot be released via unpaid cancellation.',
        );
      }

      if (lockedGroup.status === CheckoutGroupStatus.CANCELLED) {
        return lockedGroup.id;
      }

      if (lockedGroup.status !== CheckoutGroupStatus.AWAITING_PAYMENT) {
        throw new ConflictException(
          `Checkout group in status ${lockedGroup.status} cannot be cancelled.`,
        );
      }

      const childOrders = await tx.vendorOrder.findMany({
        where: { checkoutGroupId: lockedGroup.id },
        orderBy: [{ id: 'asc' }],
        select: { id: true, status: true },
      });

      const cancellableIds = childOrders
        .filter((vo) => vo.status === VendorOrderStatus.AWAITING_PAYMENT)
        .map((vo) => vo.id);

      const activeReservations = await tx.inventoryReservation.findMany({
        where: {
          vendorOrderId: { in: cancellableIds },
          status: InventoryReservationStatus.ACTIVE,
        },
        select: { id: true },
      });

      const releaseResult = await this.inventoryService.releaseReservations(
        tx,
        activeReservations.map((r) => r.id),
        'RELEASED',
        reason,
        now,
      );

      for (const voId of cancellableIds) {
        await tx.vendorOrder.update({
          where: { id: voId },
          data: {
            status: VendorOrderStatus.CANCELLED,
            cancelledAt: now,
            cancellationReason: reason,
          },
        });

        await tx.orderStatusHistory.create({
          data: {
            vendorOrderId: voId,
            previousStatus: VendorOrderStatus.AWAITING_PAYMENT,
            newStatus: VendorOrderStatus.CANCELLED,
            actorType: 'BUYER',
            actorUserId: buyerUserId,
            reason,
          },
        });
      }

      await this.recomputeCheckoutGroupStatusAfterCancel(
        tx,
        lockedGroup.id,
        lockedGroup.status,
        buyerUserId,
        reason,
        now,
      );

      await tx.auditLog.create({
        data: {
          actorId: buyerUserId,
          action: 'CHECKOUT_GROUP_CANCELLED',
          entityType: 'CheckoutGroup',
          entityId: lockedGroup.id,
          before: { status: lockedGroup.status },
          after: {
            status: CheckoutGroupStatus.CANCELLED,
            reason,
            cancelledVendorOrders: cancellableIds.length,
            releasedReservationCount: releaseResult.releasedCount,
          },
        },
      });

      return lockedGroup.id;
    });

    const refreshed = await this.ordersRepo.findCheckoutGroupByIdForBuyer(
      updatedGroupId,
      buyerUserId,
    );
    if (!refreshed) {
      throw new NotFoundException('Checkout group not found');
    }
    return toCheckoutGroupDetail(refreshed);
  }

  async listVendorOrdersForSeller(
    userId: string,
    query: ListVendorOrdersQueryDto,
  ): Promise<VendorPortalOrderListResponse> {
    const sellerProfile = await this.prisma.sellerProfile.findUnique({
      where: { userId },
      select: { id: true, status: true },
    });

    if (!sellerProfile || sellerProfile.status !== SellerStatus.APPROVED) {
      throw new ForbiddenException('An approved vendor profile is required to view vendor orders');
    }

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;

    const [rows, total] = await this.ordersRepo.listVendorOrdersForSeller(sellerProfile.id, {
      page,
      pageSize,
      status: query.status,
    });

    return {
      data: rows.map(toVendorOrderDetail),
      page,
      pageSize,
      total,
    };
  }

  private async recomputeCheckoutGroupStatusAfterCancel(
    tx: Prisma.TransactionClient,
    checkoutGroupId: string,
    previousStatus: CheckoutGroupStatus,
    buyerUserId: string,
    reason: string,
    now: Date,
  ): Promise<void> {
    const childOrders = await tx.vendorOrder.findMany({
      where: { checkoutGroupId },
      select: { status: true },
    });

    const hasAwaitingPayment = childOrders.some(
      (c) => c.status === VendorOrderStatus.AWAITING_PAYMENT,
    );
    if (hasAwaitingPayment) {
      return;
    }

    const hasCancelled = childOrders.some((c) => c.status === VendorOrderStatus.CANCELLED);
    const nextStatus = hasCancelled
      ? CheckoutGroupStatus.CANCELLED
      : CheckoutGroupStatus.EXPIRED;

    if (nextStatus !== previousStatus) {
      await tx.checkoutGroup.update({
        where: { id: checkoutGroupId },
        data: {
          status: nextStatus,
          ...(nextStatus === CheckoutGroupStatus.CANCELLED
            ? { cancelledAt: now, cancellationReason: reason }
            : { expiredAt: now }),
        },
      });

      await tx.checkoutGroupStatusHistory.create({
        data: {
          checkoutGroupId,
          previousStatus,
          newStatus: nextStatus,
          actorType: 'BUYER',
          actorUserId: buyerUserId,
          reason,
        },
      });
    }
  }

  private normalizeIdempotencyKey(raw?: string): string | null {
    if (raw === undefined) return null;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 100) {
      throw new BadRequestException(
        'Idempotency-Key header must be a non-empty string up to 100 characters',
      );
    }
    return trimmed;
  }

  private computeFingerprint(payload: Record<string, unknown>): string {
    return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  }

  private generateOrderNumber(now: Date): string {
    const year = now.getUTCFullYear();
    const token = crypto.randomBytes(5).toString('hex').toUpperCase();
    return `RV-${year}-${token}`;
  }

  private async acquireIdempotencyKey(
    tx: Prisma.TransactionClient,
    operation: string,
    buyerUserId: string,
    rawKey: string,
    requestFingerprint: string,
  ): Promise<{ scopedKey: string; cachedBody?: CheckoutGroupDetail }> {
    const scopedKey =
      'ord:' +
      crypto
        .createHash('sha256')
        .update(`${operation}:${buyerUserId}:${rawKey}`)
        .digest('hex');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const initialResponseJson = JSON.stringify({ requestFingerprint });

    const inserted = await tx.$queryRaw<Array<{ key: string }>>`
      INSERT INTO "IdempotencyKey" ("key", "ownerType", "ownerId", "statusCode", "response", "createdAt", "expiresAt")
      VALUES (${scopedKey}, 'USER', ${buyerUserId}, NULL, ${initialResponseJson}::jsonb, ${now}, ${expiresAt})
      ON CONFLICT ("key") DO NOTHING
      RETURNING "key"
    `;

    if (inserted.length > 0) {
      return { scopedKey };
    }

    const existing = await tx.idempotencyKey.findUnique({
      where: { key: scopedKey },
    });

    if (!existing) {
      throw new ConflictException('Concurrent idempotency key conflict');
    }

    if (existing.expiresAt.getTime() <= now.getTime()) {
      await tx.idempotencyKey.update({
        where: { key: scopedKey },
        data: {
          statusCode: null,
          response: { requestFingerprint } as Prisma.InputJsonValue,
          expiresAt,
        },
      });
      return { scopedKey };
    }

    const stored = (existing.response ?? {}) as StoredOrderIdempotencyRecord;
    if (stored.requestFingerprint !== requestFingerprint) {
      throw new ConflictException(
        'Idempotency-Key was already used with a different request payload',
      );
    }

    if (existing.statusCode === null || !stored.body) {
      throw new ConflictException('Order creation request with this Idempotency-Key is in progress');
    }

    return { scopedKey, cachedBody: stored.body };
  }

  private async completeIdempotencyKey(
    tx: Prisma.TransactionClient,
    scopedKey: string,
    requestFingerprint: string,
    body: CheckoutGroupDetail,
  ): Promise<void> {
    await tx.idempotencyKey.update({
      where: { key: scopedKey },
      data: {
        statusCode: 201,
        response: {
          requestFingerprint,
          body,
        } as unknown as Prisma.InputJsonValue,
      },
    });
  }
}
