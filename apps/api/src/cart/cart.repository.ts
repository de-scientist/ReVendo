import { Injectable } from '@nestjs/common';
import {
  CartStatus,
  MediaLifecycleStatus,
  MediaModerationStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { ENTITY_MEDIA_ASSET_SELECT } from '../media/entity-media.service';
import { ACTIVE_PUBLIC_OFFER_WHERE } from '../offers/offers.visibility';

export const CART_ITEM_WITH_OFFER_INCLUDE = {
  productOffer: {
    select: {
      id: true,
      priceMinor: true,
      currency: true,
      stockQuantity: true,
      reservedQuantity: true,
      condition: true,
      status: true,
      vendorSku: true,
      warrantyType: true,
      warrantyDurationMonths: true,
      warrantyDescription: true,
      returnPolicyType: true,
      returnWindowDays: true,
      returnPolicyDescription: true,
      shop: {
        select: {
          id: true,
          name: true,
          slug: true,
          county: true,
          town: true,
          status: true,
        },
      },
      sellerProfile: {
        select: {
          status: true,
          user: {
            select: {
              status: true,
            },
          },
        },
      },
      product: {
        select: {
          id: true,
          name: true,
          slug: true,
          model: true,
          status: true,
          brand: {
            select: {
              id: true,
              name: true,
              slug: true,
              status: true,
            },
          },
          category: {
            select: {
              status: true,
            },
          },
          media: {
            where: {
              mediaAsset: {
                lifecycleStatus: MediaLifecycleStatus.READY,
                moderationStatus: MediaModerationStatus.APPROVED,
              },
            },
            orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
            take: 1,
            select: {
              id: true,
              sortOrder: true,
              isPrimary: true,
              altText: true,
              mediaAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
            },
          },
        },
      },
      media: {
        where: {
          mediaAsset: {
            lifecycleStatus: MediaLifecycleStatus.READY,
            moderationStatus: MediaModerationStatus.APPROVED,
          },
        },
        orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
        take: 1,
        select: {
          id: true,
          sortOrder: true,
          isPrimary: true,
          altText: true,
          mediaAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
        },
      },
    },
  },
} satisfies Prisma.CartItemInclude;

export type CartItemWithOfferRecord = Prisma.CartItemGetPayload<{
  include: typeof CART_ITEM_WITH_OFFER_INCLUDE;
}>;

export const CART_WITH_ITEMS_INCLUDE = {
  user: {
    select: {
      status: true,
    },
  },
  items: {
    orderBy: { createdAt: 'asc' as const },
    include: CART_ITEM_WITH_OFFER_INCLUDE,
  },
} satisfies Prisma.CartInclude;

export type CartWithItemsRecord = Prisma.CartGetPayload<{
  include: typeof CART_WITH_ITEMS_INCLUDE;
}>;

export type DbClient = Prisma.TransactionClient | PrismaService;

@Injectable()
export class CartRepository {
  constructor(private readonly prisma: PrismaService) {}

  findActiveCartByUserId(userId: string, db: DbClient = this.prisma): Promise<CartWithItemsRecord | null> {
    return db.cart.findFirst({
      where: {
        userId,
        status: CartStatus.ACTIVE,
      },
      include: CART_WITH_ITEMS_INCLUDE,
    });
  }

  createActiveCart(
    userId: string,
    expiresAt: Date,
    db: DbClient = this.prisma,
  ): Promise<CartWithItemsRecord> {
    return db.cart.create({
      data: {
        userId,
        currency: 'KES',
        status: CartStatus.ACTIVE,
        expiresAt,
      },
      include: CART_WITH_ITEMS_INCLUDE,
    });
  }

  markCartExpired(cartId: string, userId: string, db: DbClient = this.prisma): Promise<{ count: number }> {
    return db.cart.updateMany({
      where: {
        id: cartId,
        userId,
        status: CartStatus.ACTIVE,
      },
      data: {
        status: CartStatus.EXPIRED,
      },
    });
  }

  touchCartExpiry(
    cartId: string,
    userId: string,
    expiresAt: Date,
    db: DbClient = this.prisma,
  ): Promise<{ count: number }> {
    return db.cart.updateMany({
      where: {
        id: cartId,
        userId,
        status: CartStatus.ACTIVE,
      },
      data: {
        expiresAt,
      },
    });
  }

  async lockCartRow(cartId: string, tx: Prisma.TransactionClient): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "Cart" WHERE id = ${cartId} FOR UPDATE`;
  }

  async lockOfferForShare(productOfferId: string, tx: Prisma.TransactionClient): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "ProductOffer" WHERE id = ${productOfferId} FOR SHARE`;
  }

  findEligibleOffer(productOfferId: string, db: DbClient = this.prisma) {
    return db.productOffer.findFirst({
      where: {
        id: productOfferId,
        ...ACTIVE_PUBLIC_OFFER_WHERE,
      },
      select: {
        id: true,
        currency: true,
        stockQuantity: true,
        reservedQuantity: true,
        priceMinor: true,
      },
    });
  }

  findCartItemInCart(
    cartId: string,
    productOfferId: string,
    db: DbClient = this.prisma,
  ) {
    return db.cartItem.findUnique({
      where: {
        cartId_productOfferId: {
          cartId,
          productOfferId,
        },
      },
      select: {
        id: true,
        quantity: true,
      },
    });
  }

  findOwnedCartItem(
    itemId: string,
    userId: string,
    db: DbClient = this.prisma,
  ) {
    return db.cartItem.findFirst({
      where: {
        id: itemId,
        cart: {
          userId,
          status: CartStatus.ACTIVE,
        },
      },
      select: {
        id: true,
        cartId: true,
        productOfferId: true,
        quantity: true,
        cart: {
          select: {
            id: true,
            expiresAt: true,
          },
        },
      },
    });
  }
}
