import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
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
import { PrismaService } from '../database/prisma.service';
import { OffersService } from './offers.service';

function makeOfferRecord(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-12-28T10:00:00.000Z');
  return {
    id: 'offer_1',
    sellerProfileId: 'seller_1',
    shopId: 'shop_1',
    productId: 'prod_1',
    vendorSku: 'LEN-T14-001',
    priceMinor: 14500000n,
    currency: 'KES',
    stockQuantity: 5,
    reservedQuantity: 0,
    condition: ProductOfferCondition.NEW,
    status: ProductOfferStatus.DRAFT,
    offerTitle: 'Sealed Lenovo ThinkPad T14',
    offerDescription: 'Includes Kenyan 3-pin adapter and 12-month warranty.',
    warrantyType: WarrantyType.MANUFACTURER,
    warrantyDurationMonths: 12,
    warrantyDescription: 'Lenovo Kenya warranty',
    returnPolicyType: ReturnPolicyType.ACCEPTED,
    returnWindowDays: 14,
    returnPolicyDescription: '14-day return for unopened or defective units',
    submittedAt: null,
    reviewedAt: null,
    reviewedByUserId: null,
    rejectionReason: null,
    publishedAt: null,
    suspendedAt: null,
    suspendedByUserId: null,
    suspensionReason: null,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    product: {
      id: 'prod_1',
      name: 'Lenovo ThinkPad T14 Gen 5',
      slug: 'lenovo-thinkpad-t14-gen-5',
      model: 'ThinkPad T14 Gen 5',
      brand: { id: 'brand_1', name: 'Lenovo', slug: 'lenovo' },
      category: { id: 'cat_1', name: 'Laptops', slug: 'laptops' },
    },
    shop: {
      id: 'shop_1',
      name: 'Nairobi Tech Hub',
      slug: 'nairobi-tech-hub',
      county: 'Nairobi',
      town: 'Westlands',
    },
    sellerProfile: {
      id: 'seller_1',
      shopName: 'Nairobi Tech Hub',
      status: SellerStatus.APPROVED,
    },
    ...overrides,
  };
}

describe('OffersService (unit)', () => {
  const validPayload = {
    productId: 'prod_1',
    vendorSku: ' len-t14-001 ',
    priceMinor: '14500000',
    currency: 'KES' as const,
    stockQuantity: 5,
    condition: ProductOfferCondition.NEW,
    offerTitle: 'Sealed Lenovo ThinkPad T14',
    offerDescription: 'Includes Kenyan 3-pin adapter and 12-month warranty.',
    warrantyType: WarrantyType.MANUFACTURER,
    warrantyDurationMonths: 12,
    warrantyDescription: 'Lenovo Kenya warranty',
    returnPolicyType: ReturnPolicyType.ACCEPTED,
    returnWindowDays: 14,
    returnPolicyDescription: '14-day return for unopened or defective units',
  };

  it('creates a DRAFT offer with normalized SKU and BigInt minor units', async () => {
    const created = makeOfferRecord();
    const mockTx = {
      sellerProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'seller_1',
          status: SellerStatus.APPROVED,
          user: { status: UserStatus.ACTIVE },
          shop: { id: 'shop_1', status: ShopStatus.ACTIVE },
        }),
      },
      product: {
        findUnique: jest.fn().mockResolvedValue({ id: 'prod_1', status: ProductStatus.ACTIVE }),
      },
      productOffer: {
        create: jest.fn().mockResolvedValue(created),
      },
      auditLog: {
        create: jest.fn().mockResolvedValue({ id: 'audit_1' }),
      },
    };
    const mockPrisma = {
      $transaction: jest.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
    } as unknown as PrismaService;

    const service = new OffersService(mockPrisma);
    const result = await service.createOfferOwn('user_1', validPayload);

    expect(result.status).toBe(ProductOfferStatus.DRAFT);
    expect(result.vendorSku).toBe('LEN-T14-001');
    expect(result.priceMinor).toBe('14500000');
    expect(result.currency).toBe('KES');
    expect(result.inStock).toBe(true);
    expect(mockTx.productOffer.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          sellerProfileId: 'seller_1',
          shopId: 'shop_1',
          productId: 'prod_1',
          vendorSku: 'LEN-T14-001',
          priceMinor: 14500000n,
          status: ProductOfferStatus.DRAFT,
        }),
      }),
    );
    expect(mockTx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'OFFER_CREATED', entityType: 'ProductOffer' }),
      }),
    );
  });

  it('rejects offer creation for DRAFT or ARCHIVED canonical products', async () => {
    const mockTx = {
      sellerProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'seller_1',
          status: SellerStatus.APPROVED,
          user: { status: UserStatus.ACTIVE },
          shop: { id: 'shop_1', status: ShopStatus.ACTIVE },
        }),
      },
      product: {
        findUnique: jest.fn().mockResolvedValue({ id: 'prod_1', status: ProductStatus.ARCHIVED }),
      },
    };
    const mockPrisma = {
      $transaction: jest.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
    } as unknown as PrismaService;

    const service = new OffersService(mockPrisma);
    await expect(service.createOfferOwn('user_1', validPayload)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('maps P2002 SKU and duplicate offer violations to ConflictException', async () => {
    const p2002Sku = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: '6.16.0',
      meta: { target: ['sellerProfileId', 'vendorSku'] },
    });
    const p2002Duplicate = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: '6.16.0',
      meta: { target: 'ProductOffer_shopId_productId_condition_non_archived_key' },
    });

    const mockPrismaSku = {
      $transaction: jest.fn().mockRejectedValue(p2002Sku),
    } as unknown as PrismaService;
    const mockPrismaDup = {
      $transaction: jest.fn().mockRejectedValue(p2002Duplicate),
    } as unknown as PrismaService;

    await expect(new OffersService(mockPrismaSku).createOfferOwn('user_1', validPayload)).rejects.toThrow(
      'vendorSku already exists',
    );
    await expect(new OffersService(mockPrismaDup).createOfferOwn('user_1', validPayload)).rejects.toThrow(
      'active or in-progress offer already exists',
    );
  });

  it('keeps ACTIVE status on price-only update and logs OFFER_PRICE_UPDATED', async () => {
    const activeOffer = makeOfferRecord({ status: ProductOfferStatus.ACTIVE });
    const updatedOffer = makeOfferRecord({
      status: ProductOfferStatus.ACTIVE,
      priceMinor: 14900000n,
    });
    const mockTx = {
      sellerProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'seller_1',
          status: SellerStatus.APPROVED,
          user: { status: UserStatus.ACTIVE },
          shop: { id: 'shop_1', status: ShopStatus.ACTIVE },
        }),
      },
      productOffer: {
        findFirst: jest.fn().mockResolvedValue(activeOffer),
        update: jest.fn().mockResolvedValue(updatedOffer),
      },
      auditLog: {
        create: jest.fn().mockResolvedValue({ id: 'audit_2' }),
      },
    };
    const mockPrisma = {
      $transaction: jest.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
    } as unknown as PrismaService;

    const service = new OffersService(mockPrisma);
    const result = await service.updateOfferOwn('user_1', 'offer_1', { priceMinor: '14900000' });

    expect(result.status).toBe(ProductOfferStatus.ACTIVE);
    expect(result.priceMinor).toBe('14900000');
    expect(mockTx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'OFFER_PRICE_UPDATED' }),
      }),
    );
  });

  it('requires renewed review when material fields change on an ACTIVE offer', async () => {
    const activeOffer = makeOfferRecord({ status: ProductOfferStatus.ACTIVE });
    const pendingOffer = makeOfferRecord({
      status: ProductOfferStatus.PENDING_REVIEW,
      condition: ProductOfferCondition.REFURBISHED,
      publishedAt: null,
    });
    const mockTx = {
      sellerProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'seller_1',
          status: SellerStatus.APPROVED,
          user: { status: UserStatus.ACTIVE },
          shop: { id: 'shop_1', status: ShopStatus.ACTIVE },
        }),
      },
      productOffer: {
        findFirst: jest.fn().mockResolvedValue(activeOffer),
        update: jest.fn().mockResolvedValue(pendingOffer),
      },
      auditLog: {
        create: jest.fn().mockResolvedValue({ id: 'audit_3' }),
      },
    };
    const mockPrisma = {
      $transaction: jest.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
    } as unknown as PrismaService;

    const service = new OffersService(mockPrisma);
    const result = await service.updateOfferOwn('user_1', 'offer_1', {
      condition: ProductOfferCondition.REFURBISHED,
    });

    expect(result.status).toBe(ProductOfferStatus.PENDING_REVIEW);
    expect(mockTx.productOffer.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: ProductOfferStatus.PENDING_REVIEW,
          publishedAt: null,
        }),
      }),
    );
  });

  it('rejects invalid merged warranty combinations on partial update', async () => {
    const draftOffer = makeOfferRecord({
      status: ProductOfferStatus.DRAFT,
      warrantyType: WarrantyType.NONE,
      warrantyDurationMonths: null,
    });
    const mockTx = {
      sellerProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'seller_1',
          status: SellerStatus.APPROVED,
          user: { status: UserStatus.ACTIVE },
          shop: { id: 'shop_1', status: ShopStatus.ACTIVE },
        }),
      },
      productOffer: {
        findFirst: jest.fn().mockResolvedValue(draftOffer),
      },
    };
    const mockPrisma = {
      $transaction: jest.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
    } as unknown as PrismaService;

    const service = new OffersService(mockPrisma);
    await expect(
      service.updateOfferOwn('user_1', 'offer_1', { warrantyType: WarrantyType.MANUFACTURER }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks self-moderation and invalid lifecycle transitions for admins', async () => {
    const mockTxSelf = {
      productOffer: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'offer_1',
          status: ProductOfferStatus.PENDING_REVIEW,
          publishedAt: null,
          product: { status: ProductStatus.ACTIVE },
          shop: { status: ShopStatus.ACTIVE },
          sellerProfile: {
            userId: 'admin_1',
            status: SellerStatus.APPROVED,
            user: { status: UserStatus.ACTIVE },
          },
        }),
      },
    };
    const mockPrismaSelf = {
      $transaction: jest.fn(async (cb: (tx: typeof mockTxSelf) => Promise<unknown>) => cb(mockTxSelf)),
    } as unknown as PrismaService;

    await expect(
      new OffersService(mockPrismaSelf).approveOfferAdmin('admin_1', 'offer_1', {}),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const mockTxWrongState = {
      productOffer: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'offer_1',
          status: ProductOfferStatus.DRAFT,
          publishedAt: null,
          product: { status: ProductStatus.ACTIVE },
          shop: { status: ShopStatus.ACTIVE },
          sellerProfile: {
            userId: 'vendor_1',
            status: SellerStatus.APPROVED,
            user: { status: UserStatus.ACTIVE },
          },
        }),
      },
    };
    const mockPrismaWrongState = {
      $transaction: jest.fn(async (cb: (tx: typeof mockTxWrongState) => Promise<unknown>) =>
        cb(mockTxWrongState),
      ),
    } as unknown as PrismaService;

    await expect(
      new OffersService(mockPrismaWrongState).reactivateOfferAdmin('admin_1', 'offer_1', {}),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('returns 404 for public offers on non-active or missing products', async () => {
    const mockPrisma = {
      product: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;

    const service = new OffersService(mockPrisma);
    await expect(service.listPublicProductOffers('archived-product', {})).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
