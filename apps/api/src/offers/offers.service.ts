import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  BrandStatus,
  CategoryStatus,
  Prisma,
  ProductOfferStatus,
  ProductStatus,
  SellerStatus,
  ShopStatus,
  UserStatus,
} from '@prisma/client';
import {
  AdminListOffersQuerySchema,
  AdminOfferListResponse,
  AdminOfferModerationReasonSchema,
  AdminOfferOptionalReasonSchema,
  AdminOfferResponse,
  ArchiveOfferRequestSchema,
  CreateOfferRequestSchema,
  PublicListProductOffersQuerySchema,
  PublicProductOffersResponse,
  UpdateOfferRequestSchema,
  VendorListOffersQuerySchema,
  VendorOfferListResponse,
  VendorOfferResponse,
  validateReturnPolicyCombination,
  validateWarrantyCombination,
} from '@revendo/contracts';
import { z } from 'zod';
import type { RequestMetadata } from '../auth/auth.service';
import { PrismaService } from '../database/prisma.service';
import { ENTITY_MEDIA_ASSET_SELECT, EntityMediaService } from '../media/entity-media.service';
import {
  ACTIVE_PUBLIC_OFFER_WHERE,
  PUBLIC_OFFER_FOR_PRODUCT_SELECT,
  toPublicOfferItem,
} from './offers.visibility';

const OFFER_DETAIL_SELECT = {
  id: true,
  sellerProfileId: true,
  shopId: true,
  productId: true,
  vendorSku: true,
  priceMinor: true,
  currency: true,
  stockQuantity: true,
  reservedQuantity: true,
  condition: true,
  status: true,
  offerTitle: true,
  offerDescription: true,
  warrantyType: true,
  warrantyDurationMonths: true,
  warrantyDescription: true,
  returnPolicyType: true,
  returnWindowDays: true,
  returnPolicyDescription: true,
  submittedAt: true,
  reviewedAt: true,
  reviewedByUserId: true,
  rejectionReason: true,
  publishedAt: true,
  suspendedAt: true,
  suspendedByUserId: true,
  suspensionReason: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  product: {
    select: {
      id: true,
      name: true,
      slug: true,
      model: true,
      brand: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
      category: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
    },
  },
  shop: {
    select: {
      id: true,
      name: true,
      slug: true,
      county: true,
      town: true,
    },
  },
  sellerProfile: {
    select: {
      id: true,
      shopName: true,
      status: true,
    },
  },
  media: {
    orderBy: { sortOrder: 'asc' },
    select: {
      id: true,
      sortOrder: true,
      isPrimary: true,
      altText: true,
      mediaAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
    },
  },
} satisfies Prisma.ProductOfferSelect;

type OfferDetailRecord = Prisma.ProductOfferGetPayload<{ select: typeof OFFER_DETAIL_SELECT }>;

@Injectable()
export class OffersService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly entityMediaService?: EntityMediaService,
  ) {}

  async createOfferOwn(
    userId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<VendorOfferResponse> {
    const parsed = CreateOfferRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid offer payload');
    }

    const data = parsed.data;
    const productId = this.validateId(data.productId, 'Product');

    try {
      return await this.prisma.$transaction(async (tx) => {
        const vendor = await this.resolveEligibleVendorShop(tx, userId, true);

        const product = await tx.product.findUnique({
          where: { id: productId },
          select: { id: true, status: true },
        });
        if (!product) {
          throw new NotFoundException('Canonical product not found');
        }
        if (product.status !== ProductStatus.ACTIVE) {
          throw new ConflictException(
            'Offers can only be created for ACTIVE canonical products',
          );
        }

        const created = await tx.productOffer.create({
          data: {
            sellerProfileId: vendor.sellerProfileId,
            shopId: vendor.shopId,
            productId,
            vendorSku: data.vendorSku,
            priceMinor: BigInt(data.priceMinor),
            currency: data.currency,
            stockQuantity: data.stockQuantity,
            condition: data.condition,
            status: ProductOfferStatus.DRAFT,
            offerTitle: data.offerTitle ?? null,
            offerDescription: data.offerDescription ?? null,
            warrantyType: data.warrantyType,
            warrantyDurationMonths:
              data.warrantyType === 'NONE' ? null : (data.warrantyDurationMonths ?? null),
            warrantyDescription: data.warrantyDescription ?? null,
            returnPolicyType: data.returnPolicyType,
            returnWindowDays:
              data.returnPolicyType === 'NOT_ACCEPTED' ? null : (data.returnWindowDays ?? null),
            returnPolicyDescription: data.returnPolicyDescription ?? null,
          },
          select: OFFER_DETAIL_SELECT,
        });

        await tx.auditLog.create({
          data: {
            actorId: userId,
            action: 'OFFER_CREATED',
            entityType: 'ProductOffer',
            entityId: created.id,
            after: {
              sellerProfileId: created.sellerProfileId,
              shopId: created.shopId,
              productId: created.productId,
              vendorSku: created.vendorSku,
              priceMinor: created.priceMinor.toString(),
              currency: created.currency,
              stockQuantity: created.stockQuantity,
              condition: created.condition,
              status: created.status,
            },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });

        return this.toVendorResponse(created);
      });
    } catch (error) {
      this.handleUniqueViolation(error);
      throw error;
    }
  }

  async listOffersOwn(
    userId: string,
    query: unknown,
  ): Promise<VendorOfferListResponse> {
    const parsed = VendorListOffersQuerySchema.safeParse(query ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid query parameters');
    }

    const vendor = await this.resolveEligibleVendorShop(this.prisma, userId, false);
    const { page, pageSize, status, productId, condition, sort } = parsed.data;

    const where: Prisma.ProductOfferWhereInput = {
      sellerProfileId: vendor.sellerProfileId,
      ...(status ? { status } : {}),
      ...(productId ? { productId: this.validateId(productId, 'Product') } : {}),
      ...(condition ? { condition } : {}),
    };

    const orderBy = this.buildVendorOrderBy(sort);
    const skip = (page - 1) * pageSize;

    const [total, items] = await this.prisma.$transaction([
      this.prisma.productOffer.count({ where }),
      this.prisma.productOffer.findMany({
        where,
        orderBy,
        skip,
        take: pageSize,
        select: OFFER_DETAIL_SELECT,
      }),
    ]);

    return {
      data: items.map((item) => this.toVendorResponse(item)),
      page,
      pageSize,
      total,
    };
  }

  async getOfferOwn(userId: string, offerId: string): Promise<VendorOfferResponse> {
    const id = this.validateId(offerId, 'Offer');
    const vendor = await this.resolveEligibleVendorShop(this.prisma, userId, false);

    const offer = await this.prisma.productOffer.findFirst({
      where: {
        id,
        sellerProfileId: vendor.sellerProfileId,
      },
      select: OFFER_DETAIL_SELECT,
    });
    if (!offer) {
      throw new NotFoundException('Offer not found');
    }

    return this.toVendorResponse(offer);
  }

  async updateOfferOwn(
    userId: string,
    offerId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<VendorOfferResponse> {
    const id = this.validateId(offerId, 'Offer');
    const parsed = UpdateOfferRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid offer update');
    }

    const patch = parsed.data;

    try {
      return await this.prisma.$transaction(async (tx) => {
        const vendor = await this.resolveEligibleVendorShop(tx, userId, false);

        const existing = await tx.productOffer.findFirst({
          where: { id, sellerProfileId: vendor.sellerProfileId },
          select: OFFER_DETAIL_SELECT,
        });
        if (!existing) {
          throw new NotFoundException('Offer not found');
        }

        if (
          existing.status !== ProductOfferStatus.DRAFT &&
          existing.status !== ProductOfferStatus.REJECTED &&
          existing.status !== ProductOfferStatus.ACTIVE
        ) {
          throw new ConflictException(
            `Offer cannot be edited in ${existing.status} state`,
          );
        }

        const mergedWarrantyType = patch.warrantyType ?? existing.warrantyType;
        const mergedWarrantyDuration =
          patch.warrantyDurationMonths !== undefined
            ? patch.warrantyDurationMonths
            : mergedWarrantyType === 'NONE'
              ? null
              : existing.warrantyDurationMonths;
        const mergedWarrantyDesc =
          patch.warrantyDescription !== undefined
            ? patch.warrantyDescription
            : existing.warrantyDescription;

        const mergedReturnType = patch.returnPolicyType ?? existing.returnPolicyType;
        const mergedReturnWindow =
          patch.returnWindowDays !== undefined
            ? patch.returnWindowDays
            : mergedReturnType === 'NOT_ACCEPTED'
              ? null
              : existing.returnWindowDays;
        const mergedReturnDesc =
          patch.returnPolicyDescription !== undefined
            ? patch.returnPolicyDescription
            : existing.returnPolicyDescription;

        this.assertMergedPoliciesValid({
          warrantyType: mergedWarrantyType,
          warrantyDurationMonths: mergedWarrantyDuration,
          warrantyDescription: mergedWarrantyDesc,
          returnPolicyType: mergedReturnType,
          returnWindowDays: mergedReturnWindow,
          returnPolicyDescription: mergedReturnDesc,
        });

        if (
          patch.stockQuantity !== undefined &&
          patch.stockQuantity < (existing.reservedQuantity ?? 0)
        ) {
          throw new ConflictException(
            `Cannot reduce stockQuantity below active reservedQuantity (${existing.reservedQuantity ?? 0})`,
          );
        }

        const materialChangeOnActive =
          existing.status === ProductOfferStatus.ACTIVE &&
          ((patch.vendorSku !== undefined && patch.vendorSku !== existing.vendorSku) ||
            (patch.condition !== undefined && patch.condition !== existing.condition) ||
            (patch.offerTitle !== undefined && patch.offerTitle !== existing.offerTitle) ||
            (patch.offerDescription !== undefined &&
              patch.offerDescription !== existing.offerDescription) ||
            (patch.warrantyType !== undefined && patch.warrantyType !== existing.warrantyType) ||
            (patch.warrantyDurationMonths !== undefined &&
              patch.warrantyDurationMonths !== existing.warrantyDurationMonths) ||
            (patch.warrantyDescription !== undefined &&
              patch.warrantyDescription !== existing.warrantyDescription) ||
            (patch.returnPolicyType !== undefined &&
              patch.returnPolicyType !== existing.returnPolicyType) ||
            (patch.returnWindowDays !== undefined &&
              patch.returnWindowDays !== existing.returnWindowDays) ||
            (patch.returnPolicyDescription !== undefined &&
              patch.returnPolicyDescription !== existing.returnPolicyDescription));

        const now = new Date();
        const nextStatus = materialChangeOnActive
          ? ProductOfferStatus.PENDING_REVIEW
          : existing.status;

        const updated = await tx.productOffer.update({
          where: { id },
          data: {
            ...(patch.vendorSku !== undefined ? { vendorSku: patch.vendorSku } : {}),
            ...(patch.priceMinor !== undefined ? { priceMinor: BigInt(patch.priceMinor) } : {}),
            ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
            ...(patch.stockQuantity !== undefined ? { stockQuantity: patch.stockQuantity } : {}),
            ...(patch.condition !== undefined ? { condition: patch.condition } : {}),
            ...(patch.offerTitle !== undefined ? { offerTitle: patch.offerTitle } : {}),
            ...(patch.offerDescription !== undefined
              ? { offerDescription: patch.offerDescription }
              : {}),
            warrantyType: mergedWarrantyType,
            warrantyDurationMonths: mergedWarrantyDuration,
            warrantyDescription: mergedWarrantyDesc,
            returnPolicyType: mergedReturnType,
            returnWindowDays: mergedReturnWindow,
            returnPolicyDescription: mergedReturnDesc,
            ...(materialChangeOnActive
              ? {
                  status: ProductOfferStatus.PENDING_REVIEW,
                  submittedAt: now,
                  publishedAt: null,
                }
              : {}),
          },
          select: OFFER_DETAIL_SELECT,
        });

        const providedKeys = Object.entries(patch)
          .filter(([, value]) => value !== undefined)
          .map(([key]) => key);
        const action =
          providedKeys.length === 1 && providedKeys[0] === 'priceMinor'
            ? 'OFFER_PRICE_UPDATED'
            : providedKeys.length === 1 && providedKeys[0] === 'stockQuantity'
              ? 'OFFER_STOCK_UPDATED'
              : 'OFFER_UPDATED';

        await tx.auditLog.create({
          data: {
            actorId: userId,
            action,
            entityType: 'ProductOffer',
            entityId: id,
            before: {
              status: existing.status,
              priceMinor: existing.priceMinor.toString(),
              stockQuantity: existing.stockQuantity,
              vendorSku: existing.vendorSku,
              condition: existing.condition,
            },
            after: {
              status: nextStatus,
              priceMinor: updated.priceMinor.toString(),
              stockQuantity: updated.stockQuantity,
              vendorSku: updated.vendorSku,
              condition: updated.condition,
              materialReviewTriggered: materialChangeOnActive,
            },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });

        return this.toVendorResponse(updated);
      });
    } catch (error) {
      this.handleUniqueViolation(error);
      throw error;
    }
  }

  async submitOfferOwn(
    userId: string,
    offerId: string,
    meta: RequestMetadata = {},
  ): Promise<VendorOfferResponse> {
    const id = this.validateId(offerId, 'Offer');

    return this.prisma.$transaction(async (tx) => {
      const vendor = await this.resolveEligibleVendorShop(tx, userId, true);

      const existing = await tx.productOffer.findFirst({
        where: { id, sellerProfileId: vendor.sellerProfileId },
        select: {
          id: true,
          status: true,
          product: { select: { status: true } },
        },
      });
      if (!existing) {
        throw new NotFoundException('Offer not found');
      }
      if (
        existing.status !== ProductOfferStatus.DRAFT &&
        existing.status !== ProductOfferStatus.REJECTED
      ) {
        throw new ConflictException(
          `Offer cannot be submitted from ${existing.status} state`,
        );
      }
      if (existing.product.status !== ProductStatus.ACTIVE) {
        throw new ConflictException(
          'Cannot submit offer while canonical product is not ACTIVE',
        );
      }

      const now = new Date();
      const transitioned = await tx.productOffer.updateMany({
        where: {
          id,
          status: { in: [ProductOfferStatus.DRAFT, ProductOfferStatus.REJECTED] },
        },
        data: {
          status: ProductOfferStatus.PENDING_REVIEW,
          submittedAt: now,
          reviewedAt: null,
          reviewedByUserId: null,
          rejectionReason: null,
        },
      });
      if (transitioned.count < 1) {
        throw new ConflictException('Offer status changed concurrently');
      }

      const updated = await tx.productOffer.findUniqueOrThrow({
        where: { id },
        select: OFFER_DETAIL_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId: userId,
          action: 'OFFER_SUBMITTED',
          entityType: 'ProductOffer',
          entityId: id,
          before: { status: existing.status },
          after: { status: ProductOfferStatus.PENDING_REVIEW },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toVendorResponse(updated);
    });
  }

  async archiveOfferOwn(
    userId: string,
    offerId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<VendorOfferResponse> {
    const id = this.validateId(offerId, 'Offer');
    const parsed = ArchiveOfferRequestSchema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid archive payload');
    }

    return this.prisma.$transaction(async (tx) => {
      const vendor = await this.resolveEligibleVendorShop(tx, userId, false);

      const existing = await tx.productOffer.findFirst({
        where: { id, sellerProfileId: vendor.sellerProfileId },
        select: { id: true, status: true },
      });
      if (!existing) {
        throw new NotFoundException('Offer not found');
      }
      if (existing.status === ProductOfferStatus.ARCHIVED) {
        throw new ConflictException('Offer is already archived');
      }

      const now = new Date();
      const transitioned = await tx.productOffer.updateMany({
        where: {
          id,
          status: { not: ProductOfferStatus.ARCHIVED },
        },
        data: {
          status: ProductOfferStatus.ARCHIVED,
          archivedAt: now,
        },
      });
      if (transitioned.count < 1) {
        throw new ConflictException('Offer is already archived');
      }

      const updated = await tx.productOffer.findUniqueOrThrow({
        where: { id },
        select: OFFER_DETAIL_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId: userId,
          action: 'OFFER_ARCHIVED',
          entityType: 'ProductOffer',
          entityId: id,
          before: { status: existing.status },
          after: {
            status: ProductOfferStatus.ARCHIVED,
            reason: parsed.data.reason ?? null,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toVendorResponse(updated);
    });
  }

  // ---------------------------------------------------------------- Admin operations
  async listOffersAdmin(query: unknown): Promise<AdminOfferListResponse> {
    const parsed = AdminListOffersQuerySchema.safeParse(query ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid query parameters');
    }

    const { page, pageSize, status, productId, shopId, sellerProfileId, condition, search, sort } =
      parsed.data;

    const where: Prisma.ProductOfferWhereInput = {
      ...(status ? { status } : {}),
      ...(productId ? { productId: this.validateId(productId, 'Product') } : {}),
      ...(shopId ? { shopId: this.validateId(shopId, 'Shop') } : {}),
      ...(sellerProfileId
        ? { sellerProfileId: this.validateId(sellerProfileId, 'SellerProfile') }
        : {}),
      ...(condition ? { condition } : {}),
      ...(search
        ? {
            OR: [
              { vendorSku: { contains: search, mode: 'insensitive' } },
              { offerTitle: { contains: search, mode: 'insensitive' } },
              { product: { name: { contains: search, mode: 'insensitive' } } },
              { shop: { name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const orderBy = this.buildAdminOrderBy(sort);
    const skip = (page - 1) * pageSize;

    const [total, items] = await this.prisma.$transaction([
      this.prisma.productOffer.count({ where }),
      this.prisma.productOffer.findMany({
        where,
        orderBy,
        skip,
        take: pageSize,
        select: OFFER_DETAIL_SELECT,
      }),
    ]);

    return {
      data: items.map((item) => this.toAdminResponse(item)),
      page,
      pageSize,
      total,
    };
  }

  async getOfferAdmin(offerId: string): Promise<AdminOfferResponse> {
    const id = this.validateId(offerId, 'Offer');
    const offer = await this.prisma.productOffer.findUnique({
      where: { id },
      select: OFFER_DETAIL_SELECT,
    });
    if (!offer) {
      throw new NotFoundException('Offer not found');
    }
    return this.toAdminResponse(offer);
  }

  async approveOfferAdmin(
    actorId: string,
    offerId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<AdminOfferResponse> {
    const id = this.validateId(offerId, 'Offer');
    const parsed = AdminOfferOptionalReasonSchema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid approval payload');
    }

    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.productOffer.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          publishedAt: true,
          product: {
            select: {
              status: true,
              brand: { select: { status: true } },
              category: { select: { status: true } },
            },
          },
          shop: { select: { status: true } },
          sellerProfile: {
            select: {
              userId: true,
              status: true,
              user: { select: { status: true } },
            },
          },
        },
      });
      if (!existing) {
        throw new NotFoundException('Offer not found');
      }
      if (existing.sellerProfile.userId === actorId) {
        throw new ForbiddenException('Administrators cannot moderate their own offers');
      }
      if (existing.status !== ProductOfferStatus.PENDING_REVIEW) {
        throw new ConflictException(`Offer cannot be approved from ${existing.status} state`);
      }

      this.assertEligibilityForActiveOffer(existing);

      const transitioned = await tx.productOffer.updateMany({
        where: { id, status: ProductOfferStatus.PENDING_REVIEW },
        data: {
          status: ProductOfferStatus.ACTIVE,
          reviewedAt: now,
          reviewedByUserId: actorId,
          rejectionReason: null,
          publishedAt: existing.publishedAt ?? now,
          suspendedAt: null,
          suspendedByUserId: null,
          suspensionReason: null,
        },
      });
      if (transitioned.count < 1) {
        throw new ConflictException('Offer status changed concurrently');
      }

      const updated = await tx.productOffer.findUniqueOrThrow({
        where: { id },
        select: OFFER_DETAIL_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'OFFER_APPROVED',
          entityType: 'ProductOffer',
          entityId: id,
          before: { status: existing.status },
          after: {
            status: ProductOfferStatus.ACTIVE,
            reason: parsed.data.reason ?? null,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toAdminResponse(updated);
    });
  }

  async rejectOfferAdmin(
    actorId: string,
    offerId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<AdminOfferResponse> {
    const id = this.validateId(offerId, 'Offer');
    const parsed = AdminOfferModerationReasonSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid rejection reason');
    }

    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.productOffer.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          sellerProfile: { select: { userId: true } },
        },
      });
      if (!existing) {
        throw new NotFoundException('Offer not found');
      }
      if (existing.sellerProfile.userId === actorId) {
        throw new ForbiddenException('Administrators cannot moderate their own offers');
      }
      if (existing.status !== ProductOfferStatus.PENDING_REVIEW) {
        throw new ConflictException(`Offer cannot be rejected from ${existing.status} state`);
      }

      const transitioned = await tx.productOffer.updateMany({
        where: { id, status: ProductOfferStatus.PENDING_REVIEW },
        data: {
          status: ProductOfferStatus.REJECTED,
          reviewedAt: now,
          reviewedByUserId: actorId,
          rejectionReason: parsed.data.reason,
        },
      });
      if (transitioned.count < 1) {
        throw new ConflictException('Offer status changed concurrently');
      }

      const updated = await tx.productOffer.findUniqueOrThrow({
        where: { id },
        select: OFFER_DETAIL_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'OFFER_REJECTED',
          entityType: 'ProductOffer',
          entityId: id,
          before: { status: existing.status },
          after: {
            status: ProductOfferStatus.REJECTED,
            reason: parsed.data.reason,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toAdminResponse(updated);
    });
  }

  async suspendOfferAdmin(
    actorId: string,
    offerId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<AdminOfferResponse> {
    const id = this.validateId(offerId, 'Offer');
    const parsed = AdminOfferModerationReasonSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid suspension reason',
      );
    }

    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.productOffer.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          sellerProfile: { select: { userId: true } },
        },
      });
      if (!existing) {
        throw new NotFoundException('Offer not found');
      }
      if (existing.sellerProfile.userId === actorId) {
        throw new ForbiddenException('Administrators cannot moderate their own offers');
      }
      if (
        existing.status !== ProductOfferStatus.ACTIVE &&
        existing.status !== ProductOfferStatus.PENDING_REVIEW
      ) {
        throw new ConflictException(`Offer cannot be suspended from ${existing.status} state`);
      }

      const transitioned = await tx.productOffer.updateMany({
        where: {
          id,
          status: { in: [ProductOfferStatus.ACTIVE, ProductOfferStatus.PENDING_REVIEW] },
        },
        data: {
          status: ProductOfferStatus.SUSPENDED,
          suspendedAt: now,
          suspendedByUserId: actorId,
          suspensionReason: parsed.data.reason,
        },
      });
      if (transitioned.count < 1) {
        throw new ConflictException('Offer status changed concurrently');
      }

      const updated = await tx.productOffer.findUniqueOrThrow({
        where: { id },
        select: OFFER_DETAIL_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'OFFER_SUSPENDED',
          entityType: 'ProductOffer',
          entityId: id,
          before: { status: existing.status },
          after: {
            status: ProductOfferStatus.SUSPENDED,
            reason: parsed.data.reason,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toAdminResponse(updated);
    });
  }

  async reactivateOfferAdmin(
    actorId: string,
    offerId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<AdminOfferResponse> {
    const id = this.validateId(offerId, 'Offer');
    const parsed = AdminOfferOptionalReasonSchema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid reactivation payload',
      );
    }

    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.productOffer.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          publishedAt: true,
          product: {
            select: {
              status: true,
              brand: { select: { status: true } },
              category: { select: { status: true } },
            },
          },
          shop: { select: { status: true } },
          sellerProfile: {
            select: {
              userId: true,
              status: true,
              user: { select: { status: true } },
            },
          },
        },
      });
      if (!existing) {
        throw new NotFoundException('Offer not found');
      }
      if (existing.sellerProfile.userId === actorId) {
        throw new ForbiddenException('Administrators cannot moderate their own offers');
      }
      if (existing.status !== ProductOfferStatus.SUSPENDED) {
        throw new ConflictException(
          `Offer cannot be reactivated from ${existing.status} state`,
        );
      }

      this.assertEligibilityForActiveOffer(existing);

      const transitioned = await tx.productOffer.updateMany({
        where: { id, status: ProductOfferStatus.SUSPENDED },
        data: {
          status: ProductOfferStatus.ACTIVE,
          suspendedAt: null,
          suspendedByUserId: null,
          suspensionReason: null,
          publishedAt: existing.publishedAt ?? now,
          reviewedAt: now,
          reviewedByUserId: actorId,
        },
      });
      if (transitioned.count < 1) {
        throw new ConflictException('Offer status changed concurrently');
      }

      const updated = await tx.productOffer.findUniqueOrThrow({
        where: { id },
        select: OFFER_DETAIL_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'OFFER_REACTIVATED',
          entityType: 'ProductOffer',
          entityId: id,
          before: { status: existing.status },
          after: {
            status: ProductOfferStatus.ACTIVE,
            reason: parsed.data.reason ?? null,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toAdminResponse(updated);
    });
  }

  async archiveOfferAdmin(
    actorId: string,
    offerId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<AdminOfferResponse> {
    const id = this.validateId(offerId, 'Offer');
    const parsed = AdminOfferOptionalReasonSchema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid archive payload');
    }

    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.productOffer.findUnique({
        where: { id },
        select: { id: true, status: true },
      });
      if (!existing) {
        throw new NotFoundException('Offer not found');
      }
      if (existing.status === ProductOfferStatus.ARCHIVED) {
        throw new ConflictException('Offer is already archived');
      }

      const transitioned = await tx.productOffer.updateMany({
        where: { id, status: { not: ProductOfferStatus.ARCHIVED } },
        data: {
          status: ProductOfferStatus.ARCHIVED,
          archivedAt: now,
        },
      });
      if (transitioned.count < 1) {
        throw new ConflictException('Offer is already archived');
      }

      const updated = await tx.productOffer.findUniqueOrThrow({
        where: { id },
        select: OFFER_DETAIL_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'OFFER_ARCHIVED',
          entityType: 'ProductOffer',
          entityId: id,
          before: { status: existing.status },
          after: {
            status: ProductOfferStatus.ARCHIVED,
            reason: parsed.data.reason ?? null,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toAdminResponse(updated);
    });
  }

  // ---------------------------------------------------------------- Public visibility
  async listPublicProductOffers(
    productSlug: string,
    query: unknown,
  ): Promise<PublicProductOffersResponse> {
    const parsed = PublicListProductOffersQuerySchema.safeParse(query ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid query parameters');
    }

    const normalizedSlug = productSlug.trim().toLowerCase();
    if (!normalizedSlug) {
      throw new NotFoundException('Product not found');
    }

    const product = await this.prisma.product.findFirst({
      where: {
        slug: normalizedSlug,
        status: ProductStatus.ACTIVE,
        brand: { status: BrandStatus.ACTIVE },
        category: { status: CategoryStatus.ACTIVE },
      },
      select: { id: true },
    });
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const { page, pageSize, condition, sort } = parsed.data;
    const where: Prisma.ProductOfferWhereInput = {
      productId: product.id,
      ...ACTIVE_PUBLIC_OFFER_WHERE,
      ...(condition ? { condition } : {}),
    };

    const orderBy: Prisma.ProductOfferOrderByWithRelationInput[] =
      sort === 'price_desc'
        ? [{ priceMinor: 'desc' }, { id: 'asc' }]
        : sort === 'newest'
          ? [{ publishedAt: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }]
          : [{ priceMinor: 'asc' }, { id: 'asc' }];

    const skip = (page - 1) * pageSize;

    const [total, items] = await this.prisma.$transaction([
      this.prisma.productOffer.count({ where }),
      this.prisma.productOffer.findMany({
        where,
        orderBy,
        skip,
        take: pageSize,
        select: PUBLIC_OFFER_FOR_PRODUCT_SELECT,
      }),
    ]);

    return {
      data: items.map((item) => toPublicOfferItem(item, this.entityMediaService)),
      page,
      pageSize,
      total,
    };
  }

  // ---------------------------------------------------------------- Helpers
  private async resolveEligibleVendorShop(
    db: Prisma.TransactionClient | PrismaService,
    userId: string,
    requireActiveShop: boolean,
  ): Promise<{ sellerProfileId: string; shopId: string }> {
    const seller = await db.sellerProfile.findUnique({
      where: { userId },
      select: {
        id: true,
        status: true,
        user: { select: { status: true } },
        shop: { select: { id: true, status: true } },
      },
    });

    if (
      !seller ||
      seller.user.status !== UserStatus.ACTIVE ||
      seller.status !== SellerStatus.APPROVED
    ) {
      throw new ForbiddenException('Active and approved vendor profile required');
    }

    if (!seller.shop) {
      if (requireActiveShop) {
        throw new ConflictException('Vendor must create a shop before creating or submitting offers');
      }
      return { sellerProfileId: seller.id, shopId: '' };
    }

    if (requireActiveShop && seller.shop.status !== ShopStatus.ACTIVE) {
      throw new ConflictException('Vendor shop must be ACTIVE to create or submit offers');
    }

    return { sellerProfileId: seller.id, shopId: seller.shop.id };
  }

  private assertEligibilityForActiveOffer(existing: {
    product: {
      status: ProductStatus;
      brand?: { status: BrandStatus };
      category?: { status: CategoryStatus };
    };
    shop: { status: ShopStatus };
    sellerProfile: { status: SellerStatus; user: { status: UserStatus } };
  }): void {
    if (existing.sellerProfile.user.status !== UserStatus.ACTIVE) {
      throw new ConflictException('Cannot activate offer while vendor user account is not ACTIVE');
    }
    if (existing.sellerProfile.status !== SellerStatus.APPROVED) {
      throw new ConflictException('Cannot activate offer while vendor profile is not APPROVED');
    }
    if (existing.shop.status !== ShopStatus.ACTIVE) {
      throw new ConflictException('Cannot activate offer while shop is not ACTIVE');
    }
    if (existing.product.status !== ProductStatus.ACTIVE) {
      throw new ConflictException('Cannot activate offer while canonical product is not ACTIVE');
    }
    if (existing.product.brand && existing.product.brand.status !== BrandStatus.ACTIVE) {
      throw new ConflictException('Cannot activate offer while product brand is not ACTIVE');
    }
    if (existing.product.category && existing.product.category.status !== CategoryStatus.ACTIVE) {
      throw new ConflictException('Cannot activate offer while product category is not ACTIVE');
    }
  }

  private assertMergedPoliciesValid(merged: {
    warrantyType: 'MANUFACTURER' | 'SELLER' | 'NONE' | 'OTHER';
    warrantyDurationMonths: number | null;
    warrantyDescription: string | null;
    returnPolicyType: 'ACCEPTED' | 'NOT_ACCEPTED' | 'CONDITIONAL';
    returnWindowDays: number | null;
    returnPolicyDescription: string | null;
  }): void {
    const schema = z
      .object({
        warrantyType: z.enum(['MANUFACTURER', 'SELLER', 'NONE', 'OTHER']),
        warrantyDurationMonths: z.number().int().min(1).max(120).nullable(),
        warrantyDescription: z.string().nullable(),
        returnPolicyType: z.enum(['ACCEPTED', 'NOT_ACCEPTED', 'CONDITIONAL']),
        returnWindowDays: z.number().int().min(1).max(365).nullable(),
        returnPolicyDescription: z.string().nullable(),
      })
      .superRefine((data, ctx) => {
        validateWarrantyCombination(data, ctx);
        validateReturnPolicyCombination(data, ctx);
      });

    const result = schema.safeParse(merged);
    if (!result.success) {
      throw new BadRequestException(
        result.error.issues[0]?.message ?? 'Invalid warranty or return policy combination',
      );
    }
  }

  private buildVendorOrderBy(
    sort: 'newest' | 'oldest' | 'price_asc' | 'price_desc' | 'stock_asc' | 'stock_desc',
  ): Prisma.ProductOfferOrderByWithRelationInput[] {
    switch (sort) {
      case 'oldest':
        return [{ createdAt: 'asc' }, { id: 'asc' }];
      case 'price_asc':
        return [{ priceMinor: 'asc' }, { id: 'asc' }];
      case 'price_desc':
        return [{ priceMinor: 'desc' }, { id: 'asc' }];
      case 'stock_asc':
        return [{ stockQuantity: 'asc' }, { id: 'asc' }];
      case 'stock_desc':
        return [{ stockQuantity: 'desc' }, { id: 'asc' }];
      case 'newest':
      default:
        return [{ createdAt: 'desc' }, { id: 'desc' }];
    }
  }

  private buildAdminOrderBy(
    sort: 'newest' | 'oldest' | 'price_asc' | 'price_desc',
  ): Prisma.ProductOfferOrderByWithRelationInput[] {
    switch (sort) {
      case 'oldest':
        return [{ createdAt: 'asc' }, { id: 'asc' }];
      case 'price_asc':
        return [{ priceMinor: 'asc' }, { id: 'asc' }];
      case 'price_desc':
        return [{ priceMinor: 'desc' }, { id: 'asc' }];
      case 'newest':
      default:
        return [{ createdAt: 'desc' }, { id: 'desc' }];
    }
  }

  private validateId(id: string, label: string): string {
    const trimmed = typeof id === 'string' ? id.trim() : '';
    if (!trimmed || trimmed.length > 30) {
      throw new BadRequestException(`Invalid ${label} identifier`);
    }
    return trimmed;
  }

  private handleUniqueViolation(error: unknown): void {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const target = error.meta?.target;
      const targetText = Array.isArray(target) ? target.join(',') : String(target ?? '');
      if (targetText.includes('vendorSku')) {
        throw new ConflictException(
          'An offer with this vendorSku already exists for your vendor account',
        );
      }
      throw new ConflictException(
        'An active or in-progress offer already exists for this product and condition in your shop',
      );
    }
  }

  private toVendorResponse(record: OfferDetailRecord): VendorOfferResponse {
    return {
      id: record.id,
      sellerProfileId: record.sellerProfileId,
      shopId: record.shopId,
      productId: record.productId,
      vendorSku: record.vendorSku,
      priceMinor: record.priceMinor.toString(),
      currency: 'KES',
      stockQuantity: record.stockQuantity,
      reservedQuantity: record.reservedQuantity ?? 0,
      availableQuantity: Math.max(0, record.stockQuantity - (record.reservedQuantity ?? 0)),
      inStock: record.stockQuantity - (record.reservedQuantity ?? 0) > 0,
      condition: record.condition,
      status: record.status,
      offerTitle: record.offerTitle,
      offerDescription: record.offerDescription,
      warrantyType: record.warrantyType,
      warrantyDurationMonths: record.warrantyDurationMonths,
      warrantyDescription: record.warrantyDescription,
      returnPolicyType: record.returnPolicyType,
      returnWindowDays: record.returnWindowDays,
      returnPolicyDescription: record.returnPolicyDescription,
      submittedAt: record.submittedAt ? record.submittedAt.toISOString() : null,
      reviewedAt: record.reviewedAt ? record.reviewedAt.toISOString() : null,
      rejectionReason: record.rejectionReason,
      publishedAt: record.publishedAt ? record.publishedAt.toISOString() : null,
      suspendedAt: record.suspendedAt ? record.suspendedAt.toISOString() : null,
      suspensionReason: record.suspensionReason,
      archivedAt: record.archivedAt ? record.archivedAt.toISOString() : null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
      product: {
        id: record.product.id,
        name: record.product.name,
        slug: record.product.slug,
        model: record.product.model,
        brand: record.product.brand,
        category: record.product.category,
      },
      shop: {
        id: record.shop.id,
        name: record.shop.name,
        slug: record.shop.slug,
        county: record.shop.county,
        town: record.shop.town,
      },
      media: this.entityMediaService
        ? record.media.map((m) => this.entityMediaService!.toEntityMediaItem(m))
        : [],
    };
  }

  private toAdminResponse(record: OfferDetailRecord): AdminOfferResponse {
    return {
      ...this.toVendorResponse(record),
      reviewedByUserId: record.reviewedByUserId,
      suspendedByUserId: record.suspendedByUserId,
      sellerProfile: {
        id: record.sellerProfile.id,
        shopName: record.sellerProfile.shopName,
        status: record.sellerProfile.status,
      },
    };
  }
}
