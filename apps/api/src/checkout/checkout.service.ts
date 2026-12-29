import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CheckoutQuoteStatus, Prisma, UserStatus } from '@prisma/client';
import {
  type CheckoutQuoteIssue,
  type CheckoutQuoteListResponse,
  type CheckoutQuotePolicySnapshot,
  type CheckoutQuoteResponse,
  DEFAULT_CURRENCY,
} from '@revendo/contracts';
import { CommissionCalculationResult, CommissionService } from '../commission/commission.service';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { evaluateOfferEligibility } from '../offers/offers.visibility';
import { toCheckoutQuoteResponse, toCheckoutQuoteSummary } from './checkout.mapper';
import {
  CHECKOUT_CART_INCLUDE,
  CHECKOUT_QUOTE_FULL_INCLUDE,
  type CheckoutCartRecord,
  CheckoutRepository,
} from './checkout.repository';
import type {
  CancelCheckoutQuoteDto,
  CreateCheckoutQuoteDto,
  ListCheckoutQuotesQueryDto,
} from './dto/checkout.dto';

interface ItemValidationFailure {
  cartItemId: string;
  productOfferId: string;
  productName: string;
  code: string;
  message: string;
}

interface StoredIdempotencyRecord {
  requestFingerprint?: string;
  body?: CheckoutQuoteResponse;
}

@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly checkoutRepo: CheckoutRepository,
    private readonly commissionService: CommissionService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async createQuote(
    buyerUserId: string,
    dto: CreateCheckoutQuoteDto,
    rawIdempotencyKey?: string,
  ): Promise<CheckoutQuoteResponse> {
    const normalizedKey = this.normalizeIdempotencyKey(rawIdempotencyKey);
    const requestFingerprint = this.computeFingerprint({
      op: 'CREATE_QUOTE',
      cartId: dto.cartId ?? null,
    });

    return this.prisma.$transaction(async (tx) => {
      let scopedIdempotencyKey: string | null = null;
      if (normalizedKey) {
        const idempotencyResult = await this.acquireIdempotencyKey(
          tx,
          'CREATE_QUOTE',
          buyerUserId,
          normalizedKey,
          requestFingerprint,
        );
        if (idempotencyResult.cachedBody) {
          return idempotencyResult.cachedBody;
        }
        scopedIdempotencyKey = idempotencyResult.scopedKey;
      }

      const quote = await this.buildAndPersistQuote(tx, {
        buyerUserId,
        expectedCartId: dto.cartId,
        idempotencyKey: normalizedKey ?? undefined,
        requestFingerprint,
        supersedesQuoteId: null,
        auditAction: 'CHECKOUT_QUOTE_CREATED',
      });

      if (scopedIdempotencyKey) {
        await this.completeIdempotencyKey(tx, scopedIdempotencyKey, requestFingerprint, quote);
      }

      return quote;
    });
  }

  async getQuote(buyerUserId: string, quoteId: string): Promise<CheckoutQuoteResponse> {
    const existing = await this.checkoutRepo.findQuoteByIdForBuyer(quoteId, buyerUserId);
    if (!existing) {
      throw new NotFoundException('Checkout quote not found');
    }

    const now = new Date();
    if (
      existing.status === CheckoutQuoteStatus.READY &&
      existing.expiresAt.getTime() <= now.getTime()
    ) {
      const expired = await this.prisma.$transaction(async (tx) => {
        const locked = await this.checkoutRepo.lockQuoteForBuyer(quoteId, buyerUserId, tx);
        if (!locked) {
          throw new NotFoundException('Checkout quote not found');
        }
        if (locked.status === CheckoutQuoteStatus.READY && locked.expiresAt <= now) {
          const updated = await this.checkoutRepo.markQuoteExpired(quoteId, tx);
          await tx.auditLog.create({
            data: {
              actorId: buyerUserId,
              action: 'CHECKOUT_QUOTE_EXPIRED',
              entityType: 'CheckoutQuote',
              entityId: quoteId,
              before: { status: CheckoutQuoteStatus.READY },
              after: { status: CheckoutQuoteStatus.EXPIRED },
            },
          });
          return updated;
        }
        return this.checkoutRepo.findQuoteByIdForBuyer(quoteId, buyerUserId, tx);
      });

      if (!expired) {
        throw new NotFoundException('Checkout quote not found');
      }
      return toCheckoutQuoteResponse(expired, now);
    }

    return toCheckoutQuoteResponse(existing, now);
  }

  async listQuotes(
    buyerUserId: string,
    query: ListCheckoutQuotesQueryDto,
  ): Promise<CheckoutQuoteListResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const now = new Date();

    const [total, rows] = await this.checkoutRepo.listQuotesForBuyer(buyerUserId, {
      page,
      pageSize,
      status: query.status,
    });

    return {
      data: rows.map((row) => toCheckoutQuoteSummary(row, now)),
      page,
      pageSize,
      total,
    };
  }

  async refreshQuote(
    buyerUserId: string,
    quoteId: string,
    rawIdempotencyKey?: string,
  ): Promise<CheckoutQuoteResponse> {
    const normalizedKey = this.normalizeIdempotencyKey(rawIdempotencyKey);
    const requestFingerprint = this.computeFingerprint({
      op: 'REFRESH_QUOTE',
      quoteId,
    });

    return this.prisma.$transaction(async (tx) => {
      let scopedIdempotencyKey: string | null = null;
      if (normalizedKey) {
        const idempotencyResult = await this.acquireIdempotencyKey(
          tx,
          'REFRESH_QUOTE',
          buyerUserId,
          normalizedKey,
          requestFingerprint,
        );
        if (idempotencyResult.cachedBody) {
          return idempotencyResult.cachedBody;
        }
        scopedIdempotencyKey = idempotencyResult.scopedKey;
      }

      const lockedQuote = await this.checkoutRepo.lockQuoteForBuyer(quoteId, buyerUserId, tx);
      if (!lockedQuote) {
        throw new NotFoundException('Checkout quote not found');
      }

      if (lockedQuote.status === CheckoutQuoteStatus.CANCELLED) {
        throw new ConflictException('Cancelled quotes cannot be refreshed');
      }
      if (lockedQuote.status === CheckoutQuoteStatus.SUPERSEDED) {
        throw new ConflictException('Quote has already been superseded by a newer quote');
      }

      const newQuote = await this.buildAndPersistQuote(tx, {
        buyerUserId,
        expectedCartId: undefined,
        idempotencyKey: normalizedKey ?? undefined,
        requestFingerprint,
        supersedesQuoteId: lockedQuote.id,
        auditAction: 'CHECKOUT_QUOTE_REFRESHED',
      });

      await tx.checkoutQuote.update({
        where: { id: lockedQuote.id },
        data: {
          status: CheckoutQuoteStatus.SUPERSEDED,
          invalidatedAt: new Date(),
          invalidationReason: `Superseded by quote ${newQuote.quoteNumber}`,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: buyerUserId,
          action: 'CHECKOUT_QUOTE_SUPERSEDED',
          entityType: 'CheckoutQuote',
          entityId: lockedQuote.id,
          before: { status: lockedQuote.status },
          after: {
            status: CheckoutQuoteStatus.SUPERSEDED,
            supersededByQuoteId: newQuote.id,
          },
        },
      });

      if (scopedIdempotencyKey) {
        await this.completeIdempotencyKey(tx, scopedIdempotencyKey, requestFingerprint, newQuote);
      }

      return newQuote;
    });
  }

  async cancelQuote(
    buyerUserId: string,
    quoteId: string,
    dto: CancelCheckoutQuoteDto,
  ): Promise<CheckoutQuoteResponse> {
    const now = new Date();
    const record = await this.prisma.$transaction(async (tx) => {
      const locked = await this.checkoutRepo.lockQuoteForBuyer(quoteId, buyerUserId, tx);
      if (!locked) {
        throw new NotFoundException('Checkout quote not found');
      }

      if (locked.status === CheckoutQuoteStatus.READY && locked.expiresAt <= now) {
        await this.checkoutRepo.markQuoteExpired(quoteId, tx);
        throw new ConflictException('Cannot cancel an expired quote');
      }

      if (locked.status !== CheckoutQuoteStatus.READY) {
        throw new ConflictException(`Cannot cancel quote in ${locked.status} status`);
      }

      const reason = dto.reason?.trim() || 'Cancelled by buyer';
      const updated = await tx.checkoutQuote.update({
        where: { id: quoteId },
        data: {
          status: CheckoutQuoteStatus.CANCELLED,
          cancelledAt: now,
          invalidatedAt: now,
          invalidationReason: reason,
        },
        include: CHECKOUT_QUOTE_FULL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          actorId: buyerUserId,
          action: 'CHECKOUT_QUOTE_CANCELLED',
          entityType: 'CheckoutQuote',
          entityId: quoteId,
          before: { status: CheckoutQuoteStatus.READY },
          after: { status: CheckoutQuoteStatus.CANCELLED, reason },
        },
      });

      return updated;
    });

    return toCheckoutQuoteResponse(record, now);
  }

  private async buildAndPersistQuote(
    tx: Prisma.TransactionClient,
    params: {
      buyerUserId: string;
      expectedCartId?: string;
      idempotencyKey?: string;
      requestFingerprint: string;
      supersedesQuoteId: string | null;
      auditAction: string;
    },
  ): Promise<CheckoutQuoteResponse> {
    const now = new Date();
    const initialCart = await this.checkoutRepo.lockActiveCartForBuyer(params.buyerUserId, tx);
    if (!initialCart) {
      throw new BadRequestException('No active cart found');
    }

    if (params.expectedCartId && params.expectedCartId !== initialCart.id) {
      throw new NotFoundException('Cart not found');
    }

    if (initialCart.items.length === 0) {
      throw new BadRequestException('Cannot prepare checkout quote for an empty cart');
    }

    if (initialCart.expiresAt.getTime() <= now.getTime()) {
      throw new ConflictException('Cart has expired');
    }

    if (initialCart.user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException('Buyer account is not active');
    }

    // Lock all referenced offers in deterministic ascending order before reading authoritative state.
    const offerIds = initialCart.items.map((item) => item.productOfferId);
    await this.checkoutRepo.lockOffersInOrder(offerIds, tx);

    const cart = (await tx.cart.findUnique({
      where: { id: initialCart.id },
      include: CHECKOUT_CART_INCLUDE,
    })) as CheckoutCartRecord | null;

    if (!cart || cart.items.length === 0) {
      throw new BadRequestException('Cannot prepare checkout quote for an empty cart');
    }

    const validationFailures = this.validateCartItemsForQuote(cart, params.buyerUserId);
    if (validationFailures.length > 0) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'CART_VALIDATION_FAILED',
        message: 'Cart items must be valid and price-acknowledged before preparing a checkout quote.',
        issues: validationFailures,
      });
    }

    // Group validated items deterministically by shopId.
    const groupedByShop = new Map<string, CheckoutCartRecord['items']>();
    for (const item of cart.items) {
      const shopId = item.productOffer.shopId;
      const existing = groupedByShop.get(shopId) ?? [];
      existing.push(item);
      groupedByShop.set(shopId, existing);
    }
    const sortedShopIds = Array.from(groupedByShop.keys()).sort((a, b) => a.localeCompare(b));

    let aggregateItemCount = 0;
    let aggregateTotalQuantity = 0;
    let aggregateMerchandiseSubtotalMinor = 0n;
    let aggregateCommissionMinor = 0n;
    let aggregateVendorProceedsMinor = 0n;
    let allCommissionConfigured = true;

    interface PreparedItem {
      cartItem: CheckoutCartRecord['items'][number];
      unitPriceMinor: bigint;
      lineSubtotalMinor: bigint;
      commission: CommissionCalculationResult | null;
    }

    interface PreparedVendorGroup {
      shopId: string;
      sellerProfileId: string;
      shopName: string;
      shopSlug: string;
      shopCounty: string | null;
      shopTown: string | null;
      itemCount: number;
      totalQuantity: number;
      merchandiseSubtotalMinor: bigint;
      estimatedCommissionMinor: bigint | null;
      estimatedVendorProceedsMinor: bigint | null;
      items: PreparedItem[];
    }

    const preparedGroups: PreparedVendorGroup[] = [];

    for (const shopId of sortedShopIds) {
      const shopItems = groupedByShop.get(shopId)!;
      const firstOffer = shopItems[0].productOffer;
      let groupSubtotalMinor = 0n;
      let groupQuantity = 0;
      let groupCommissionMinor = 0n;
      let groupVendorProceedsMinor = 0n;
      let groupCommissionComplete = true;
      const preparedItems: PreparedItem[] = [];

      for (const cartItem of shopItems) {
        const offer = cartItem.productOffer;
        const unitPriceMinor = offer.priceMinor;
        const lineSubtotalMinor = unitPriceMinor * BigInt(cartItem.quantity);

        const commission = await this.commissionService.calculateItemCommission(
          {
            sellerProfileId: offer.sellerProfileId,
            categoryId: offer.product.categoryId,
            currency: DEFAULT_CURRENCY,
            baseAmountMinor: lineSubtotalMinor,
            now,
          },
          tx,
        );

        if (commission) {
          groupCommissionMinor += commission.commissionMinor;
          groupVendorProceedsMinor += commission.vendorProceedsMinor;
        } else {
          groupCommissionComplete = false;
          allCommissionConfigured = false;
        }

        groupSubtotalMinor += lineSubtotalMinor;
        groupQuantity += cartItem.quantity;

        preparedItems.push({
          cartItem,
          unitPriceMinor,
          lineSubtotalMinor,
          commission,
        });
      }

      aggregateItemCount += preparedItems.length;
      aggregateTotalQuantity += groupQuantity;
      aggregateMerchandiseSubtotalMinor += groupSubtotalMinor;

      if (groupCommissionComplete) {
        aggregateCommissionMinor += groupCommissionMinor;
        aggregateVendorProceedsMinor += groupVendorProceedsMinor;
      }

      preparedGroups.push({
        shopId,
        sellerProfileId: firstOffer.sellerProfileId,
        shopName: firstOffer.shop.name,
        shopSlug: firstOffer.shop.slug,
        shopCounty: firstOffer.shop.county,
        shopTown: firstOffer.shop.town,
        itemCount: preparedItems.length,
        totalQuantity: groupQuantity,
        merchandiseSubtotalMinor: groupSubtotalMinor,
        estimatedCommissionMinor: groupCommissionComplete ? groupCommissionMinor : null,
        estimatedVendorProceedsMinor: groupCommissionComplete ? groupVendorProceedsMinor : null,
        items: preparedItems,
      });
    }

    const ttlSeconds = this.env.CHECKOUT_QUOTE_TTL_SECONDS;
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
    const quoteNumber = this.generateQuoteNumber(now);

    const policySnapshot: CheckoutQuotePolicySnapshot = {
      deliveryPolicyStatus: 'UNRESOLVED',
      taxPolicyStatus: 'UNRESOLVED',
      paymentFeePolicyStatus: 'PLATFORM_ABSORBED_EXPECTED',
      commissionApplyToDelivery: false,
      quoteTtlSeconds: ttlSeconds,
      quoteTtlOwnerApproved: false,
    };

    const issues: CheckoutQuoteIssue[] = [
      {
        code: 'DELIVERY_POLICY_UNRESOLVED',
        severity: 'WARNING',
        domain: 'DELIVERY',
        message:
          'Delivery pricing policy is not yet configured. Merchandise subtotal does not include delivery charges.',
      },
      {
        code: 'TAX_POLICY_UNRESOLVED',
        severity: 'WARNING',
        domain: 'TAX',
        message:
          'Tax and VAT treatment is not yet established. No tax amount has been added to this quote.',
      },
      {
        code: 'PAYMENT_METHOD_UNRESOLVED',
        severity: 'INFO',
        domain: 'PAYMENT',
        message:
          'Payment method selection is not active in checkout preparation. Processing fees are expected to be platform-absorbed pending provider sign-off.',
      },
      {
        code: 'QUOTE_TTL_UNAPPROVED_DEFAULT',
        severity: 'INFO',
        domain: 'LIFECYCLE',
        message: `Quote validity window is set to ${Math.round(ttlSeconds / 60)} minute(s) using a configurable default pending owner approval.`,
      },
    ];

    if (!allCommissionConfigured) {
      issues.push({
        code: 'COMMISSION_POLICY_UNAVAILABLE',
        severity: 'WARNING',
        domain: 'COMMISSION',
        message:
          'No active commission rule was found for one or more items. Commission breakdown is omitted.',
      });
    }

    const createdQuote = await tx.checkoutQuote.create({
      data: {
        quoteNumber,
        buyerUserId: params.buyerUserId,
        cartId: cart.id,
        status: CheckoutQuoteStatus.READY,
        supersedesQuoteId: params.supersedesQuoteId,
        currency: DEFAULT_CURRENCY,
        itemCount: aggregateItemCount,
        totalQuantity: aggregateTotalQuantity,
        vendorGroupCount: preparedGroups.length,
        merchandiseSubtotalMinor: aggregateMerchandiseSubtotalMinor,
        deliveryTotalMinor: null,
        taxTotalMinor: null,
        paymentFeeMinor: null,
        grandTotalMinor: null,
        pricingReady: true,
        deliveryPricingReady: false,
        taxPricingReady: false,
        paymentMethodReady: false,
        commissionReady: allCommissionConfigured,
        readyForOrderCreation: false,
        estimatedCommissionTotalMinor: allCommissionConfigured ? aggregateCommissionMinor : null,
        estimatedVendorProceedsTotalMinor: allCommissionConfigured
          ? aggregateVendorProceedsMinor
          : null,
        policySnapshot: policySnapshot as unknown as Prisma.InputJsonValue,
        issues: issues as unknown as Prisma.InputJsonValue,
        idempotencyKey: params.idempotencyKey ?? null,
        requestFingerprint: params.requestFingerprint,
        expiresAt,
      },
    });

    for (const group of preparedGroups) {
      const createdGroup = await tx.checkoutVendorGroup.create({
        data: {
          quoteId: createdQuote.id,
          shopId: group.shopId,
          sellerProfileId: group.sellerProfileId,
          shopName: group.shopName,
          shopSlug: group.shopSlug,
          shopCounty: group.shopCounty,
          shopTown: group.shopTown,
          currency: DEFAULT_CURRENCY,
          itemCount: group.itemCount,
          totalQuantity: group.totalQuantity,
          merchandiseSubtotalMinor: group.merchandiseSubtotalMinor,
          deliveryFeeMinor: null,
          deliveryPolicyStatus: 'UNRESOLVED',
          commercialPolicyStatus: 'UNRESOLVED_CHARGES',
          estimatedCommissionMinor: group.estimatedCommissionMinor,
          estimatedVendorProceedsMinor: group.estimatedVendorProceedsMinor,
        },
      });

      for (const preparedItem of group.items) {
        const offer = preparedItem.cartItem.productOffer;
        const createdItem = await tx.checkoutQuoteItem.create({
          data: {
            quoteId: createdQuote.id,
            vendorGroupId: createdGroup.id,
            cartItemId: preparedItem.cartItem.id,
            productId: offer.productId,
            productOfferId: offer.id,
            shopId: offer.shopId,
            sellerProfileId: offer.sellerProfileId,
            categoryId: offer.product.categoryId,
            productName: offer.product.name,
            productSlug: offer.product.slug,
            productModel: offer.product.model,
            brandName: offer.product.brand.name,
            shopName: offer.shop.name,
            vendorSku: offer.vendorSku,
            condition: offer.condition,
            warrantyType: offer.warrantyType,
            warrantyDurationMonths: offer.warrantyDurationMonths,
            returnPolicyType: offer.returnPolicyType,
            returnWindowDays: offer.returnWindowDays,
            quantity: preparedItem.cartItem.quantity,
            unitPriceMinor: preparedItem.unitPriceMinor,
            lineSubtotalMinor: preparedItem.lineSubtotalMinor,
            currency: DEFAULT_CURRENCY,
            priceObservedAt: preparedItem.cartItem.priceObservedAt ?? now,
            priceAcknowledgedAt: preparedItem.cartItem.priceAcknowledgedAt,
            availableStockAtQuote: Math.max(
              0,
              offer.stockQuantity - (offer.reservedQuantity ?? 0),
            ),
          },
        });

        if (preparedItem.commission) {
          await tx.checkoutQuoteCommissionSnapshot.create({
            data: {
              quoteItemId: createdItem.id,
              vendorGroupId: createdGroup.id,
              commissionRuleId: preparedItem.commission.rule.id,
              ruleScope: preparedItem.commission.rule.scope,
              ruleVersion: preparedItem.commission.rule.version,
              rateBps: preparedItem.commission.rule.rateBps,
              fixedFeeMinor: preparedItem.commission.rule.fixedFeeMinor,
              applyToDelivery: preparedItem.commission.rule.applyToDelivery,
              baseAmountMinor: preparedItem.commission.baseAmountMinor,
              commissionMinor: preparedItem.commission.commissionMinor,
              vendorProceedsMinor: preparedItem.commission.vendorProceedsMinor,
              currency: DEFAULT_CURRENCY,
              roundingMode: preparedItem.commission.roundingMode,
              calculatedAt: preparedItem.commission.calculatedAt,
            },
          });
        }
      }
    }

    await tx.auditLog.create({
      data: {
        actorId: params.buyerUserId,
        action: params.auditAction,
        entityType: 'CheckoutQuote',
        entityId: createdQuote.id,
        after: {
          status: CheckoutQuoteStatus.READY,
          quoteNumber,
          cartId: cart.id,
          vendorGroupCount: preparedGroups.length,
          itemCount: aggregateItemCount,
          merchandiseSubtotalMinor: aggregateMerchandiseSubtotalMinor.toString(),
        },
      },
    });

    const fullQuote = await tx.checkoutQuote.findUniqueOrThrow({
      where: { id: createdQuote.id },
      include: CHECKOUT_QUOTE_FULL_INCLUDE,
    });

    return toCheckoutQuoteResponse(fullQuote, now);
  }

  private validateCartItemsForQuote(
    cart: CheckoutCartRecord,
    buyerUserId: string,
  ): ItemValidationFailure[] {
    const failures: ItemValidationFailure[] = [];

    for (const item of cart.items) {
      const offer = item.productOffer;
      const productName = offer.product.name;

      if (offer.sellerProfile.userId === buyerUserId) {
        failures.push({
          cartItemId: item.id,
          productOfferId: offer.id,
          productName,
          code: 'SELF_PURCHASE_NOT_ALLOWED',
          message: 'You cannot prepare a checkout quote for your own offer.',
        });
        continue;
      }

      const eligibility = evaluateOfferEligibility(offer);
      for (const reason of eligibility.reasons) {
        failures.push({
          cartItemId: item.id,
          productOfferId: offer.id,
          productName,
          code: reason,
          message: `${productName} is currently unavailable (${reason}).`,
        });
      }

      if (offer.currency !== DEFAULT_CURRENCY) {
        failures.push({
          cartItemId: item.id,
          productOfferId: offer.id,
          productName,
          code: 'UNSUPPORTED_CURRENCY',
          message: `${productName} has an unsupported currency.`,
        });
      }

      const availableStock = Math.max(0, offer.stockQuantity - (offer.reservedQuantity ?? 0));
      if (availableStock <= 0) {
        failures.push({
          cartItemId: item.id,
          productOfferId: offer.id,
          productName,
          code: 'OUT_OF_STOCK',
          message: `${productName} is out of stock.`,
        });
      } else if (item.quantity > availableStock) {
        failures.push({
          cartItemId: item.id,
          productOfferId: offer.id,
          productName,
          code: 'INSUFFICIENT_STOCK',
          message: `Only ${availableStock} unit(s) of ${productName} are currently available.`,
        });
      }

      if (
        item.observedUnitPriceMinor === null ||
        offer.priceMinor !== item.observedUnitPriceMinor
      ) {
        failures.push({
          cartItemId: item.id,
          productOfferId: offer.id,
          productName,
          code: 'PRICE_ACKNOWLEDGEMENT_REQUIRED',
          message: `Price for ${productName} has changed and must be acknowledged in your cart first.`,
        });
      }
    }

    return failures;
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

  private generateQuoteNumber(now: Date): string {
    const year = now.getUTCFullYear();
    const token = crypto.randomBytes(5).toString('hex').toUpperCase();
    return `QT-${year}-${token}`;
  }

  private async acquireIdempotencyKey(
    tx: Prisma.TransactionClient,
    operation: string,
    buyerUserId: string,
    rawKey: string,
    requestFingerprint: string,
  ): Promise<{ scopedKey: string; cachedBody?: CheckoutQuoteResponse }> {
    const scopedKey =
      'cq:' +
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

    const stored = (existing.response ?? {}) as StoredIdempotencyRecord;
    if (stored.requestFingerprint !== requestFingerprint) {
      throw new ConflictException(
        'Idempotency-Key was already used with a different request payload',
      );
    }

    if (existing.statusCode === null || !stored.body) {
      throw new ConflictException('Checkout quote request with this Idempotency-Key is in progress');
    }

    return { scopedKey, cachedBody: stored.body };
  }

  private async completeIdempotencyKey(
    tx: Prisma.TransactionClient,
    scopedKey: string,
    requestFingerprint: string,
    body: CheckoutQuoteResponse,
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
