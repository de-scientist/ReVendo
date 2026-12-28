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
  SellerStatus,
  ShopStatus,
  UserStatus,
} from '@prisma/client';
import {
  AdminListShopsQuerySchema,
  AdminShopListResponse,
  CloseShopRequestSchema,
  CreateShopRequestSchema,
  PublicListShopsQuerySchema,
  PublicShopDetail,
  PublicShopListResponse,
  PublicShopProductsQuerySchema,
  PublicShopProductsResponse,
  PublicShopSummary,
  ReactivateShopRequestSchema,
  ShopSlugSchema,
  SuspendShopRequestSchema,
  UpdateShopRequestSchema,
  VendorShopResponse,
  isReservedShopSlug,
  normalizeKenyaPhone,
  normalizeShopSlug,
} from '@revendo/contracts';
import type { RequestMetadata } from '../auth/auth.service';
import { PrismaService } from '../database/prisma.service';
import { ENTITY_MEDIA_ASSET_SELECT, EntityMediaService } from '../media/entity-media.service';
import {
  ACTIVE_PUBLIC_OFFER_WHERE,
  PUBLIC_OFFER_FOR_SHOP_SELECT,
  toPublicShopOfferItem,
} from '../offers/offers.visibility';
import {
  AdminListShopsQueryDto,
  CloseShopDto,
  CreateShopDto,
  PublicListShopsQueryDto,
  PublicShopProductsQueryDto,
  ReactivateShopDto,
  SuspendShopDto,
  UpdateShopDto,
} from './dto/shops.dto';

const VENDOR_SHOP_SELECT = {
  id: true,
  sellerProfileId: true,
  name: true,
  slug: true,
  shortDescription: true,
  description: true,
  logoMediaId: true,
  bannerMediaId: true,
  logoAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
  bannerAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
  county: true,
  town: true,
  publicEmail: true,
  publicPhone: true,
  status: true,
  publishedAt: true,
  suspendedAt: true,
  suspensionReason: true,
  closedAt: true,
  closedReason: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ShopSelect;

type VendorShopRecord = Prisma.ShopGetPayload<{ select: typeof VENDOR_SHOP_SELECT }>;

const PUBLIC_SHOP_SUMMARY_SELECT = {
  id: true,
  name: true,
  slug: true,
  shortDescription: true,
  logoMediaId: true,
  logoAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
  county: true,
  town: true,
  publishedAt: true,
  sellerProfile: {
    select: {
      user: {
        select: {
          displayName: true,
        },
      },
    },
  },
} satisfies Prisma.ShopSelect;

type PublicShopSummaryRecord = Prisma.ShopGetPayload<{
  select: typeof PUBLIC_SHOP_SUMMARY_SELECT;
}>;

const PUBLIC_SHOP_DETAIL_SELECT = {
  id: true,
  name: true,
  slug: true,
  shortDescription: true,
  description: true,
  logoMediaId: true,
  bannerMediaId: true,
  logoAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
  bannerAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
  county: true,
  town: true,
  publicEmail: true,
  publicPhone: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  sellerProfile: {
    select: {
      user: {
        select: {
          displayName: true,
        },
      },
    },
  },
} satisfies Prisma.ShopSelect;

type PublicShopDetailRecord = Prisma.ShopGetPayload<{
  select: typeof PUBLIC_SHOP_DETAIL_SELECT;
}>;

const ACTIVE_PUBLIC_SHOP_WHERE: Prisma.ShopWhereInput = {
  status: ShopStatus.ACTIVE,
  sellerProfile: {
    status: SellerStatus.APPROVED,
    user: { status: UserStatus.ACTIVE },
  },
};

@Injectable()
export class ShopsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly entityMediaService?: EntityMediaService,
  ) {}

  async createOwnShop(
    actorId: string,
    dto: CreateShopDto,
    meta: RequestMetadata = {},
  ): Promise<VendorShopResponse> {
    const parsed = CreateShopRequestSchema.safeParse(this.pickDefinedFields(dto));
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid shop creation payload',
      );
    }

    const normalizedPhone =
      parsed.data.publicPhone !== undefined
        ? this.normalizeOptionalPhone(parsed.data.publicPhone)
        : undefined;

    return this.prisma.$transaction(async (tx) => {
      const seller = await tx.sellerProfile.findUnique({
        where: { userId: actorId },
        select: {
          id: true,
          status: true,
          shopName: true,
          bio: true,
          user: {
            select: {
              id: true,
              status: true,
              vendorApplication: {
                select: {
                  businessName: true,
                  businessDescription: true,
                  county: true,
                  town: true,
                  businessEmail: true,
                  businessPhone: true,
                },
              },
            },
          },
          shop: { select: { id: true } },
        },
      });

      if (!seller || seller.user.status !== UserStatus.ACTIVE || seller.status !== SellerStatus.APPROVED) {
        throw new ForbiddenException('Only active approved vendors can create a shop');
      }

      if (seller.shop) {
        throw new ConflictException('A shop already exists for this vendor');
      }

      const appDefaults = seller.user.vendorApplication;
      const shopName = parsed.data.name ?? seller.shopName ?? appDefaults?.businessName ?? 'Vendor Shop';
      const explicitSlug = parsed.data.slug;

      if (explicitSlug) {
        const existingSlug = await tx.shop.findUnique({
          where: { slug: explicitSlug },
          select: { id: true },
        });
        if (existingSlug) {
          throw new ConflictException('This shop slug is already in use');
        }
      }

      const resolvedSlug = explicitSlug ?? (await this.generateUniqueSlug(tx, shopName));

      let created: VendorShopRecord;
      try {
        created = await tx.shop.create({
          data: {
            sellerProfileId: seller.id,
            name: shopName,
            slug: resolvedSlug,
            shortDescription: parsed.data.shortDescription ?? null,
            description:
              parsed.data.description !== undefined
                ? parsed.data.description
                : (seller.bio ?? appDefaults?.businessDescription ?? null),
            logoMediaId: parsed.data.logoMediaId ?? null,
            bannerMediaId: parsed.data.bannerMediaId ?? null,
            county:
              parsed.data.county !== undefined
                ? parsed.data.county
                : (appDefaults?.county ?? null),
            town:
              parsed.data.town !== undefined ? parsed.data.town : (appDefaults?.town ?? null),
            publicEmail:
              parsed.data.publicEmail !== undefined
                ? parsed.data.publicEmail
                : (appDefaults?.businessEmail ?? null),
            publicPhone:
              normalizedPhone !== undefined
                ? normalizedPhone
                : (appDefaults?.businessPhone ?? null),
            status: ShopStatus.DRAFT,
          },
          select: VENDOR_SHOP_SELECT,
        });
      } catch (error) {
        this.handleUniqueConstraintError(error, Boolean(explicitSlug));
      }

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'SHOP_CREATED',
          entityType: 'Shop',
          entityId: created.id,
          before: Prisma.JsonNull,
          after: {
            name: created.name,
            slug: created.slug,
            status: created.status,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toVendorResponse(created);
    });
  }

  async getOwnShop(actorId: string): Promise<VendorShopResponse> {
    const shop = await this.prisma.shop.findFirst({
      where: { sellerProfile: { userId: actorId } },
      select: VENDOR_SHOP_SELECT,
    });
    if (!shop) {
      throw new NotFoundException('Shop not found');
    }
    return this.toVendorResponse(shop);
  }

  async updateOwnShop(
    actorId: string,
    dto: UpdateShopDto,
    meta: RequestMetadata = {},
  ): Promise<VendorShopResponse> {
    const parsed = UpdateShopRequestSchema.safeParse(this.pickDefinedFields(dto));
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid shop update payload',
      );
    }

    const normalizedPhone =
      parsed.data.publicPhone !== undefined
        ? this.normalizeOptionalPhone(parsed.data.publicPhone)
        : undefined;

    return this.prisma.$transaction(async (tx) => {
      const seller = await tx.sellerProfile.findUnique({
        where: { userId: actorId },
        select: {
          id: true,
          status: true,
          user: { select: { status: true } },
          shop: { select: VENDOR_SHOP_SELECT },
        },
      });

      if (!seller?.shop) {
        throw new NotFoundException('Shop not found');
      }
      if (seller.user.status !== UserStatus.ACTIVE || seller.status !== SellerStatus.APPROVED) {
        throw new ForbiddenException('Only active approved vendors can update their shop');
      }
      if (
        seller.shop.status === ShopStatus.SUSPENDED ||
        seller.shop.status === ShopStatus.CLOSED
      ) {
        throw new ConflictException(
          `Shop cannot be updated while in ${seller.shop.status} state`,
        );
      }

      const existing = seller.shop;
      const slugChanged =
        parsed.data.slug !== undefined && parsed.data.slug !== existing.slug;

      if (slugChanged && parsed.data.slug) {
        const collision = await tx.shop.findUnique({
          where: { slug: parsed.data.slug },
          select: { id: true },
        });
        if (collision && collision.id !== existing.id) {
          throw new ConflictException('This shop slug is already in use');
        }
      }

      const updateData: Prisma.ShopUpdateInput = {};
      if (parsed.data.name !== undefined) updateData.name = parsed.data.name;
      if (parsed.data.slug !== undefined) updateData.slug = parsed.data.slug;
      if (parsed.data.shortDescription !== undefined) {
        updateData.shortDescription = parsed.data.shortDescription;
      }
      if (parsed.data.description !== undefined) updateData.description = parsed.data.description;
      if (parsed.data.logoMediaId !== undefined) updateData.logoMediaId = parsed.data.logoMediaId;
      if (parsed.data.bannerMediaId !== undefined) {
        updateData.bannerMediaId = parsed.data.bannerMediaId;
      }
      if (parsed.data.county !== undefined) updateData.county = parsed.data.county;
      if (parsed.data.town !== undefined) updateData.town = parsed.data.town;
      if (parsed.data.publicEmail !== undefined) updateData.publicEmail = parsed.data.publicEmail;
      if (normalizedPhone !== undefined) updateData.publicPhone = normalizedPhone;

      let updated: VendorShopRecord;
      try {
        updated = await tx.shop.update({
          where: { id: existing.id },
          data: updateData,
          select: VENDOR_SHOP_SELECT,
        });
      } catch (error) {
        this.handleUniqueConstraintError(error, true);
      }

      if (parsed.data.name !== undefined && parsed.data.name !== existing.name) {
        await tx.sellerProfile.update({
          where: { id: seller.id },
          data: { shopName: parsed.data.name },
        });
      }

      if (slugChanged) {
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'SHOP_SLUG_CHANGED',
            entityType: 'Shop',
            entityId: existing.id,
            before: { slug: existing.slug },
            after: { slug: updated.slug },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });
      }

      const nonSlugChanged = Object.keys(parsed.data).some((k) => k !== 'slug');
      if (nonSlugChanged) {
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'SHOP_PROFILE_UPDATED',
            entityType: 'Shop',
            entityId: existing.id,
            before: {
              name: existing.name,
              county: existing.county,
              town: existing.town,
            },
            after: {
              name: updated.name,
              county: updated.county,
              town: updated.town,
            },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });
      }

      return this.toVendorResponse(updated);
    });
  }

  async publishOwnShop(
    actorId: string,
    meta: RequestMetadata = {},
  ): Promise<VendorShopResponse> {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const seller = await tx.sellerProfile.findUnique({
        where: { userId: actorId },
        select: {
          id: true,
          status: true,
          user: { select: { status: true } },
          shop: { select: VENDOR_SHOP_SELECT },
        },
      });

      if (!seller?.shop) {
        throw new NotFoundException('Shop not found');
      }
      if (seller.user.status !== UserStatus.ACTIVE || seller.status !== SellerStatus.APPROVED) {
        throw new ForbiddenException('Only active approved vendors can publish a shop');
      }

      const shop = seller.shop;
      if (shop.status !== ShopStatus.DRAFT) {
        throw new ConflictException(`Shop cannot be published from ${shop.status} state`);
      }

      this.assertMinimumPublicationRequirements(shop);

      const transitioned = await tx.shop.updateMany({
        where: { id: shop.id, sellerProfileId: seller.id, status: ShopStatus.DRAFT },
        data: {
          status: ShopStatus.ACTIVE,
          publishedAt: shop.publishedAt ?? now,
        },
      });
      if (transitioned.count < 1) {
        throw new ConflictException('Shop could not be published');
      }

      const updated = await tx.shop.findUniqueOrThrow({
        where: { id: shop.id },
        select: VENDOR_SHOP_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'SHOP_PUBLISHED',
          entityType: 'Shop',
          entityId: shop.id,
          before: { status: shop.status },
          after: { status: ShopStatus.ACTIVE, slug: updated.slug },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toVendorResponse(updated);
    });
  }

  async closeOwnShop(
    actorId: string,
    dto: CloseShopDto,
    meta: RequestMetadata = {},
  ): Promise<VendorShopResponse> {
    const parsed = CloseShopRequestSchema.safeParse({ reason: dto.reason });
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid shop close payload',
      );
    }

    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const seller = await tx.sellerProfile.findUnique({
        where: { userId: actorId },
        select: {
          id: true,
          shop: { select: { id: true, status: true } },
        },
      });

      if (!seller?.shop) {
        throw new NotFoundException('Shop not found');
      }
      if (seller.shop.status === ShopStatus.CLOSED) {
        throw new ConflictException('Shop is already closed');
      }

      const transitioned = await tx.shop.updateMany({
        where: {
          id: seller.shop.id,
          sellerProfileId: seller.id,
          status: { in: [ShopStatus.DRAFT, ShopStatus.ACTIVE, ShopStatus.SUSPENDED] },
        },
        data: {
          status: ShopStatus.CLOSED,
          closedAt: now,
          closedReason: parsed.data.reason ?? null,
        },
      });
      if (transitioned.count < 1) {
        throw new ConflictException('Shop could not be closed');
      }

      const updated = await tx.shop.findUniqueOrThrow({
        where: { id: seller.shop.id },
        select: VENDOR_SHOP_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'SHOP_CLOSED',
          entityType: 'Shop',
          entityId: seller.shop.id,
          before: { status: seller.shop.status },
          after: {
            status: ShopStatus.CLOSED,
            reason: parsed.data.reason ?? null,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toVendorResponse(updated);
    });
  }

  async listShopsAdmin(query: AdminListShopsQueryDto): Promise<AdminShopListResponse> {
    const parsed = AdminListShopsQuerySchema.safeParse({
      page: query.page,
      pageSize: query.pageSize,
      status: query.status,
    });
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid query parameters');
    }

    const { page, pageSize, status } = parsed.data;
    const where: Prisma.ShopWhereInput = status ? { status } : {};

    const [total, records] = await this.prisma.$transaction([
      this.prisma.shop.count({ where }),
      this.prisma.shop.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: VENDOR_SHOP_SELECT,
      }),
    ]);

    return {
      data: records.map((r) => this.toVendorResponse(r)),
      page,
      pageSize,
      total,
    };
  }

  async getShopAdmin(shopId: string): Promise<VendorShopResponse> {
    const id = this.validateId(shopId, 'Shop');
    const shop = await this.prisma.shop.findUnique({
      where: { id },
      select: VENDOR_SHOP_SELECT,
    });
    if (!shop) {
      throw new NotFoundException('Shop not found');
    }
    return this.toVendorResponse(shop);
  }

  async suspendShopAdmin(
    actorId: string,
    shopId: string,
    dto: SuspendShopDto,
    meta: RequestMetadata = {},
  ): Promise<VendorShopResponse> {
    const id = this.validateId(shopId, 'Shop');
    const parsed = SuspendShopRequestSchema.safeParse({ reason: dto.reason });
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid suspension reason',
      );
    }

    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.shop.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          sellerProfile: { select: { userId: true } },
        },
      });
      if (!existing) {
        throw new NotFoundException('Shop not found');
      }
      if (existing.sellerProfile.userId === actorId) {
        throw new ForbiddenException('Administrators cannot suspend their own shop');
      }

      const transitioned = await tx.shop.updateMany({
        where: {
          id,
          status: { in: [ShopStatus.DRAFT, ShopStatus.ACTIVE] },
        },
        data: {
          status: ShopStatus.SUSPENDED,
          suspendedAt: now,
          suspendedByUserId: actorId,
          suspensionReason: parsed.data.reason,
        },
      });
      if (transitioned.count < 1) {
        throw new ConflictException(`Shop cannot be suspended from ${existing.status} state`);
      }

      const updated = await tx.shop.findUniqueOrThrow({
        where: { id },
        select: VENDOR_SHOP_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'SHOP_SUSPENDED',
          entityType: 'Shop',
          entityId: id,
          before: { status: existing.status },
          after: { status: ShopStatus.SUSPENDED, reason: parsed.data.reason },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      const affectedOffers = await tx.productOffer.findMany({
        where: {
          shopId: id,
          status: { in: [ProductOfferStatus.ACTIVE, ProductOfferStatus.PENDING_REVIEW] },
        },
        select: { id: true, status: true },
      });
      if (affectedOffers.length > 0) {
        await tx.productOffer.updateMany({
          where: {
            id: { in: affectedOffers.map((o) => o.id) },
            status: { in: [ProductOfferStatus.ACTIVE, ProductOfferStatus.PENDING_REVIEW] },
          },
          data: {
            status: ProductOfferStatus.SUSPENDED,
            suspendedAt: now,
            suspendedByUserId: actorId,
            suspensionReason: parsed.data.reason,
          },
        });
        await tx.auditLog.createMany({
          data: affectedOffers.map((offer) => ({
            actorId,
            action: 'OFFER_SUSPENDED',
            entityType: 'ProductOffer',
            entityId: offer.id,
            before: { status: offer.status },
            after: {
              status: ProductOfferStatus.SUSPENDED,
              reason: parsed.data.reason,
              trigger: 'SHOP_SUSPENDED',
            },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          })),
        });
      }

      return this.toVendorResponse(updated);
    });
  }

  async reactivateShopAdmin(
    actorId: string,
    shopId: string,
    dto: ReactivateShopDto,
    meta: RequestMetadata = {},
  ): Promise<VendorShopResponse> {
    const id = this.validateId(shopId, 'Shop');
    const parsed = ReactivateShopRequestSchema.safeParse({ reason: dto.reason });
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid reactivation payload',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.shop.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          publishedAt: true,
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
        throw new NotFoundException('Shop not found');
      }
      if (existing.sellerProfile.userId === actorId) {
        throw new ForbiddenException('Administrators cannot reactivate their own shop');
      }
      if (
        existing.sellerProfile.status !== SellerStatus.APPROVED ||
        existing.sellerProfile.user.status !== UserStatus.ACTIVE
      ) {
        throw new ConflictException(
          'Cannot reactivate shop while vendor account is not active and approved',
        );
      }

      const targetStatus = existing.publishedAt ? ShopStatus.ACTIVE : ShopStatus.DRAFT;
      const transitioned = await tx.shop.updateMany({
        where: {
          id,
          status: { in: [ShopStatus.SUSPENDED, ShopStatus.CLOSED] },
        },
        data: {
          status: targetStatus,
          suspendedAt: null,
          suspendedByUserId: null,
          suspensionReason: null,
          closedAt: null,
          closedReason: null,
        },
      });
      if (transitioned.count < 1) {
        throw new ConflictException(
          `Shop cannot be reactivated from ${existing.status} state`,
        );
      }

      const updated = await tx.shop.findUniqueOrThrow({
        where: { id },
        select: VENDOR_SHOP_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'SHOP_REACTIVATED',
          entityType: 'Shop',
          entityId: id,
          before: { status: existing.status },
          after: { status: targetStatus, reason: parsed.data.reason ?? null },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toVendorResponse(updated);
    });
  }

  async listPublicShops(query: PublicListShopsQueryDto): Promise<PublicShopListResponse> {
    const parsed = PublicListShopsQuerySchema.safeParse({
      page: query.page,
      pageSize: query.pageSize,
      county: query.county,
      town: query.town,
      search: query.search,
      sort: query.sort,
    });
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid query parameters');
    }

    const { page, pageSize, county, town, search, sort } = parsed.data;
    const where: Prisma.ShopWhereInput = {
      ...ACTIVE_PUBLIC_SHOP_WHERE,
      ...(county ? { county: { equals: county, mode: 'insensitive' } } : {}),
      ...(town ? { town: { equals: town, mode: 'insensitive' } } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { shortDescription: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const orderBy: Prisma.ShopOrderByWithRelationInput[] =
      sort === 'name_asc'
        ? [{ name: 'asc' }, { id: 'asc' }]
        : sort === 'name_desc'
          ? [{ name: 'desc' }, { id: 'asc' }]
          : [{ publishedAt: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }];

    const [total, records] = await this.prisma.$transaction([
      this.prisma.shop.count({ where }),
      this.prisma.shop.findMany({
        where,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: PUBLIC_SHOP_SUMMARY_SELECT,
      }),
    ]);

    return {
      data: records.map((r) => this.toPublicSummary(r)),
      page,
      pageSize,
      total,
    };
  }

  async getPublicShopBySlug(slug: string): Promise<PublicShopDetail> {
    const normalized = this.normalizeRequestedSlug(slug);
    const shop = await this.prisma.shop.findFirst({
      where: {
        slug: normalized,
        ...ACTIVE_PUBLIC_SHOP_WHERE,
      },
      select: PUBLIC_SHOP_DETAIL_SELECT,
    });
    if (!shop) {
      throw new NotFoundException('Shop not found');
    }
    return this.toPublicDetail(shop);
  }

  async getPublicShopProducts(
    slug: string,
    query: PublicShopProductsQueryDto,
  ): Promise<PublicShopProductsResponse> {
    const parsed = PublicShopProductsQuerySchema.safeParse(query ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid query parameters');
    }

    const normalized = this.normalizeRequestedSlug(slug);
    const shop = await this.prisma.shop.findFirst({
      where: {
        slug: normalized,
        ...ACTIVE_PUBLIC_SHOP_WHERE,
      },
      select: { id: true },
    });
    if (!shop) {
      throw new NotFoundException('Shop not found');
    }

    const {
      page,
      pageSize,
      search,
      categoryId,
      categorySlug,
      minPriceMinor,
      maxPriceMinor,
      condition,
      sort,
    } = parsed.data;

    let categoryIds: string[] | undefined;
    if (categoryId !== undefined || categorySlug !== undefined) {
      categoryIds = await this.resolveActiveCategorySubtreeIds({
        categoryId,
        categorySlug,
      });
      if (categoryIds.length === 0) {
        return {
          data: [],
          page,
          pageSize,
          total: 0,
        };
      }
    }

    const priceFilter: Prisma.BigIntFilter = {};
    if (minPriceMinor !== undefined) {
      priceFilter.gte = BigInt(minPriceMinor);
    }
    if (maxPriceMinor !== undefined) {
      priceFilter.lte = BigInt(maxPriceMinor);
    }

    const where: Prisma.ProductOfferWhereInput = {
      shopId: shop.id,
      ...ACTIVE_PUBLIC_OFFER_WHERE,
      product: {
        status: 'ACTIVE',
        brand: { status: BrandStatus.ACTIVE },
        category: {
          status: CategoryStatus.ACTIVE,
          ...(categoryIds ? { id: { in: categoryIds } } : {}),
        },
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { model: { contains: search, mode: 'insensitive' } },
                { manufacturerPartNumber: { contains: search, mode: 'insensitive' } },
                { brand: { name: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      ...(condition ? { condition } : {}),
      ...(minPriceMinor !== undefined || maxPriceMinor !== undefined
        ? { priceMinor: priceFilter }
        : {}),
    };

    const orderBy: Prisma.ProductOfferOrderByWithRelationInput[] =
      sort === 'price_asc'
        ? [{ priceMinor: 'asc' }, { id: 'asc' }]
        : sort === 'price_desc'
          ? [{ priceMinor: 'desc' }, { id: 'asc' }]
          : sort === 'name_asc'
            ? [{ product: { name: 'asc' } }, { id: 'asc' }]
            : [{ publishedAt: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }];

    const skip = (page - 1) * pageSize;

    const [total, items] = await this.prisma.$transaction([
      this.prisma.productOffer.count({ where }),
      this.prisma.productOffer.findMany({
        where,
        orderBy,
        skip,
        take: pageSize,
        select: PUBLIC_OFFER_FOR_SHOP_SELECT,
      }),
    ]);

    return {
      data: items.map((item) => toPublicShopOfferItem(item, this.entityMediaService)),
      page,
      pageSize,
      total,
    };
  }

  private async resolveActiveCategorySubtreeIds(filter: {
    categoryId?: string;
    categorySlug?: string;
  }): Promise<string[]> {
    const rows = await this.prisma.category.findMany({
      where: { status: CategoryStatus.ACTIVE },
      select: { id: true, slug: true, parentId: true },
    });
    const target = rows.find((r) =>
      filter.categoryId ? r.id === filter.categoryId : r.slug === filter.categorySlug,
    );
    if (!target) return [];

    const childrenByParent = new Map<string, string[]>();
    for (const row of rows) {
      if (row.parentId) {
        const list = childrenByParent.get(row.parentId) ?? [];
        list.push(row.id);
        childrenByParent.set(row.parentId, list);
      }
    }

    const result: string[] = [];
    const queue = [target.id];
    const visited = new Set<string>();
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (visited.has(current)) continue;
      visited.add(current);
      result.push(current);
      const children = childrenByParent.get(current);
      if (children) {
        for (const childId of children) queue.push(childId);
      }
    }
    return result;
  }

  private assertMinimumPublicationRequirements(shop: VendorShopRecord): void {
    const missing: string[] = [];
    if (!shop.name || shop.name.trim().length < 2) {
      missing.push('shop name');
    }
    if (!shop.slug || !ShopSlugSchema.safeParse(shop.slug).success) {
      missing.push('valid non-reserved slug');
    }
    if (!shop.description || shop.description.trim().length < 10) {
      missing.push('description (at least 10 characters)');
    }
    if (!shop.county || shop.county.trim().length < 2) {
      missing.push('county');
    }
    if (!shop.town || shop.town.trim().length < 2) {
      missing.push('town');
    }
    if (!shop.publicEmail && !shop.publicPhone) {
      missing.push('at least one public contact (publicEmail or publicPhone)');
    }
    if (missing.length > 0) {
      throw new BadRequestException(
        `Shop cannot be published until required fields are complete: ${missing.join(', ')}`,
      );
    }
  }

  private async generateUniqueSlug(
    tx: Prisma.TransactionClient,
    name: string,
  ): Promise<string> {
    let base = normalizeShopSlug(name);
    if (base.length < 3) {
      base = `${base || 'shop'}-revendo`;
    }
    base = base.slice(0, 72).replace(/-+$/, '');
    if (isReservedShopSlug(base)) {
      base = `${base}-shop`;
    }

    const candidates = [base];
    for (let i = 2; i <= 10; i += 1) {
      candidates.push(`${base.slice(0, 74)}-${i}`);
    }

    const existing = await tx.shop.findMany({
      where: { slug: { in: candidates } },
      select: { slug: true },
    });
    const taken = new Set(existing.map((e) => e.slug));
    for (const candidate of candidates) {
      if (!taken.has(candidate) && !isReservedShopSlug(candidate)) {
        return candidate;
      }
    }

    const suffix = Math.random().toString(36).slice(2, 8);
    return `${base.slice(0, 70)}-${suffix}`;
  }

  private normalizeRequestedSlug(slug: string): string {
    const trimmed = slug.trim().toLowerCase();
    if (!trimmed || trimmed.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(trimmed)) {
      throw new NotFoundException('Shop not found');
    }
    return trimmed;
  }

  private normalizeOptionalPhone(phone: string | null): string | null {
    if (!phone) {
      return null;
    }
    const normalized = normalizeKenyaPhone(phone);
    if (!normalized) {
      throw new BadRequestException('Use a Kenyan number in +254 format');
    }
    return normalized;
  }

  private pickDefinedFields<T extends object>(dto: T): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(dto)) {
      if (value !== undefined) {
        result[key] = value;
      }
    }
    return result;
  }

  private handleUniqueConstraintError(error: unknown, isExplicitSlug: boolean): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      const target = Array.isArray(error.meta?.target)
        ? error.meta.target.join(',')
        : String(error.meta?.target ?? '');
      if (target.includes('sellerProfileId')) {
        throw new ConflictException('A shop already exists for this vendor');
      }
      if (target.includes('slug')) {
        throw new ConflictException(
          isExplicitSlug
            ? 'This shop slug is already in use'
            : 'Unable to allocate a unique shop slug; please retry',
        );
      }
      throw new ConflictException('Shop already exists');
    }
    throw error;
  }

  private validateId(id: string, resourceName: string): string {
    const trimmed = id.trim();
    if (!trimmed || trimmed.length > 30) {
      throw new NotFoundException(`${resourceName} not found`);
    }
    return trimmed;
  }

  private toVendorResponse(record: VendorShopRecord): VendorShopResponse {
    return {
      id: record.id,
      sellerProfileId: record.sellerProfileId,
      name: record.name,
      slug: record.slug,
      shortDescription: record.shortDescription,
      description: record.description,
      logoMediaId: record.logoMediaId,
      bannerMediaId: record.bannerMediaId,
      logoMedia:
        record.logoAsset && this.entityMediaService
          ? this.entityMediaService.toPublicMediaItem({
              id: record.logoAsset.id,
              sortOrder: 0,
              isPrimary: true,
              altText: null,
              mediaAsset: record.logoAsset,
            })
          : null,
      bannerMedia:
        record.bannerAsset && this.entityMediaService
          ? this.entityMediaService.toPublicMediaItem({
              id: record.bannerAsset.id,
              sortOrder: 0,
              isPrimary: true,
              altText: null,
              mediaAsset: record.bannerAsset,
            })
          : null,
      county: record.county,
      town: record.town,
      publicEmail: record.publicEmail,
      publicPhone: record.publicPhone,
      status: record.status,
      publishedAt: record.publishedAt ? record.publishedAt.toISOString() : null,
      suspendedAt: record.suspendedAt ? record.suspendedAt.toISOString() : null,
      suspensionReason: record.suspensionReason,
      closedAt: record.closedAt ? record.closedAt.toISOString() : null,
      closedReason: record.closedReason,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private toPublicSummary(record: PublicShopSummaryRecord): PublicShopSummary {
    return {
      id: record.id,
      name: record.name,
      slug: record.slug,
      shortDescription: record.shortDescription,
      logoMediaId: record.logoMediaId,
      logoMedia:
        record.logoAsset && this.entityMediaService
          ? this.entityMediaService.toPublicMediaItem({
              id: record.logoAsset.id,
              sortOrder: 0,
              isPrimary: true,
              altText: null,
              mediaAsset: record.logoAsset,
            })
          : null,
      county: record.county,
      town: record.town,
      publishedAt: record.publishedAt ? record.publishedAt.toISOString() : null,
      vendor: {
        displayName: record.sellerProfile.user.displayName,
      },
    };
  }

  private toPublicDetail(record: PublicShopDetailRecord): PublicShopDetail {
    return {
      id: record.id,
      name: record.name,
      slug: record.slug,
      shortDescription: record.shortDescription,
      description: record.description,
      logoMediaId: record.logoMediaId,
      bannerMediaId: record.bannerMediaId,
      logoMedia:
        record.logoAsset && this.entityMediaService
          ? this.entityMediaService.toPublicMediaItem({
              id: record.logoAsset.id,
              sortOrder: 0,
              isPrimary: true,
              altText: null,
              mediaAsset: record.logoAsset,
            })
          : null,
      bannerMedia:
        record.bannerAsset && this.entityMediaService
          ? this.entityMediaService.toPublicMediaItem({
              id: record.bannerAsset.id,
              sortOrder: 0,
              isPrimary: true,
              altText: null,
              mediaAsset: record.bannerAsset,
            })
          : null,
      county: record.county,
      town: record.town,
      publicEmail: record.publicEmail,
      publicPhone: record.publicPhone,
      publishedAt: record.publishedAt ? record.publishedAt.toISOString() : null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
      vendor: {
        displayName: record.sellerProfile.user.displayName,
      },
    };
  }
}
