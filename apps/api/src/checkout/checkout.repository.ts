import { Injectable } from '@nestjs/common';
import { CheckoutQuoteStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

export type DbClient = Prisma.TransactionClient | PrismaService;

export const CHECKOUT_QUOTE_FULL_INCLUDE = {
  supersededByQuote: {
    select: {
      id: true,
    },
  },
  vendorGroups: {
    orderBy: [{ shopId: 'asc' }],
    include: {
      items: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: {
          commissionSnapshot: true,
        },
      },
    },
  },
} satisfies Prisma.CheckoutQuoteInclude;

export type CheckoutQuoteFullRecord = Prisma.CheckoutQuoteGetPayload<{
  include: typeof CHECKOUT_QUOTE_FULL_INCLUDE;
}>;

export const CHECKOUT_CART_INCLUDE = {
  user: {
    select: {
      id: true,
      status: true,
    },
  },
  items: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: {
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
          returnPolicyType: true,
          returnWindowDays: true,
          shopId: true,
          sellerProfileId: true,
          productId: true,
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
              id: true,
              userId: true,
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
              categoryId: true,
              brand: {
                select: {
                  id: true,
                  name: true,
                  status: true,
                },
              },
              category: {
                select: {
                  id: true,
                  status: true,
                },
              },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.CartInclude;

export type CheckoutCartRecord = Prisma.CartGetPayload<{
  include: typeof CHECKOUT_CART_INCLUDE;
}>;

@Injectable()
export class CheckoutRepository {
  constructor(private readonly prisma: PrismaService) {}

  findQuoteByIdForBuyer(
    quoteId: string,
    buyerUserId: string,
    db: DbClient = this.prisma,
  ): Promise<CheckoutQuoteFullRecord | null> {
    return db.checkoutQuote.findFirst({
      where: {
        id: quoteId,
        buyerUserId,
      },
      include: CHECKOUT_QUOTE_FULL_INCLUDE,
    });
  }

  async lockQuoteForBuyer(
    quoteId: string,
    buyerUserId: string,
    tx: Prisma.TransactionClient,
  ): Promise<{ id: string; status: CheckoutQuoteStatus; expiresAt: Date; cartId: string } | null> {
    const rows = await tx.$queryRaw<
      Array<{ id: string; status: CheckoutQuoteStatus; expiresAt: Date; cartId: string }>
    >`
      SELECT "id", "status", "expiresAt", "cartId"
      FROM "CheckoutQuote"
      WHERE "id" = ${quoteId} AND "buyerUserId" = ${buyerUserId}
      FOR UPDATE
    `;
    return rows[0] ?? null;
  }

  async lockActiveCartForBuyer(
    buyerUserId: string,
    tx: Prisma.TransactionClient,
  ): Promise<CheckoutCartRecord | null> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "Cart"
      WHERE "userId" = ${buyerUserId} AND "status" = 'ACTIVE'
      ORDER BY "createdAt" DESC
      LIMIT 1
      FOR UPDATE
    `;
    const cartId = rows[0]?.id;
    if (!cartId) return null;

    return tx.cart.findUnique({
      where: { id: cartId },
      include: CHECKOUT_CART_INCLUDE,
    });
  }

  async lockOffersInOrder(
    offerIds: string[],
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (offerIds.length === 0) return;
    const sorted = [...new Set(offerIds)].sort((a, b) => a.localeCompare(b));
    await tx.$queryRaw`
      SELECT "id"
      FROM "ProductOffer"
      WHERE "id" = ANY(${sorted}::varchar[])
      ORDER BY "id" ASC
      FOR SHARE
    `;
  }

  markQuoteExpired(
    quoteId: string,
    db: DbClient = this.prisma,
  ): Promise<CheckoutQuoteFullRecord> {
    return db.checkoutQuote.update({
      where: { id: quoteId },
      data: {
        status: CheckoutQuoteStatus.EXPIRED,
        invalidatedAt: new Date(),
        invalidationReason: 'Quote validity window elapsed.',
      },
      include: CHECKOUT_QUOTE_FULL_INCLUDE,
    });
  }

  listQuotesForBuyer(
    buyerUserId: string,
    options: { page: number; pageSize: number; status?: CheckoutQuoteStatus },
    db: DbClient = this.prisma,
  ) {
    const where: Prisma.CheckoutQuoteWhereInput = {
      buyerUserId,
      ...(options.status ? { status: options.status } : {}),
    };
    return Promise.all([
      db.checkoutQuote.count({ where }),
      db.checkoutQuote.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (options.page - 1) * options.pageSize,
        take: options.pageSize,
        select: {
          id: true,
          quoteNumber: true,
          cartId: true,
          status: true,
          currency: true,
          itemCount: true,
          totalQuantity: true,
          vendorGroupCount: true,
          merchandiseSubtotalMinor: true,
          readyForOrderCreation: true,
          createdAt: true,
          expiresAt: true,
        },
      }),
    ]);
  }
}
