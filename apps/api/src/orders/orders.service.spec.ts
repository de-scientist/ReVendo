import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  BrandStatus,
  CartStatus,
  CategoryStatus,
  CheckoutGroupStatus,
  CheckoutQuoteStatus,
  CommissionRuleScope,
  InventoryReservationStatus,
  ProductOfferCondition,
  ProductOfferStatus,
  ProductStatus,
  ReturnPolicyType,
  SellerStatus,
  ShopStatus,
  UserStatus,
  VendorOrderStatus,
  WarrantyType,
} from '@prisma/client';
import { AppEnv } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { OrdersRepository } from './orders.repository';
import { OrdersService } from './orders.service';
import { ReservationExpirationService } from './reservation-expiration.service';

describe('OrdersService (Unit)', () => {
  const NOW = new Date();
  const FUTURE = new Date(NOW.getTime() + 30 * 60_000);
  const PAST = new Date(NOW.getTime() - 30 * 60_000);

  let service: OrdersService;
  let prismaMock: {
    $transaction: jest.Mock;
    sellerProfile: { findUnique: jest.Mock };
  };
  let ordersRepoMock: jest.Mocked<OrdersRepository>;
  let inventoryMock: jest.Mocked<InventoryService>;
  let expirationMock: jest.Mocked<ReservationExpirationService>;

  const envMock = {
    INVENTORY_RESERVATION_TTL_SECONDS: 900,
  } as unknown as AppEnv;

  function makeQuote(overrides: Record<string, unknown> = {}) {
    return {
      id: 'cq_1',
      quoteNumber: 'QT-2026-ABC123',
      buyerUserId: 'buyer_1',
      cartId: 'cart_1',
      status: CheckoutQuoteStatus.READY,
      currency: 'KES',
      itemCount: 2,
      totalQuantity: 3,
      vendorGroupCount: 2,
      merchandiseSubtotalMinor: 350000n,
      pricingReady: true,
      commissionReady: true,
      expiresAt: FUTURE,
      cart: { id: 'cart_1', userId: 'buyer_1', status: CartStatus.ACTIVE },
      vendorGroups: [
        {
          id: 'vg_1',
          shopId: 'shop_1',
          sellerProfileId: 'sp_1',
          shopName: 'Alpha Shop',
          shopSlug: 'alpha-shop',
          shopCounty: 'Nairobi',
          shopTown: 'Nairobi',
          itemCount: 1,
          totalQuantity: 2,
          merchandiseSubtotalMinor: 200000n,
          items: [
            {
              id: 'qi_1',
              productId: 'prod_1',
              productOfferId: 'offer_1',
              shopId: 'shop_1',
              sellerProfileId: 'sp_1',
              categoryId: 'cat_1',
              productName: 'ThinkPad X1',
              productSlug: 'thinkpad-x1',
              productModel: 'Gen 11',
              brandName: 'Lenovo',
              shopName: 'Alpha Shop',
              vendorSku: 'SKU-1',
              condition: ProductOfferCondition.NEW,
              warrantyType: WarrantyType.MANUFACTURER,
              warrantyDurationMonths: 12,
              returnPolicyType: ReturnPolicyType.ACCEPTED,
              returnWindowDays: 7,
              quantity: 2,
              unitPriceMinor: 100000n,
              lineSubtotalMinor: 200000n,
              currency: 'KES',
              commissionSnapshot: {
                commissionRuleId: 'cr_1',
                ruleScope: CommissionRuleScope.GLOBAL_DEFAULT,
                ruleVersion: 1,
                rateBps: 1000,
                fixedFeeMinor: 0n,
                applyToDelivery: false,
                baseAmountMinor: 200000n,
                commissionMinor: 20000n,
                vendorProceedsMinor: 180000n,
                roundingMode: 'HALF_UP',
                calculatedAt: NOW,
              },
            },
          ],
        },
        {
          id: 'vg_2',
          shopId: 'shop_2',
          sellerProfileId: 'sp_2',
          shopName: 'Beta Shop',
          shopSlug: 'beta-shop',
          shopCounty: 'Mombasa',
          shopTown: 'Mombasa',
          itemCount: 1,
          totalQuantity: 1,
          merchandiseSubtotalMinor: 150000n,
          items: [
            {
              id: 'qi_2',
              productId: 'prod_2',
              productOfferId: 'offer_2',
              shopId: 'shop_2',
              sellerProfileId: 'sp_2',
              categoryId: 'cat_1',
              productName: 'Dell Monitor',
              productSlug: 'dell-monitor',
              productModel: 'U2723QE',
              brandName: 'Dell',
              shopName: 'Beta Shop',
              vendorSku: 'SKU-2',
              condition: ProductOfferCondition.NEW,
              warrantyType: WarrantyType.SELLER,
              warrantyDurationMonths: 6,
              returnPolicyType: ReturnPolicyType.ACCEPTED,
              returnWindowDays: 7,
              quantity: 1,
              unitPriceMinor: 150000n,
              lineSubtotalMinor: 150000n,
              currency: 'KES',
              commissionSnapshot: {
                commissionRuleId: 'cr_1',
                ruleScope: CommissionRuleScope.GLOBAL_DEFAULT,
                ruleVersion: 1,
                rateBps: 1000,
                fixedFeeMinor: 0n,
                applyToDelivery: false,
                baseAmountMinor: 150000n,
                commissionMinor: 15000n,
                vendorProceedsMinor: 135000n,
                roundingMode: 'HALF_UP',
                calculatedAt: NOW,
              },
            },
          ],
        },
      ],
      ...overrides,
    };
  }

  function makeLiveOffer(id: string, sellerUserId: string, priceMinor: bigint) {
    return {
      id,
      priceMinor,
      currency: 'KES',
      stockQuantity: 10,
      reservedQuantity: 0,
      status: ProductOfferStatus.ACTIVE,
      sellerProfileId: id === 'offer_1' ? 'sp_1' : 'sp_2',
      shopId: id === 'offer_1' ? 'shop_1' : 'shop_2',
      productId: id === 'offer_1' ? 'prod_1' : 'prod_2',
      shop: { id: id === 'offer_1' ? 'shop_1' : 'shop_2', name: 'Shop', status: ShopStatus.ACTIVE },
      sellerProfile: {
        id: id === 'offer_1' ? 'sp_1' : 'sp_2',
        userId: sellerUserId,
        status: SellerStatus.APPROVED,
        user: { status: UserStatus.ACTIVE },
      },
      product: {
        id: id === 'offer_1' ? 'prod_1' : 'prod_2',
        name: 'Product',
        status: ProductStatus.ACTIVE,
        brand: { status: BrandStatus.ACTIVE },
        category: { status: CategoryStatus.ACTIVE },
      },
    };
  }

  beforeEach(() => {
    prismaMock = {
      $transaction: jest.fn(),
      sellerProfile: { findUnique: jest.fn() },
    };
    ordersRepoMock = {
      findCheckoutGroupByIdForBuyer: jest.fn(),
      lockCheckoutGroupForBuyer: jest.fn(),
      lockVendorOrderForBuyer: jest.fn(),
      listCheckoutGroupsForBuyer: jest.fn(),
      findVendorOrderByIdForBuyer: jest.fn(),
      listVendorOrdersForSeller: jest.fn(),
    } as unknown as jest.Mocked<OrdersRepository>;
    inventoryMock = {
      lockOffersForUpdate: jest.fn(),
      reserveForOrderItems: jest.fn(),
      releaseReservations: jest.fn(),
      reconcileReservedQuantities: jest.fn(),
    } as unknown as jest.Mocked<InventoryService>;
    expirationMock = {
      expireDueReservations: jest.fn(),
    } as unknown as jest.Mocked<ReservationExpirationService>;

    service = new OrdersService(
      prismaMock as unknown as PrismaService,
      ordersRepoMock,
      inventoryMock,
      expirationMock,
      envMock,
    );
  });

  it('rejects non-existent or cross-buyer quote with NotFoundException', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
    prismaMock.$transaction.mockImplementation(async (fn) => fn(tx));

    await expect(service.convertQuoteToOrder('other_buyer', 'cq_1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it.each([
    [CheckoutQuoteStatus.CONVERTED, FUTURE],
    [CheckoutQuoteStatus.SUPERSEDED, FUTURE],
    [CheckoutQuoteStatus.CANCELLED, FUTURE],
    [CheckoutQuoteStatus.INVALIDATED, FUTURE],
    [CheckoutQuoteStatus.EXPIRED, FUTURE],
    [CheckoutQuoteStatus.READY, PAST],
  ])('rejects quote in status %s (expiresAt=%s)', async (status, expiresAt) => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'cq_1', status, expiresAt }]),
      checkoutQuote: {
        findUniqueOrThrow: jest.fn().mockResolvedValue(makeQuote({ status, expiresAt })),
      },
    };
    prismaMock.$transaction.mockImplementation(async (fn) => fn(tx));

    await expect(service.convertQuoteToOrder('buyer_1', 'cq_1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('rejects quote conversion when commissionReady is false without reserving inventory', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'cq_1', status: CheckoutQuoteStatus.READY, expiresAt: FUTURE }]),
      checkoutQuote: {
        findUniqueOrThrow: jest.fn().mockResolvedValue(makeQuote({ commissionReady: false })),
      },
    };
    prismaMock.$transaction.mockImplementation(async (fn) => fn(tx));

    await expect(service.convertQuoteToOrder('buyer_1', 'cq_1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(inventoryMock.lockOffersForUpdate).not.toHaveBeenCalled();
    expect(inventoryMock.reserveForOrderItems).not.toHaveBeenCalled();
  });

  it('rejects conversion on price mismatch and preserves quote', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'cq_1', status: CheckoutQuoteStatus.READY, expiresAt: FUTURE }]),
      checkoutQuote: {
        findUniqueOrThrow: jest.fn().mockResolvedValue(makeQuote()),
      },
      productOffer: {
        findMany: jest.fn().mockResolvedValue([
          makeLiveOffer('offer_1', 'v1', 120000n), // changed from 100000n
          makeLiveOffer('offer_2', 'v2', 150000n),
        ]),
      },
    };
    inventoryMock.lockOffersForUpdate.mockResolvedValue(
      new Map([
        ['offer_1', { id: 'offer_1', stockQuantity: 10, reservedQuantity: 0, priceMinor: 120000n, currency: 'KES', status: 'ACTIVE' }],
        ['offer_2', { id: 'offer_2', stockQuantity: 10, reservedQuantity: 0, priceMinor: 150000n, currency: 'KES', status: 'ACTIVE' }],
      ]),
    );
    prismaMock.$transaction.mockImplementation(async (fn) => fn(tx));

    await expect(service.convertQuoteToOrder('buyer_1', 'cq_1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(inventoryMock.reserveForOrderItems).not.toHaveBeenCalled();
  });

  it('rejects vendor portal listing for non-approved seller', async () => {
    prismaMock.sellerProfile.findUnique.mockResolvedValue({
      id: 'sp_1',
      status: SellerStatus.PENDING,
    });

    await expect(service.listVendorOrdersForSeller('user_1', {})).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('creates multi-vendor CheckoutGroup and VendorOrders with BigInt serialization', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'cq_1', status: CheckoutQuoteStatus.READY, expiresAt: FUTURE }]),
      checkoutQuote: {
        findUniqueOrThrow: jest.fn().mockResolvedValue(makeQuote()),
        update: jest.fn().mockResolvedValue({}),
      },
      cart: { update: jest.fn().mockResolvedValue({}) },
      productOffer: {
        findMany: jest.fn().mockResolvedValue([
          makeLiveOffer('offer_1', 'v1', 100000n),
          makeLiveOffer('offer_2', 'v2', 150000n),
        ]),
      },
      checkoutGroup: {
        create: jest.fn().mockResolvedValue({ id: 'cg_1' }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'cg_1',
          orderNumber: 'RV-2026-123456',
          sourceQuoteId: 'cq_1',
          status: CheckoutGroupStatus.AWAITING_PAYMENT,
          currency: 'KES',
          itemCount: 2,
          totalQuantity: 3,
          vendorOrderCount: 2,
          merchandiseSubtotalMinor: 350000n,
          deliveryTotalMinor: null,
          taxTotalMinor: null,
          paymentFeeMinor: null,
          grandTotalMinor: null,
          paymentStatus: 'UNPAID',
          policySnapshot: {
            deliveryPolicyStatus: 'UNRESOLVED',
            taxPolicyStatus: 'UNRESOLVED',
            paymentMethodReady: false,
            reservationTtlSeconds: 900,
            reservationTtlOwnerApproved: false,
          },
          reservationExpiresAt: FUTURE,
          cancelledAt: null,
          cancellationReason: null,
          expiredAt: null,
          createdAt: NOW,
          updatedAt: NOW,
          vendorOrders: [
            {
              id: 'vo_1',
              vendorOrderNumber: 'RV-2026-123456-1',
              checkoutGroupId: 'cg_1',
              sellerProfileId: 'sp_1',
              shopId: 'shop_1',
              shopName: 'Alpha Shop',
              shopSlug: 'alpha-shop',
              shopCounty: 'Nairobi',
              shopTown: 'Nairobi',
              status: VendorOrderStatus.AWAITING_PAYMENT,
              currency: 'KES',
              itemCount: 1,
              totalQuantity: 2,
              merchandiseSubtotalMinor: 200000n,
              deliveryFeeMinor: null,
              commissionTotalMinor: 20000n,
              vendorProceedsTotalMinor: 180000n,
              reservationExpiresAt: FUTURE,
              cancelledAt: null,
              cancellationReason: null,
              expiredAt: null,
              createdAt: NOW,
              updatedAt: NOW,
              items: [
                {
                  id: 'oi_1',
                  sourceQuoteItemId: 'qi_1',
                  productId: 'prod_1',
                  productOfferId: 'offer_1',
                  shopId: 'shop_1',
                  sellerProfileId: 'sp_1',
                  categoryId: 'cat_1',
                  productName: 'ThinkPad X1',
                  productSlug: 'thinkpad-x1',
                  productModel: 'Gen 11',
                  brandName: 'Lenovo',
                  shopName: 'Alpha Shop',
                  vendorSku: 'SKU-1',
                  condition: ProductOfferCondition.NEW,
                  warrantyType: WarrantyType.MANUFACTURER,
                  warrantyDurationMonths: 12,
                  returnPolicyType: ReturnPolicyType.ACCEPTED,
                  returnWindowDays: 7,
                  quantity: 2,
                  unitPriceMinor: 100000n,
                  lineSubtotalMinor: 200000n,
                  currency: 'KES',
                  commissionSnapshot: null,
                  reservation: {
                    id: 'res_1',
                    reservationRef: 'RES-1',
                    productOfferId: 'offer_1',
                    quantity: 2,
                    status: InventoryReservationStatus.ACTIVE,
                    expiresAt: FUTURE,
                    committedAt: null,
                    releasedAt: null,
                    expiredAt: null,
                    consumedAt: null,
                    releaseReason: null,
                  },
                },
              ],
            },
          ],
        }),
      },
      checkoutGroupStatusHistory: { create: jest.fn().mockResolvedValue({}) },
      vendorOrder: { create: jest.fn().mockResolvedValue({ id: 'vo_1' }) },
      orderStatusHistory: { create: jest.fn().mockResolvedValue({}) },
      orderItem: { create: jest.fn().mockResolvedValue({ id: 'oi_1' }) },
      orderCommissionSnapshot: { create: jest.fn().mockResolvedValue({}) },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };

    inventoryMock.lockOffersForUpdate.mockResolvedValue(
      new Map([
        ['offer_1', { id: 'offer_1', stockQuantity: 10, reservedQuantity: 0, priceMinor: 100000n, currency: 'KES', status: 'ACTIVE' }],
        ['offer_2', { id: 'offer_2', stockQuantity: 10, reservedQuantity: 0, priceMinor: 150000n, currency: 'KES', status: 'ACTIVE' }],
      ]),
    );
    inventoryMock.reserveForOrderItems.mockResolvedValue([{} as never, {} as never]);
    prismaMock.$transaction.mockImplementation(async (fn) => fn(tx));

    const result = await service.convertQuoteToOrder('buyer_1', 'cq_1');
    expect(result.orderNumber).toBe('RV-2026-123456');
    expect(result.merchandiseSubtotalMinor).toBe('350000');
    expect(result.paymentStatus).toBe('UNPAID');
    expect(result.paymentProcessed).toBe(false);
    expect(inventoryMock.reserveForOrderItems).toHaveBeenCalledTimes(1);
  });
});
