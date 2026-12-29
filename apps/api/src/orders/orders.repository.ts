import { Injectable } from '@nestjs/common';
import { CheckoutGroupStatus, Prisma, VendorOrderStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

type DbClient = PrismaService | Prisma.TransactionClient;

export const VENDOR_ORDER_FULL_INCLUDE = {
  items: {
    orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
    include: {
      commissionSnapshot: true,
      reservation: true,
    },
  },
  fulfillment: {
    select: {
      id: true,
      fulfillmentNumber: true,
      method: true,
      status: true,
      trackingReference: true,
      inventoryConsumedAt: true,
      updatedAt: true,
    },
  },
} satisfies Prisma.VendorOrderInclude;

export const CHECKOUT_GROUP_FULL_INCLUDE = {
  vendorOrders: {
    orderBy: [{ shopName: 'asc' as const }, { id: 'asc' as const }],
    include: VENDOR_ORDER_FULL_INCLUDE,
  },
} satisfies Prisma.CheckoutGroupInclude;

export type VendorOrderFullRecord = Prisma.VendorOrderGetPayload<{
  include: typeof VENDOR_ORDER_FULL_INCLUDE;
}>;

export type CheckoutGroupFullRecord = Prisma.CheckoutGroupGetPayload<{
  include: typeof CHECKOUT_GROUP_FULL_INCLUDE;
}>;

export type CheckoutGroupSummaryRecord = Prisma.CheckoutGroupGetPayload<{
  select: {
    id: true;
    orderNumber: true;
    sourceQuoteId: true;
    status: true;
    currency: true;
    itemCount: true;
    totalQuantity: true;
    vendorOrderCount: true;
    merchandiseSubtotalMinor: true;
    paymentStatus: true;
    reservationExpiresAt: true;
    createdAt: true;
  };
}>;

@Injectable()
export class OrdersRepository {
  constructor(private readonly prisma: PrismaService) {}

  findCheckoutGroupByIdForBuyer(
    checkoutGroupId: string,
    buyerUserId: string,
    db: DbClient = this.prisma,
  ) {
    return db.checkoutGroup.findFirst({
      where: { id: checkoutGroupId, buyerUserId },
      include: CHECKOUT_GROUP_FULL_INCLUDE,
    });
  }

  async lockCheckoutGroupForBuyer(
    checkoutGroupId: string,
    buyerUserId: string,
    tx: Prisma.TransactionClient,
  ) {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        status: CheckoutGroupStatus;
        paymentStatus: string;
        reservationExpiresAt: Date;
      }>
    >`
      SELECT "id", "status", "paymentStatus", "reservationExpiresAt"
      FROM "CheckoutGroup"
      WHERE "id" = ${checkoutGroupId} AND "buyerUserId" = ${buyerUserId}
      FOR UPDATE
    `;
    return rows[0] ?? null;
  }

  async lockVendorOrderForBuyer(
    orderId: string,
    buyerUserId: string,
    tx: Prisma.TransactionClient,
  ) {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        checkoutGroupId: string;
        status: VendorOrderStatus;
        reservationExpiresAt: Date;
      }>
    >`
      SELECT "id", "checkoutGroupId", "status", "reservationExpiresAt"
      FROM "VendorOrder"
      WHERE "id" = ${orderId} AND "buyerUserId" = ${buyerUserId}
      FOR UPDATE
    `;
    return rows[0] ?? null;
  }

  listCheckoutGroupsForBuyer(
    buyerUserId: string,
    options: { page: number; pageSize: number; status?: CheckoutGroupStatus },
    db: DbClient = this.prisma,
  ) {
    const where: Prisma.CheckoutGroupWhereInput = {
      buyerUserId,
      ...(options.status ? { status: options.status } : {}),
    };

    return Promise.all([
      db.checkoutGroup.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (options.page - 1) * options.pageSize,
        take: options.pageSize,
        select: {
          id: true,
          orderNumber: true,
          sourceQuoteId: true,
          status: true,
          currency: true,
          itemCount: true,
          totalQuantity: true,
          vendorOrderCount: true,
          merchandiseSubtotalMinor: true,
          paymentStatus: true,
          reservationExpiresAt: true,
          createdAt: true,
        },
      }),
      db.checkoutGroup.count({ where }),
    ]);
  }

  findVendorOrderByIdForBuyer(
    orderId: string,
    buyerUserId: string,
    db: DbClient = this.prisma,
  ) {
    return db.vendorOrder.findFirst({
      where: { id: orderId, buyerUserId },
      include: {
        ...VENDOR_ORDER_FULL_INCLUDE,
        checkoutGroup: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
          },
        },
      },
    });
  }

  listVendorOrdersForSeller(
    sellerProfileId: string,
    options: { page: number; pageSize: number; status?: VendorOrderStatus },
    db: DbClient = this.prisma,
  ) {
    const where: Prisma.VendorOrderWhereInput = {
      sellerProfileId,
      ...(options.status ? { status: options.status } : {}),
    };

    return Promise.all([
      db.vendorOrder.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (options.page - 1) * options.pageSize,
        take: options.pageSize,
        include: VENDOR_ORDER_FULL_INCLUDE,
      }),
      db.vendorOrder.count({ where }),
    ]);
  }
}
