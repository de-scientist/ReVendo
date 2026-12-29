import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  BrandStatus,
  CartStatus,
  CategoryStatus,
  CheckoutQuoteStatus,
  CommissionRuleScope,
  Prisma,
  ProductOfferCondition,
  ProductOfferStatus,
  ProductStatus,
  ReturnPolicyType,
  ShopStatus,
  SellerStatus,
  UserStatus,
  WarrantyType,
} from '@prisma/client';
import { CheckoutQuoteResponseSchema } from '@revendo/contracts';
import { CommissionService } from '../commission/commission.service';
import type { AppEnv } from '../config/env';
import type { CheckoutCartRecord } from './checkout.repository';
import { CheckoutService } from './checkout.service';

const NOW = new Date('2026-12-29T12:00:00.000Z');

function makeCartItem(overrides: Partial<CheckoutCartRecord['items'][number]> = {}) {
  const offerId = overrides.productOfferId ?? 'offer_1';
  return {
    id: 'ci_1',
    cartId: 'cart_1',
    productOfferId: offerId,
    quantity: 2,
    observedUnitPriceMinor: 50_000n,
    priceObservedAt: NOW,
    priceAcknowledgedAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    productOffer: {
      id: offerId,
      priceMinor: 50_000n,
      currency: 'KES',
      stockQuantity: 10,
      condition: ProductOfferCondition.NEW,
      status: ProductOfferStatus.ACTIVE,
      vendorSku: 'SKU-1',
      warrantyType: WarrantyType.MANUFACTURER,
      warrantyDurationMonths: 12,
      returnPolicyType: ReturnPolicyType.ACCEPTED,
      returnWindowDays: 7,
      shopId: 'shop_1',
      sellerProfileId: 'seller_1',
      productId: 'prod_1',
      shop: {
        id: 'shop_1',
        name: 'Shop One',
        slug: 'shop-one',
        county: 'Nairobi',
        town: 'Westlands',
        status: ShopStatus.ACTIVE,
      },
      sellerProfile: {
        id: 'seller_1',
        userId: 'vendor_user_1',
        status: SellerStatus.APPROVED,
        user: { status: UserStatus.ACTIVE },
      },
      product: {
        id: 'prod_1',
        name: 'ThinkPad T14',
        slug: 'thinkpad-t14',
        model: 'T14',
        status: ProductStatus.ACTIVE,
        categoryId: 'cat_1',
        brand: { id: 'brand_1', name: 'Lenovo', status: BrandStatus.ACTIVE },
        category: { id: 'cat_1', status: CategoryStatus.ACTIVE },
      },
    },
    ...overrides,
  } as CheckoutCartRecord['items'][number];
}

function makeCart(items: CheckoutCartRecord['items'], overrides: Partial<CheckoutCartRecord> = {}): CheckoutCartRecord {
  return {
    id: 'cart_1',
    userId: 'buyer_1',
    currency: 'KES',
    status: CartStatus.ACTIVE,
    expiresAt: new Date(Date.now() + 86_400_000),
    createdAt: NOW,
    updatedAt: NOW,
    user: { id: 'buyer_1', status: UserStatus.ACTIVE },
    items,
    ...overrides,
  };
}

describe('CheckoutService (unit)', () => {
  const env = { CHECKOUT_QUOTE_TTL_SECONDS: 900 } as AppEnv;

  function buildHarness(options: {
    cart?: CheckoutCartRecord | null;
    commissionRuleActive?: boolean;
    existingIdempotency?: {
      key: string;
      statusCode: number | null;
      response: unknown;
      expiresAt: Date;
    } | null;
    existingQuote?: Record<string, unknown> | null;
  }) {
    const createdQuotes: Record<string, unknown>[] = [];
    const createdGroups: Record<string, unknown>[] = [];
    const createdItems: Record<string, unknown>[] = [];
    const createdSnapshots: Record<string, unknown>[] = [];
    const auditLogs: Record<string, unknown>[] = [];
    const idempotencyStore = new Map<string, { statusCode: number | null; response: unknown; expiresAt: Date }>();

    if (options.existingIdempotency) {
      idempotencyStore.set(options.existingIdempotency.key, {
        statusCode: options.existingIdempotency.statusCode,
        response: options.existingIdempotency.response,
        expiresAt: options.existingIdempotency.expiresAt,
      });
    }

    const tx = {
      $queryRaw: jest.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const sql = strings.join(' ');
        if (sql.includes('INSERT INTO "IdempotencyKey"')) {
          const [key, , responseJson, , expiresAt] = values as [string, string, string, Date, Date];
          if (idempotencyStore.has(key)) {
            return [];
          }
          idempotencyStore.set(key, {
            statusCode: null,
            response: JSON.parse(responseJson),
            expiresAt,
          });
          return [{ key }];
        }
        return [];
      }),
      cart: {
        findUnique: jest.fn(async () => options.cart ?? null),
      },
      idempotencyKey: {
        create: jest.fn(async ({ data }: { data: { key: string; statusCode: number | null; response: unknown; expiresAt: Date } }) => {
          if (idempotencyStore.has(data.key)) {
            throw new Prisma.PrismaClientKnownRequestError('Unique constraint', {
              code: 'P2002',
              clientVersion: '6.16.0',
            });
          }
          idempotencyStore.set(data.key, {
            statusCode: data.statusCode,
            response: data.response,
            expiresAt: data.expiresAt,
          });
          return data;
        }),
        findUnique: jest.fn(async ({ where }: { where: { key: string } }) => {
          const entry = idempotencyStore.get(where.key);
          return entry ? { key: where.key, ...entry } : null;
        }),
        update: jest.fn(async ({ where, data }: { where: { key: string }; data: { statusCode: number | null; response: unknown; expiresAt?: Date } }) => {
          const prev = idempotencyStore.get(where.key);
          const next = {
            statusCode: data.statusCode,
            response: data.response,
            expiresAt: data.expiresAt ?? prev?.expiresAt ?? new Date(Date.now() + 86_400_000),
          };
          idempotencyStore.set(where.key, next);
          return next;
        }),
      },
      checkoutQuote: {
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const rec = {
            id: `quote_${createdQuotes.length + 1}`,
            invalidatedAt: null,
            invalidationReason: null,
            cancelledAt: null,
            createdAt: NOW,
            updatedAt: NOW,
            ...data,
          };
          createdQuotes.push(rec);
          return rec;
        }),
        update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          return {
            ...(options.existingQuote ?? {}),
            id: where.id,
            ...data,
          };
        }),
        findUniqueOrThrow: jest.fn(async ({ where }: { where: { id: string } }) => {
          const quote = createdQuotes.find((q) => q.id === where.id)!;
          const groups = createdGroups
            .filter((g) => g.quoteId === where.id)
            .map((g) => ({
              ...g,
              items: createdItems
                .filter((i) => i.vendorGroupId === g.id)
                .map((i) => ({
                  ...i,
                  commissionSnapshot: createdSnapshots.find((s) => s.quoteItemId === i.id) ?? null,
                })),
            }));
          return {
            ...quote,
            supersededByQuote: null,
            vendorGroups: groups,
          };
        }),
      },
      checkoutVendorGroup: {
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const rec = { id: `vg_${createdGroups.length + 1}`, createdAt: NOW, ...data };
          createdGroups.push(rec);
          return rec;
        }),
      },
      checkoutQuoteItem: {
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const rec = { id: `qi_${createdItems.length + 1}`, createdAt: NOW, ...data };
          createdItems.push(rec);
          return rec;
        }),
      },
      checkoutQuoteCommissionSnapshot: {
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const rec = { id: `cs_${createdSnapshots.length + 1}`, ...data };
          createdSnapshots.push(rec);
          return rec;
        }),
      },
      auditLog: {
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          auditLogs.push(data);
          return data;
        }),
      },
    };

    const prisma = {
      $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    };

    const repo = {
      lockActiveCartForBuyer: jest.fn(async () => options.cart ?? null),
      lockOffersInOrder: jest.fn(async () => undefined),
      findQuoteByIdForBuyer: jest.fn(async () => options.existingQuote ?? null),
      lockQuoteForBuyer: jest.fn(async () => options.existingQuote ?? null),
      markQuoteExpired: jest.fn(async (id: string) => ({
        ...(options.existingQuote ?? {}),
        id,
        status: CheckoutQuoteStatus.EXPIRED,
        invalidatedAt: NOW,
        invalidationReason: 'Quote validity window elapsed.',
      })),
      listQuotesForBuyer: jest.fn(async () => [0, []]),
    };

    const commissionService = {
      calculateItemCommission: jest.fn(async ({ baseAmountMinor }: { baseAmountMinor: bigint }) => {
        if (options.commissionRuleActive === false) return null;
        const commissionMinor = (baseAmountMinor * 1000n + 5000n) / 10000n;
        return {
          rule: {
            id: 'cr_global_default_kes_v1',
            scope: CommissionRuleScope.GLOBAL_DEFAULT,
            version: 1,
            rateBps: 1000,
            fixedFeeMinor: 0n,
            applyToDelivery: false,
          },
          baseAmountMinor,
          commissionMinor,
          vendorProceedsMinor: baseAmountMinor - commissionMinor,
          roundingMode: 'HALF_UP' as const,
          calculatedAt: NOW,
        };
      }),
    } as unknown as CommissionService;

    const service = new CheckoutService(prisma as never, repo as never, commissionService, env);
    return { service, createdQuotes, createdGroups, createdItems, createdSnapshots, auditLogs };
  }

  it('creates an authoritative multi-vendor quote and reconciles BigInt subtotals', async () => {
    const item1 = makeCartItem({ id: 'ci_1', productOfferId: 'offer_1', quantity: 2 });
    const item2 = makeCartItem({
      id: 'ci_2',
      productOfferId: 'offer_2',
      quantity: 1,
      observedUnitPriceMinor: 120_000n,
      productOffer: {
        ...makeCartItem().productOffer,
        id: 'offer_2',
        priceMinor: 120_000n,
        shopId: 'shop_2',
        sellerProfileId: 'seller_2',
        shop: {
          id: 'shop_2',
          name: 'Shop Two',
          slug: 'shop-two',
          county: 'Mombasa',
          town: 'Nyali',
          status: ShopStatus.ACTIVE,
        },
        sellerProfile: {
          id: 'seller_2',
          userId: 'vendor_user_2',
          status: SellerStatus.APPROVED,
          user: { status: UserStatus.ACTIVE },
        },
      },
    });
    const item3 = makeCartItem({
      id: 'ci_3',
      productOfferId: 'offer_3',
      quantity: 3,
      observedUnitPriceMinor: 10_000n,
      productOffer: {
        ...makeCartItem().productOffer,
        id: 'offer_3',
        priceMinor: 10_000n,
      },
    });

    const { service, auditLogs } = buildHarness({
      cart: makeCart([item1, item2, item3]),
    });

    const quote = await service.createQuote('buyer_1', {});
    expect(CheckoutQuoteResponseSchema.safeParse(quote).success).toBe(true);
    expect(quote.vendorGroupCount).toBe(2);
    expect(quote.itemCount).toBe(3);
    expect(quote.totalQuantity).toBe(6);
    expect(quote.merchandiseSubtotalMinor).toBe('250000'); // 100k + 30k + 120k
    expect(quote.deliveryTotalMinor).toBeNull();
    expect(quote.taxTotalMinor).toBeNull();
    expect(quote.grandTotalMinor).toBeNull();
    expect(quote.readiness.pricingReady).toBe(true);
    expect(quote.readiness.deliveryPricingReady).toBe(false);
    expect(quote.readiness.taxPricingReady).toBe(false);
    expect(quote.readiness.readyForOrderCreation).toBe(false);
    expect(quote.reservesStock).toBe(false);
    expect(quote.createsOrder).toBe(false);
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0].action).toBe('CHECKOUT_QUOTE_CREATED');
  });

  it('rejects empty cart and expired cart', async () => {
    const { service: s1 } = buildHarness({ cart: makeCart([]) });
    await expect(s1.createQuote('buyer_1', {})).rejects.toThrow(BadRequestException);

    const { service: s2 } = buildHarness({
      cart: makeCart([makeCartItem()], { expiresAt: new Date(Date.now() - 1000) }),
    });
    await expect(s2.createQuote('buyer_1', {})).rejects.toThrow(ConflictException);
  });

  it('rejects unacknowledged price change, insufficient stock, out of stock, and all 7-link ineligibility states', async () => {
    const scenarios: Array<{ name: string; item: CheckoutCartRecord['items'][number] }> = [
      {
        name: 'price changed',
        item: makeCartItem({ observedUnitPriceMinor: 40_000n }),
      },
      {
        name: 'insufficient stock',
        item: makeCartItem({
          quantity: 5,
          productOffer: { ...makeCartItem().productOffer, stockQuantity: 2 },
        }),
      },
      {
        name: 'out of stock',
        item: makeCartItem({
          productOffer: { ...makeCartItem().productOffer, stockQuantity: 0 },
        }),
      },
      {
        name: 'suspended vendor',
        item: makeCartItem({
          productOffer: {
            ...makeCartItem().productOffer,
            sellerProfile: {
              ...makeCartItem().productOffer.sellerProfile,
              status: SellerStatus.SUSPENDED,
            },
          },
        }),
      },
      {
        name: 'closed shop',
        item: makeCartItem({
          productOffer: {
            ...makeCartItem().productOffer,
            shop: { ...makeCartItem().productOffer.shop, status: ShopStatus.CLOSED },
          },
        }),
      },
      {
        name: 'inactive product',
        item: makeCartItem({
          productOffer: {
            ...makeCartItem().productOffer,
            product: { ...makeCartItem().productOffer.product, status: ProductStatus.ARCHIVED },
          },
        }),
      },
      {
        name: 'inactive brand',
        item: makeCartItem({
          productOffer: {
            ...makeCartItem().productOffer,
            product: {
              ...makeCartItem().productOffer.product,
              brand: { ...makeCartItem().productOffer.product.brand, status: BrandStatus.INACTIVE },
            },
          },
        }),
      },
      {
        name: 'inactive category',
        item: makeCartItem({
          productOffer: {
            ...makeCartItem().productOffer,
            product: {
              ...makeCartItem().productOffer.product,
              category: { ...makeCartItem().productOffer.product.category, status: CategoryStatus.ARCHIVED },
            },
          },
        }),
      },
    ];

    for (const scenario of scenarios) {
      const { service } = buildHarness({ cart: makeCart([scenario.item]) });
      await expect(service.createQuote('buyer_1', {})).rejects.toThrow(ConflictException);
    }
  });

  it('reports COMMISSION_POLICY_UNAVAILABLE instead of inventing a rate when no rule exists', async () => {
    const { service } = buildHarness({
      cart: makeCart([makeCartItem()]),
      commissionRuleActive: false,
    });

    const quote = await service.createQuote('buyer_1', {});
    expect(quote.readiness.commissionReady).toBe(false);
    expect(quote.estimatedCommissionTotalMinor).toBeNull();
    expect(quote.issues.some((i) => i.code === 'COMMISSION_POLICY_UNAVAILABLE')).toBe(true);
  });

  it('supports idempotent retries and rejects conflicting idempotency key reuse', async () => {
    const { service } = buildHarness({ cart: makeCart([makeCartItem()]) });

    const first = await service.createQuote('buyer_1', {}, 'idem-key-1');
    const retry = await service.createQuote('buyer_1', {}, 'idem-key-1');
    expect(retry.id).toBe(first.id);

    await expect(
      service.createQuote('buyer_1', { cartId: 'other_cart' }, 'idem-key-1'),
    ).rejects.toThrow(ConflictException);
  });

  it('enforces quote expiration on read and rejects cancelling an expired quote', async () => {
    const expiredQuoteRecord = {
      id: 'quote_exp',
      quoteNumber: 'QT-2026-EXP',
      buyerUserId: 'buyer_1',
      cartId: 'cart_1',
      status: CheckoutQuoteStatus.READY,
      supersedesQuoteId: null,
      supersededByQuote: null,
      currency: 'KES',
      itemCount: 1,
      totalQuantity: 1,
      vendorGroupCount: 1,
      merchandiseSubtotalMinor: 50_000n,
      deliveryTotalMinor: null,
      taxTotalMinor: null,
      paymentFeeMinor: null,
      grandTotalMinor: null,
      pricingReady: true,
      deliveryPricingReady: false,
      taxPricingReady: false,
      paymentMethodReady: false,
      commissionReady: true,
      readyForOrderCreation: false,
      estimatedCommissionTotalMinor: 5_000n,
      estimatedVendorProceedsTotalMinor: 45_000n,
      policySnapshot: {},
      issues: [],
      createdAt: NOW,
      expiresAt: new Date(Date.now() - 60_000),
      invalidatedAt: null,
      invalidationReason: null,
      cancelledAt: null,
      vendorGroups: [],
    };

    const { service } = buildHarness({ existingQuote: expiredQuoteRecord });
    const fetched = await service.getQuote('buyer_1', 'quote_exp');
    expect(fetched.status).toBe('EXPIRED');
    expect(fetched.canRefresh).toBe(true);
    expect(fetched.canCancel).toBe(false);

    await expect(service.cancelQuote('buyer_1', 'quote_exp', {})).rejects.toThrow(
      ConflictException,
    );
  });

  it('throws NotFoundException when quote does not belong to buyer', async () => {
    const { service } = buildHarness({ existingQuote: null });
    await expect(service.getQuote('buyer_2', 'quote_1')).rejects.toThrow(NotFoundException);
  });
});
