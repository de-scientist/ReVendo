import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CheckoutGroupStatus, FulfillmentExceptionStatus, Prisma } from '@prisma/client';
import {
  AdminCheckoutGroupDetail,
  AdminCheckoutGroupListResponse,
  AdminCheckoutGroupSummary,
  AdminOrderListQuerySchema,
} from '@revendo/contracts';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class AdminOrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async listCheckoutGroups(queryInput: unknown): Promise<AdminCheckoutGroupListResponse> {
    const parsed = AdminOrderListQuerySchema.safeParse(queryInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid order query parameters',
      );
    }

    const { page, pageSize, status, q } = parsed.data;
    const validStatuses = new Set<string>(Object.values(CheckoutGroupStatus));
    if (status && !validStatuses.has(status)) {
      throw new BadRequestException(`Unsupported checkout group status filter: ${status}`);
    }

    const where: Prisma.CheckoutGroupWhereInput = {
      ...(status ? { status: status as CheckoutGroupStatus } : {}),
      ...(q
        ? {
            OR: [
              { orderNumber: { contains: q, mode: 'insensitive' } },
              { buyerUser: { email: { contains: q, mode: 'insensitive' } } },
              {
                vendorOrders: {
                  some: {
                    OR: [
                      { vendorOrderNumber: { contains: q, mode: 'insensitive' } },
                      { shopName: { contains: q, mode: 'insensitive' } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [total, groups] = await this.prisma.$transaction([
      this.prisma.checkoutGroup.count({ where }),
      this.prisma.checkoutGroup.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          buyerUser: { select: { id: true, email: true, displayName: true } },
          paymentIntent: { select: { status: true } },
          vendorOrders: {
            orderBy: { createdAt: 'asc' },
            include: {
              fulfillment: {
                select: {
                  id: true,
                  status: true,
                  exceptions: {
                    where: {
                      status: {
                        in: [
                          FulfillmentExceptionStatus.OPEN,
                          FulfillmentExceptionStatus.IN_REVIEW,
                        ],
                      },
                    },
                    select: { id: true },
                  },
                },
              },
              _count: {
                select: {
                  returnRequests: true,
                  disputes: true,
                },
              },
            },
          },
        },
      }),
    ]);

    const data: AdminCheckoutGroupSummary[] = groups.map((g) => ({
      id: g.id,
      groupNumber: g.orderNumber,
      status: g.status,
      buyerId: g.buyerUser.id,
      buyerEmail: g.buyerUser.email,
      buyerName: g.buyerUser.displayName,
      currency: 'KES',
      grandTotalMinor: (g.grandTotalMinor ?? g.merchandiseSubtotalMinor).toString(),
      paymentIntentStatus: g.paymentIntent?.status ?? g.paymentStatus,
      vendorOrderCount: g.vendorOrderCount,
      vendorOrders: g.vendorOrders.map((vo) => ({
        id: vo.id,
        orderNumber: vo.vendorOrderNumber,
        status: vo.status,
        sellerProfileId: vo.sellerProfileId,
        shopName: vo.shopName,
        currency: 'KES',
        subtotalMinor: vo.merchandiseSubtotalMinor.toString(),
        commissionMinor: vo.commissionTotalMinor.toString(),
        netVendorPayableMinor: vo.vendorProceedsTotalMinor.toString(),
        totalMinor: (vo.merchandiseSubtotalMinor + (vo.deliveryFeeMinor ?? 0n)).toString(),
        itemCount: vo.itemCount,
        fulfillmentStatus: vo.fulfillment?.status ?? null,
        fulfillmentId: vo.fulfillment?.id ?? null,
        openExceptionCount: vo.fulfillment?.exceptions.length ?? 0,
        returnCount: vo._count.returnRequests,
        disputeCount: vo._count.disputes,
        createdAt: vo.createdAt.toISOString(),
      })),
      createdAt: g.createdAt.toISOString(),
    }));

    return { data, page, pageSize, total };
  }

  async getCheckoutGroupDetail(checkoutGroupId: string): Promise<AdminCheckoutGroupDetail> {
    const g = await this.prisma.checkoutGroup.findUnique({
      where: { id: checkoutGroupId },
      include: {
        buyerUser: { select: { id: true, email: true, displayName: true } },
        paymentIntent: { select: { status: true } },
        vendorOrders: {
          orderBy: { createdAt: 'asc' },
          include: {
            items: {
              include: {
                commissionSnapshot: {
                  select: { rateBps: true, commissionMinor: true },
                },
              },
            },
            fulfillment: {
              select: {
                id: true,
                status: true,
                exceptions: {
                  where: {
                    status: {
                      in: [
                        FulfillmentExceptionStatus.OPEN,
                        FulfillmentExceptionStatus.IN_REVIEW,
                      ],
                    },
                  },
                  select: { id: true },
                },
              },
            },
            _count: {
              select: { returnRequests: true, disputes: true },
            },
          },
        },
        reservations: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            productOfferId: true,
            quantity: true,
            status: true,
            expiresAt: true,
          },
        },
        statusHistory: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            previousStatus: true,
            newStatus: true,
            reason: true,
            createdAt: true,
          },
        },
      },
    });

    if (!g) {
      throw new NotFoundException('Checkout group not found');
    }

    return {
      id: g.id,
      groupNumber: g.orderNumber,
      status: g.status,
      buyerId: g.buyerUser.id,
      buyerEmail: g.buyerUser.email,
      buyerName: g.buyerUser.displayName,
      currency: 'KES',
      grandTotalMinor: (g.grandTotalMinor ?? g.merchandiseSubtotalMinor).toString(),
      paymentIntentStatus: g.paymentIntent?.status ?? g.paymentStatus,
      vendorOrderCount: g.vendorOrderCount,
      vendorOrders: g.vendorOrders.map((vo) => ({
        id: vo.id,
        orderNumber: vo.vendorOrderNumber,
        status: vo.status,
        sellerProfileId: vo.sellerProfileId,
        shopName: vo.shopName,
        currency: 'KES',
        subtotalMinor: vo.merchandiseSubtotalMinor.toString(),
        commissionMinor: vo.commissionTotalMinor.toString(),
        netVendorPayableMinor: vo.vendorProceedsTotalMinor.toString(),
        totalMinor: (vo.merchandiseSubtotalMinor + (vo.deliveryFeeMinor ?? 0n)).toString(),
        itemCount: vo.itemCount,
        fulfillmentStatus: vo.fulfillment?.status ?? null,
        fulfillmentId: vo.fulfillment?.id ?? null,
        openExceptionCount: vo.fulfillment?.exceptions.length ?? 0,
        returnCount: vo._count.returnRequests,
        disputeCount: vo._count.disputes,
        createdAt: vo.createdAt.toISOString(),
      })),
      createdAt: g.createdAt.toISOString(),
      items: g.vendorOrders.flatMap((vo) =>
        vo.items.map((item) => ({
          id: item.id,
          vendorOrderId: item.vendorOrderId,
          productTitle: item.productName,
          quantity: item.quantity,
          unitPriceMinor: item.unitPriceMinor.toString(),
          lineTotalMinor: item.lineSubtotalMinor.toString(),
          commissionRateBps: item.commissionSnapshot?.rateBps ?? null,
          commissionAmountMinor: item.commissionSnapshot?.commissionMinor.toString() ?? null,
        })),
      ),
      reservations: g.reservations.map((r) => ({
        id: r.id,
        productOfferId: r.productOfferId,
        quantity: r.quantity,
        status: r.status,
        expiresAt: r.expiresAt.toISOString(),
      })),
      statusHistory: g.statusHistory.map((h) => ({
        id: h.id,
        fromStatus: h.previousStatus,
        toStatus: h.newStatus,
        reason: h.reason,
        createdAt: h.createdAt.toISOString(),
      })),
    };
  }
}
