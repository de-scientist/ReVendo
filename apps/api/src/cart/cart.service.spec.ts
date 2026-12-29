import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  BrandStatus,
  CartStatus,
  CategoryStatus,
  Prisma,
  ProductOfferCondition,
  ProductOfferStatus,
  ProductStatus,
  ReturnPolicyType,
  SellerStatus,
  ShopStatus,
  UserStatus,
  WarrantyType,
} from '@prisma/client';
import { MAX_CART_ITEM_QUANTITY } from '@revendo/contracts';
import { OwnershipService } from '../authorization/ownership.service';
import type { AppEnv } from '../config/env';
import type { PrismaService } from '../database/prisma.service';
import {
  CartRepository,
  type CartItemWithOfferRecord,
  type CartWithItemsRecord,
} from './cart.repository';
import { CartValidationService } from './cart-validation.service';
import { CartService } from './cart.service';

const NOW = new Date('2026-12-29T12:00:00.000Z');
const FUTURE = new Date('2027-03-29T12:00:00.000Z');
const PAST = new Date('2026-12-01T12:00:00.000Z');

function makeCartRecord(overrides: Partial<CartWithItemsRecord> = {}): CartWithItemsRecord {
  return {
    id: 'cart_1',
    userId: 'user_1',
    user: { status: UserStatus.ACTIVE },
    currency: 'KES',
    status: CartStatus.ACTIVE,
    expiresAt: FUTURE,
    createdAt: NOW,
    updatedAt: NOW,
    items: [],
    ...overrides,
  };
}

function makeCartItemRecord(
  quantity = 2,
  stockQuantity = 5,
  offerStatus: ProductOfferStatus = ProductOfferStatus.ACTIVE,
  observedUnitPriceMinor: bigint | null = 12500000n,
): CartItemWithOfferRecord {
  return {
    id: 'item_1',
    cartId: 'cart_1',
    productOfferId: 'offer_1',
    quantity,
    observedUnitPriceMinor,
    priceObservedAt: NOW,
    priceAcknowledgedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    productOffer: {
      id: 'offer_1',
      priceMinor: 12500000n,
      currency: 'KES',
      stockQuantity,
      reservedQuantity: 0,
      condition: ProductOfferCondition.REFURBISHED,
      status: offerStatus,
      vendorSku: 'TP-X1-001',
      warrantyType: WarrantyType.SELLER,
      warrantyDurationMonths: 6,
      warrantyDescription: null,
      returnPolicyType: ReturnPolicyType.ACCEPTED,
      returnWindowDays: 7,
      returnPolicyDescription: null,
      shop: {
        id: 'shop_1',
        name: 'Nairobi Tech Hub',
        slug: 'nairobi-tech-hub',
        county: 'Nairobi',
        town: 'Westlands',
        status: ShopStatus.ACTIVE,
      },
      sellerProfile: {
        status: SellerStatus.APPROVED,
        user: { status: UserStatus.ACTIVE },
      },
      product: {
        id: 'prod_1',
        name: 'ThinkPad X1 Carbon',
        slug: 'thinkpad-x1-carbon',
        model: 'X1-G9',
        status: ProductStatus.ACTIVE,
        brand: {
          id: 'brand_1',
          name: 'Lenovo',
          slug: 'lenovo',
          status: BrandStatus.ACTIVE,
        },
        category: { status: CategoryStatus.ACTIVE },
        media: [],
      },
      media: [],
    },
  };
}

describe('CartService (unit)', () => {
  let service: CartService;
  let repo: jest.Mocked<CartRepository>;
  let txMock: {
    cart: { findFirst: jest.Mock; findUniqueOrThrow: jest.Mock };
    cartItem: { create: jest.Mock; update: jest.Mock; updateMany: jest.Mock; deleteMany: jest.Mock };
  };
  let prismaMock: { $transaction: jest.Mock };
  const env = { CART_TTL_DAYS: 90 } as AppEnv;

  beforeEach(() => {
    txMock = {
      cart: {
        findFirst: jest.fn(),
        findUniqueOrThrow: jest.fn(),
      },
      cartItem: {
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        deleteMany: jest.fn(),
      },
    };
    prismaMock = {
      $transaction: jest.fn(async (fn: (tx: typeof txMock) => Promise<unknown>) => fn(txMock)),
    };
    repo = {
      findActiveCartByUserId: jest.fn(),
      createActiveCart: jest.fn(),
      markCartExpired: jest.fn(),
      touchCartExpiry: jest.fn(),
      lockCartRow: jest.fn(),
      lockOfferForShare: jest.fn(),
      findEligibleOffer: jest.fn(),
      findCartItemInCart: jest.fn(),
      findOwnedCartItem: jest.fn(),
    } as unknown as jest.Mocked<CartRepository>;

    service = new CartService(
      prismaMock as unknown as PrismaService,
      repo,
      new OwnershipService(),
      env,
      undefined,
      new CartValidationService(),
    );
  });

  it('retrieves an existing active non-expired cart', async () => {
    const cart = makeCartRecord({ items: [makeCartItemRecord(2, 5)] });
    repo.findActiveCartByUserId.mockResolvedValue(cart);

    const res = await service.getOrCreateCart('user_1');
    expect(res.id).toBe('cart_1');
    expect(res.itemCount).toBe(1);
    expect(res.totalQuantity).toBe(2);
    expect(res.merchandiseSubtotalMinor).toBe('25000000');
    expect(repo.createActiveCart).not.toHaveBeenCalled();
  });

  it('creates a new cart when none exists and handles concurrent P2002 safely', async () => {
    const created = makeCartRecord();
    repo.findActiveCartByUserId
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(created);
    repo.createActiveCart.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique constraint', {
        code: 'P2002',
        clientVersion: '6.19.3',
      }),
    );

    const res = await service.getOrCreateCart('user_1');
    expect(res.id).toBe('cart_1');
    expect(res.items).toEqual([]);
  });

  it('rotates an expired active cart on getOrCreateCart', async () => {
    const expired = makeCartRecord({ id: 'cart_old', expiresAt: PAST });
    const fresh = makeCartRecord({ id: 'cart_new', expiresAt: FUTURE });
    repo.findActiveCartByUserId.mockResolvedValueOnce(expired);
    repo.createActiveCart.mockResolvedValueOnce(fresh);

    const res = await service.getOrCreateCart('user_1');
    expect(repo.markCartExpired).toHaveBeenCalledWith('cart_old', 'user_1', prismaMock);
    expect(res.id).toBe('cart_new');
  });

  it('adds an eligible offer and increments quantity on duplicate addition', async () => {
    const cart = makeCartRecord();
    repo.findActiveCartByUserId.mockResolvedValue(cart);
    txMock.cart.findFirst.mockResolvedValue({ id: 'cart_1', currency: 'KES', expiresAt: FUTURE });
    repo.findEligibleOffer.mockResolvedValue({
      id: 'offer_1',
      currency: 'KES',
      stockQuantity: 5,
      reservedQuantity: 0,
      priceMinor: 12500000n,
    });
    repo.findCartItemInCart.mockResolvedValueOnce({ id: 'item_1', quantity: 2 });
    txMock.cart.findUniqueOrThrow.mockResolvedValue(
      makeCartRecord({ items: [makeCartItemRecord(3, 5)] }),
    );

    const res = await service.addItem('user_1', { productOfferId: 'offer_1', quantity: 1 });
    expect(txMock.cartItem.update).toHaveBeenCalledWith({
      where: { id: 'item_1' },
      data: { quantity: 3 },
    });
    expect(res.totalQuantity).toBe(3);
  });

  it('rejects invalid quantities and over-limit quantities', async () => {
    await expect(
      service.addItem('user_1', { productOfferId: 'offer_1', quantity: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.addItem('user_1', {
        productOfferId: 'offer_1',
        quantity: MAX_CART_ITEM_QUANTITY + 1,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects adding an unavailable or out-of-stock offer', async () => {
    repo.findActiveCartByUserId.mockResolvedValue(makeCartRecord());
    txMock.cart.findFirst.mockResolvedValue({ id: 'cart_1', currency: 'KES', expiresAt: FUTURE });
    repo.findEligibleOffer.mockResolvedValue(null);

    await expect(
      service.addItem('user_1', { productOfferId: 'offer_suspended', quantity: 1 }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects adding quantity exceeding available stock', async () => {
    repo.findActiveCartByUserId.mockResolvedValue(makeCartRecord());
    txMock.cart.findFirst.mockResolvedValue({ id: 'cart_1', currency: 'KES', expiresAt: FUTURE });
    repo.findEligibleOffer.mockResolvedValue({
      id: 'offer_1',
      currency: 'KES',
      stockQuantity: 2,
      reservedQuantity: 0,
      priceMinor: 1000n,
    });
    repo.findCartItemInCart.mockResolvedValue(null);

    await expect(
      service.addItem('user_1', { productOfferId: 'offer_1', quantity: 3 }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('enforces ownership on updateItemQuantity and removeItem', async () => {
    repo.findOwnedCartItem.mockResolvedValue(null);

    await expect(
      service.updateItemQuantity('user_2', 'item_1', { quantity: 2 }),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(service.removeItem('user_2', 'item_1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects mutations on expired carts', async () => {
    repo.findOwnedCartItem.mockResolvedValue({
      id: 'item_1',
      cartId: 'cart_1',
      productOfferId: 'offer_1',
      quantity: 1,
      cart: { id: 'cart_1', expiresAt: PAST },
    });

    await expect(
      service.updateItemQuantity('user_1', 'item_1', { quantity: 2 }),
    ).rejects.toBeInstanceOf(ConflictException);

    await expect(service.removeItem('user_1', 'item_1')).rejects.toBeInstanceOf(ConflictException);
  });

  it('marks suspended or out-of-stock items as requiring attention in cart response', async () => {
    const cart = makeCartRecord({
      items: [makeCartItemRecord(2, 5, ProductOfferStatus.SUSPENDED)],
    });
    repo.findActiveCartByUserId.mockResolvedValue(cart);

    const res = await service.getOrCreateCart('user_1');
    expect(res.requiresAttention).toBe(true);
    expect(res.items[0].availabilityStatus).toBe('OFFER_UNAVAILABLE');
    expect(res.merchandiseSubtotalMinor).toBe('0');
  });

  it('clears all items in the authenticated buyer cart', async () => {
    repo.findActiveCartByUserId.mockResolvedValue(makeCartRecord());
    txMock.cart.findFirst.mockResolvedValue({ id: 'cart_1', expiresAt: FUTURE });
    txMock.cart.findUniqueOrThrow.mockResolvedValue(makeCartRecord({ items: [] }));

    const res = await service.clearCart('user_1');
    expect(txMock.cartItem.deleteMany).toHaveBeenCalledWith({ where: { cartId: 'cart_1' } });
    expect(res.itemCount).toBe(0);
  });

  describe('Phase 6.2 Cart Validation & Price Acknowledgement', () => {
    const validator = new CartValidationService();

    it('validates an empty cart as valid with zero subtotal', async () => {
      const empty = makeCartRecord({ items: [] });
      repo.findActiveCartByUserId.mockResolvedValue(empty);

      const res = await service.validateCart('user_1');
      expect(res.itemCount).toBe(0);
      expect(res.eligibleItemCount).toBe(0);
      expect(res.excludedItemCount).toBe(0);
      expect(res.eligibleMerchandiseSubtotalMinor).toBe('0');
      expect(res.isCartValid).toBe(true);
      expect(res.requiresBuyerAction).toBe(false);
    });

    it('detects price increase, excludes item from eligible subtotal, and requires acknowledgement', () => {
      const item = makeCartItemRecord(2, 5, ProductOfferStatus.ACTIVE, 10000000n);
      item.productOffer.priceMinor = 12500000n;
      const cart = makeCartRecord({ items: [item] });

      const res = validator.validateCartRecord(cart, NOW);
      expect(res.items[0].validationStatus).toBe('PRICE_CHANGED');
      expect(res.items[0].priceChanged).toBe(true);
      expect(res.items[0].priceChangeDirection).toBe('INCREASED');
      expect(res.items[0].previousUnitPriceMinor).toBe('10000000');
      expect(res.items[0].currentUnitPriceMinor).toBe('12500000');
      expect(res.items[0].requiresPriceAcknowledgement).toBe(true);
      expect(res.items[0].issueCodes).toEqual(['PRICE_INCREASED']);
      expect(res.items[0].isEligibleForCheckout).toBe(false);
      expect(res.eligibleItemCount).toBe(0);
      expect(res.excludedItemCount).toBe(1);
      expect(res.eligibleMerchandiseSubtotalMinor).toBe('0');
      expect(res.requiresBuyerAction).toBe(true);
    });

    it('detects price decrease and excludes item until acknowledged', () => {
      const item = makeCartItemRecord(2, 5, ProductOfferStatus.ACTIVE, 15000000n);
      item.productOffer.priceMinor = 12500000n;
      const cart = makeCartRecord({ items: [item] });

      const res = validator.validateCartRecord(cart, NOW);
      expect(res.items[0].validationStatus).toBe('PRICE_CHANGED');
      expect(res.items[0].priceChanged).toBe(true);
      expect(res.items[0].priceChangeDirection).toBe('DECREASED');
      expect(res.items[0].issueCodes).toEqual(['PRICE_DECREASED']);
      expect(res.items[0].requiresPriceAcknowledgement).toBe(true);
      expect(res.eligibleMerchandiseSubtotalMinor).toBe('0');
    });

    it('detects out-of-stock, insufficient stock, and all 7 eligibility chain failures without hiding secondary issues', () => {
      const suspendedVendorItem = makeCartItemRecord(3, 2, ProductOfferStatus.ACTIVE, 10000000n);
      suspendedVendorItem.id = 'item_vendor';
      suspendedVendorItem.productOffer.priceMinor = 12000000n;
      suspendedVendorItem.productOffer.sellerProfile.status = SellerStatus.SUSPENDED;

      const inactiveShopItem = makeCartItemRecord(1, 0, ProductOfferStatus.ACTIVE);
      inactiveShopItem.id = 'item_shop';
      inactiveShopItem.productOffer.shop.status = ShopStatus.SUSPENDED;

      const archivedProductItem = makeCartItemRecord(1, 5, ProductOfferStatus.ACTIVE);
      archivedProductItem.id = 'item_prod';
      archivedProductItem.productOffer.product.status = ProductStatus.ARCHIVED;

      const inactiveBrandItem = makeCartItemRecord(1, 5, ProductOfferStatus.ACTIVE);
      inactiveBrandItem.id = 'item_brand';
      inactiveBrandItem.productOffer.product.brand.status = BrandStatus.INACTIVE;

      const inactiveCatItem = makeCartItemRecord(1, 5, ProductOfferStatus.ACTIVE);
      inactiveCatItem.id = 'item_cat';
      inactiveCatItem.productOffer.product.category.status = CategoryStatus.ARCHIVED;

      const validItem = makeCartItemRecord(2, 5, ProductOfferStatus.ACTIVE, 12500000n);
      validItem.id = 'item_valid';

      const cart = makeCartRecord({
        items: [
          suspendedVendorItem,
          inactiveShopItem,
          archivedProductItem,
          inactiveBrandItem,
          inactiveCatItem,
          validItem,
        ],
      });

      const res = validator.validateCartRecord(cart, NOW);
      expect(res.items[0].validationStatus).toBe('VENDOR_UNAVAILABLE');
      expect(res.items[0].issueCodes).toEqual(
        expect.arrayContaining(['VENDOR_UNAVAILABLE', 'INSUFFICIENT_STOCK', 'PRICE_INCREASED']),
      );
      expect(res.items[1].validationStatus).toBe('SHOP_UNAVAILABLE');
      expect(res.items[1].issueCodes).toEqual(
        expect.arrayContaining(['SHOP_UNAVAILABLE', 'OUT_OF_STOCK']),
      );
      expect(res.items[2].validationStatus).toBe('PRODUCT_UNAVAILABLE');
      expect(res.items[3].validationStatus).toBe('PRODUCT_UNAVAILABLE');
      expect(res.items[4].validationStatus).toBe('PRODUCT_UNAVAILABLE');
      expect(res.items[5].validationStatus).toBe('VALID');
      expect(res.eligibleItemCount).toBe(1);
      expect(res.excludedItemCount).toBe(5);
      expect(res.eligibleMerchandiseSubtotalMinor).toBe('25000000');
    });

    it('detects expired cart and excludes all items from eligible subtotal', async () => {
      const expiredCart = makeCartRecord({
        expiresAt: PAST,
        items: [makeCartItemRecord(2, 5)],
      });
      repo.findActiveCartByUserId.mockResolvedValue(expiredCart);

      const res = await service.validateCart('user_1');
      expect(res.status).toBe(CartStatus.EXPIRED);
      expect(res.items[0].validationStatus).toBe('CART_EXPIRED');
      expect(res.eligibleMerchandiseSubtotalMinor).toBe('0');
      expect(res.requiresBuyerAction).toBe(true);
    });

    it('acknowledges current server-observed price and rejects stale expectedUnitPriceMinor or unavailable offers', async () => {
      repo.findOwnedCartItem.mockResolvedValue({
        id: 'item_1',
        cartId: 'cart_1',
        productOfferId: 'offer_1',
        quantity: 2,
        cart: { id: 'cart_1', expiresAt: FUTURE },
      });
      repo.findEligibleOffer.mockResolvedValue({
        id: 'offer_1',
        currency: 'KES',
        stockQuantity: 5,
        reservedQuantity: 0,
        priceMinor: 14000000n,
      });
      txMock.cartItem.updateMany.mockResolvedValue({ count: 1 });
      const updatedItem = makeCartItemRecord(2, 5, ProductOfferStatus.ACTIVE, 14000000n);
      updatedItem.productOffer.priceMinor = 14000000n;
      updatedItem.priceAcknowledgedAt = NOW;
      txMock.cart.findUniqueOrThrow.mockResolvedValue(makeCartRecord({ items: [updatedItem] }));

      const res = await service.acknowledgeItemPrice('user_1', 'item_1', {
        expectedUnitPriceMinor: '14000000',
      });
      expect(res.items[0].priceChanged).toBe(false);
      expect(res.items[0].validationStatus).toBe('VALID');
      expect(res.eligibleMerchandiseSubtotalMinor).toBe('28000000');

      await expect(
        service.acknowledgeItemPrice('user_1', 'item_1', { expectedUnitPriceMinor: '12500000' }),
      ).rejects.toBeInstanceOf(ConflictException);

      repo.findEligibleOffer.mockResolvedValue(null);
      await expect(service.acknowledgeItemPrice('user_1', 'item_1', {})).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });
});
