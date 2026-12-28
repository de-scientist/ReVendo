import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MediaLifecycleStatus,
  MediaModerationStatus,
  MediaPurpose,
  Prisma,
  SellerStatus,
} from '@prisma/client';
import {
  AllowedImageMimeType,
  AttachEntityMediaSchema,
  AttachShopMediaSchema,
  EntityMediaItem,
  MEDIA_MAX_COLLECTION_ITEMS,
  PublicMediaItem,
  ReorderEntityMediaSchema,
} from '@revendo/contracts';
import type { RequestMetadata } from '../auth/auth.service';
import { PrismaService } from '../database/prisma.service';
import {
  MEDIA_STORAGE_PROVIDER,
  MediaStorageProviderAdapter,
} from './media-storage.types';

export const ENTITY_MEDIA_ASSET_SELECT = {
  id: true,
  providerAssetId: true,
  fileExtension: true,
  mimeType: true,
  width: true,
  height: true,
  altText: true,
  lifecycleStatus: true,
  moderationStatus: true,
} satisfies Prisma.MediaAssetSelect;

export type EntityMediaAssetRecord = Prisma.MediaAssetGetPayload<{
  select: typeof ENTITY_MEDIA_ASSET_SELECT;
}>;

@Injectable()
export class EntityMediaService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(MEDIA_STORAGE_PROVIDER)
    private readonly storageProvider: MediaStorageProviderAdapter,
  ) {}

  toPublicMediaItem(
    attachment: {
      id: string;
      sortOrder: number;
      isPrimary: boolean;
      altText: string | null;
      mediaAsset: EntityMediaAssetRecord;
    },
  ): PublicMediaItem | null {
    const { mediaAsset } = attachment;
    if (
      mediaAsset.lifecycleStatus !== MediaLifecycleStatus.READY ||
      mediaAsset.moderationStatus !== MediaModerationStatus.APPROVED
    ) {
      return null;
    }
    const url = this.storageProvider.getPublicDeliveryUrl({
      mediaId: mediaAsset.id,
      providerAssetId: mediaAsset.providerAssetId,
      fileExtension: mediaAsset.fileExtension,
    });
    if (!url) return null;

    return {
      id: mediaAsset.id,
      url,
      altText: attachment.altText ?? mediaAsset.altText,
      width: mediaAsset.width,
      height: mediaAsset.height,
      mimeType: mediaAsset.mimeType as AllowedImageMimeType,
      sortOrder: attachment.sortOrder,
      isPrimary: attachment.isPrimary,
    };
  }

  toEntityMediaItem(attachment: {
    id: string;
    sortOrder: number;
    isPrimary: boolean;
    altText: string | null;
    mediaAsset: EntityMediaAssetRecord;
  }): EntityMediaItem {
    const { mediaAsset } = attachment;
    const url =
      mediaAsset.lifecycleStatus === MediaLifecycleStatus.READY &&
      mediaAsset.moderationStatus === MediaModerationStatus.APPROVED
        ? (this.storageProvider.getPublicDeliveryUrl({
            mediaId: mediaAsset.id,
            providerAssetId: mediaAsset.providerAssetId,
            fileExtension: mediaAsset.fileExtension,
          }) ?? 'https://unconfigured.local/unavailable')
        : 'https://pending.local/unavailable';

    return {
      id: attachment.id,
      mediaAssetId: mediaAsset.id,
      url,
      altText: attachment.altText ?? mediaAsset.altText,
      width: mediaAsset.width,
      height: mediaAsset.height,
      mimeType: mediaAsset.mimeType as AllowedImageMimeType,
      sortOrder: attachment.sortOrder,
      isPrimary: attachment.isPrimary,
      lifecycleStatus: mediaAsset.lifecycleStatus,
      moderationStatus: mediaAsset.moderationStatus,
    };
  }

  // ---------------------------------------------------------------- Canonical Product Media (ADMIN)
  async attachProductMedia(
    actorId: string,
    productId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<EntityMediaItem[]> {
    const parsed = AttachEntityMediaSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid product media attachment payload',
      );
    }

    const { mediaAssetId, isPrimary, altText } = parsed.data;

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Product" WHERE id = ${productId} FOR UPDATE`;
      const product = await tx.product.findUnique({
        where: { id: productId },
        select: { id: true },
      });
      if (!product) {
        throw new NotFoundException('Canonical product not found');
      }

      const asset = await tx.mediaAsset.findUnique({
        where: { id: mediaAssetId },
        select: {
          id: true,
          purpose: true,
          intendedEntityId: true,
          lifecycleStatus: true,
          moderationStatus: true,
        },
      });
      if (!asset) {
        throw new NotFoundException('Media asset not found');
      }
      if (asset.purpose !== MediaPurpose.PRODUCT_IMAGE) {
        throw new BadRequestException('Only PRODUCT_IMAGE assets can be attached to canonical products');
      }
      if (asset.intendedEntityId && asset.intendedEntityId !== productId) {
        throw new BadRequestException('Media asset is bound to a different product');
      }
      this.assertAttachableState(asset);

      const existing = await tx.productMedia.findMany({
        where: { productId },
        orderBy: { sortOrder: 'asc' },
        select: { id: true, mediaAssetId: true, sortOrder: true, isPrimary: true },
      });
      if (existing.some((item) => item.mediaAssetId === mediaAssetId)) {
        throw new ConflictException('Media asset is already attached to this product');
      }
      if (existing.length >= MEDIA_MAX_COLLECTION_ITEMS) {
        throw new BadRequestException(
          `A product can have at most ${MEDIA_MAX_COLLECTION_ITEMS} media items`,
        );
      }

      const makePrimary = isPrimary === true || !existing.some((item) => item.isPrimary);
      if (makePrimary) {
        await tx.productMedia.updateMany({
          where: { productId, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      const nextSortOrder =
        existing.length === 0 ? 0 : Math.max(...existing.map((e) => e.sortOrder)) + 1;

      await tx.productMedia.create({
        data: {
          productId,
          mediaAssetId,
          sortOrder: nextSortOrder,
          isPrimary: makePrimary,
          altText: altText ?? null,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'PRODUCT_MEDIA_ATTACHED',
          entityType: 'Product',
          entityId: productId,
          after: { mediaAssetId, isPrimary: makePrimary, sortOrder: nextSortOrder },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
    });

    return this.listProductMedia(productId);
  }

  async reorderProductMedia(
    actorId: string,
    productId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<EntityMediaItem[]> {
    const parsed = ReorderEntityMediaSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid reorder payload');
    }
    const { mediaIds } = parsed.data;

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Product" WHERE id = ${productId} FOR UPDATE`;
      const existing = await tx.productMedia.findMany({
        where: { productId },
        orderBy: { sortOrder: 'asc' },
        select: { id: true, mediaAssetId: true },
      });
      if (existing.length === 0) {
        throw new NotFoundException('Product has no attached media');
      }
      this.assertExactIdSetMatch(
        existing.map((e) => e.mediaAssetId),
        mediaIds,
      );

      const byAssetId = new Map(existing.map((e) => [e.mediaAssetId, e.id]));
      // Two-phase update avoids unique (productId, sortOrder) collisions
      for (let i = 0; i < mediaIds.length; i++) {
        await tx.productMedia.update({
          where: { id: byAssetId.get(mediaIds[i])! },
          data: { sortOrder: -(i + 1) },
        });
      }
      for (let i = 0; i < mediaIds.length; i++) {
        await tx.productMedia.update({
          where: { id: byAssetId.get(mediaIds[i])! },
          data: { sortOrder: i },
        });
      }

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'PRODUCT_MEDIA_REORDERED',
          entityType: 'Product',
          entityId: productId,
          after: { mediaIds },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
    });

    return this.listProductMedia(productId);
  }

  async setPrimaryProductMedia(
    actorId: string,
    productId: string,
    mediaAssetId: string,
    meta: RequestMetadata = {},
  ): Promise<EntityMediaItem[]> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Product" WHERE id = ${productId} FOR UPDATE`;
      const target = await tx.productMedia.findUnique({
        where: { productId_mediaAssetId: { productId, mediaAssetId } },
        include: { mediaAsset: { select: { lifecycleStatus: true, moderationStatus: true } } },
      });
      if (!target) {
        throw new NotFoundException('Product media item not found');
      }
      this.assertAttachableState(target.mediaAsset);

      await tx.productMedia.updateMany({
        where: { productId, isPrimary: true },
        data: { isPrimary: false },
      });
      await tx.productMedia.update({
        where: { id: target.id },
        data: { isPrimary: true },
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'PRODUCT_PRIMARY_MEDIA_CHANGED',
          entityType: 'Product',
          entityId: productId,
          after: { mediaAssetId },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
    });

    return this.listProductMedia(productId);
  }

  async detachProductMedia(
    actorId: string,
    productId: string,
    mediaAssetId: string,
    meta: RequestMetadata = {},
  ): Promise<EntityMediaItem[]> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Product" WHERE id = ${productId} FOR UPDATE`;
      const target = await tx.productMedia.findUnique({
        where: { productId_mediaAssetId: { productId, mediaAssetId } },
        select: { id: true, isPrimary: true },
      });
      if (!target) {
        throw new NotFoundException('Product media item not found');
      }

      await tx.productMedia.delete({ where: { id: target.id } });

      if (target.isPrimary) {
        const replacement = await tx.productMedia.findFirst({
          where: {
            productId,
            mediaAsset: {
              lifecycleStatus: MediaLifecycleStatus.READY,
              moderationStatus: {
                notIn: [MediaModerationStatus.REJECTED, MediaModerationStatus.REMOVED],
              },
            },
          },
          orderBy: { sortOrder: 'asc' },
          select: { id: true },
        });
        if (replacement) {
          await tx.productMedia.update({
            where: { id: replacement.id },
            data: { isPrimary: true },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'PRODUCT_MEDIA_DETACHED',
          entityType: 'Product',
          entityId: productId,
          after: { mediaAssetId },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
    });

    return this.listProductMedia(productId);
  }

  async listProductMedia(productId: string): Promise<EntityMediaItem[]> {
    const rows = await this.prisma.productMedia.findMany({
      where: { productId },
      orderBy: { sortOrder: 'asc' },
      select: {
        id: true,
        sortOrder: true,
        isPrimary: true,
        altText: true,
        mediaAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
      },
    });
    return rows.map((row) => this.toEntityMediaItem(row));
  }

  // ---------------------------------------------------------------- Vendor Offer Media (VENDOR)
  async attachOfferMedia(
    userId: string,
    offerId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<EntityMediaItem[]> {
    const parsed = AttachEntityMediaSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid offer media attachment payload',
      );
    }

    const { mediaAssetId, isPrimary, altText } = parsed.data;
    const sellerProfile = await this.requireApprovedSeller(userId);

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "ProductOffer" WHERE id = ${offerId} FOR UPDATE`;
      const offer = await tx.productOffer.findFirst({
        where: { id: offerId, sellerProfileId: sellerProfile.id },
        select: { id: true },
      });
      if (!offer) {
        throw new NotFoundException('Product offer not found');
      }

      const asset = await tx.mediaAsset.findFirst({
        where: { id: mediaAssetId, sellerProfileId: sellerProfile.id },
        select: {
          id: true,
          purpose: true,
          intendedEntityId: true,
          lifecycleStatus: true,
          moderationStatus: true,
        },
      });
      if (!asset) {
        throw new NotFoundException('Media asset not found');
      }
      if (asset.purpose !== MediaPurpose.OFFER_IMAGE) {
        throw new BadRequestException('Only OFFER_IMAGE assets can be attached to offers');
      }
      if (asset.intendedEntityId && asset.intendedEntityId !== offerId) {
        throw new BadRequestException('Media asset is bound to a different offer');
      }
      this.assertAttachableState(asset);

      const existing = await tx.productOfferMedia.findMany({
        where: { offerId },
        orderBy: { sortOrder: 'asc' },
        select: { id: true, mediaAssetId: true, sortOrder: true, isPrimary: true },
      });
      if (existing.some((item) => item.mediaAssetId === mediaAssetId)) {
        throw new ConflictException('Media asset is already attached to this offer');
      }
      if (existing.length >= MEDIA_MAX_COLLECTION_ITEMS) {
        throw new BadRequestException(
          `An offer can have at most ${MEDIA_MAX_COLLECTION_ITEMS} media items`,
        );
      }

      const makePrimary = isPrimary === true || !existing.some((item) => item.isPrimary);
      if (makePrimary) {
        await tx.productOfferMedia.updateMany({
          where: { offerId, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      const nextSortOrder =
        existing.length === 0 ? 0 : Math.max(...existing.map((e) => e.sortOrder)) + 1;

      await tx.productOfferMedia.create({
        data: {
          offerId,
          mediaAssetId,
          sortOrder: nextSortOrder,
          isPrimary: makePrimary,
          altText: altText ?? null,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: userId,
          action: 'OFFER_MEDIA_ATTACHED',
          entityType: 'ProductOffer',
          entityId: offerId,
          after: { mediaAssetId, isPrimary: makePrimary, sortOrder: nextSortOrder },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
    });

    return this.listOfferMedia(offerId);
  }

  async reorderOfferMedia(
    userId: string,
    offerId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<EntityMediaItem[]> {
    const parsed = ReorderEntityMediaSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid reorder payload');
    }
    const { mediaIds } = parsed.data;
    const sellerProfile = await this.requireApprovedSeller(userId);

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "ProductOffer" WHERE id = ${offerId} FOR UPDATE`;
      const offer = await tx.productOffer.findFirst({
        where: { id: offerId, sellerProfileId: sellerProfile.id },
        select: { id: true },
      });
      if (!offer) {
        throw new NotFoundException('Product offer not found');
      }

      const existing = await tx.productOfferMedia.findMany({
        where: { offerId },
        orderBy: { sortOrder: 'asc' },
        select: { id: true, mediaAssetId: true },
      });
      if (existing.length === 0) {
        throw new NotFoundException('Offer has no attached media');
      }
      this.assertExactIdSetMatch(
        existing.map((e) => e.mediaAssetId),
        mediaIds,
      );

      const byAssetId = new Map(existing.map((e) => [e.mediaAssetId, e.id]));
      for (let i = 0; i < mediaIds.length; i++) {
        await tx.productOfferMedia.update({
          where: { id: byAssetId.get(mediaIds[i])! },
          data: { sortOrder: -(i + 1) },
        });
      }
      for (let i = 0; i < mediaIds.length; i++) {
        await tx.productOfferMedia.update({
          where: { id: byAssetId.get(mediaIds[i])! },
          data: { sortOrder: i },
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: userId,
          action: 'OFFER_MEDIA_REORDERED',
          entityType: 'ProductOffer',
          entityId: offerId,
          after: { mediaIds },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
    });

    return this.listOfferMedia(offerId);
  }

  async setPrimaryOfferMedia(
    userId: string,
    offerId: string,
    mediaAssetId: string,
    meta: RequestMetadata = {},
  ): Promise<EntityMediaItem[]> {
    const sellerProfile = await this.requireApprovedSeller(userId);

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "ProductOffer" WHERE id = ${offerId} FOR UPDATE`;
      const offer = await tx.productOffer.findFirst({
        where: { id: offerId, sellerProfileId: sellerProfile.id },
        select: { id: true },
      });
      if (!offer) {
        throw new NotFoundException('Product offer not found');
      }

      const target = await tx.productOfferMedia.findUnique({
        where: { offerId_mediaAssetId: { offerId, mediaAssetId } },
        include: { mediaAsset: { select: { lifecycleStatus: true, moderationStatus: true } } },
      });
      if (!target) {
        throw new NotFoundException('Offer media item not found');
      }
      this.assertAttachableState(target.mediaAsset);

      await tx.productOfferMedia.updateMany({
        where: { offerId, isPrimary: true },
        data: { isPrimary: false },
      });
      await tx.productOfferMedia.update({
        where: { id: target.id },
        data: { isPrimary: true },
      });

      await tx.auditLog.create({
        data: {
          actorId: userId,
          action: 'OFFER_PRIMARY_MEDIA_CHANGED',
          entityType: 'ProductOffer',
          entityId: offerId,
          after: { mediaAssetId },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
    });

    return this.listOfferMedia(offerId);
  }

  async detachOfferMedia(
    userId: string,
    offerId: string,
    mediaAssetId: string,
    meta: RequestMetadata = {},
  ): Promise<EntityMediaItem[]> {
    const sellerProfile = await this.requireApprovedSeller(userId);

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "ProductOffer" WHERE id = ${offerId} FOR UPDATE`;
      const offer = await tx.productOffer.findFirst({
        where: { id: offerId, sellerProfileId: sellerProfile.id },
        select: { id: true },
      });
      if (!offer) {
        throw new NotFoundException('Product offer not found');
      }

      const target = await tx.productOfferMedia.findUnique({
        where: { offerId_mediaAssetId: { offerId, mediaAssetId } },
        select: { id: true, isPrimary: true },
      });
      if (!target) {
        throw new NotFoundException('Offer media item not found');
      }

      await tx.productOfferMedia.delete({ where: { id: target.id } });

      if (target.isPrimary) {
        const replacement = await tx.productOfferMedia.findFirst({
          where: {
            offerId,
            mediaAsset: {
              lifecycleStatus: MediaLifecycleStatus.READY,
              moderationStatus: {
                notIn: [MediaModerationStatus.REJECTED, MediaModerationStatus.REMOVED],
              },
            },
          },
          orderBy: { sortOrder: 'asc' },
          select: { id: true },
        });
        if (replacement) {
          await tx.productOfferMedia.update({
            where: { id: replacement.id },
            data: { isPrimary: true },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          actorId: userId,
          action: 'OFFER_MEDIA_DETACHED',
          entityType: 'ProductOffer',
          entityId: offerId,
          after: { mediaAssetId },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
    });

    return this.listOfferMedia(offerId);
  }

  async listOfferMedia(offerId: string): Promise<EntityMediaItem[]> {
    const rows = await this.prisma.productOfferMedia.findMany({
      where: { offerId },
      orderBy: { sortOrder: 'asc' },
      select: {
        id: true,
        sortOrder: true,
        isPrimary: true,
        altText: true,
        mediaAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
      },
    });
    return rows.map((row) => this.toEntityMediaItem(row));
  }

  // ---------------------------------------------------------------- Shop Media (VENDOR)
  async attachShopLogo(
    userId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<{ logoMediaId: string; logoAssetId: string }> {
    return this.attachShopAsset(userId, 'LOGO', input, meta);
  }

  async detachShopLogo(userId: string, meta: RequestMetadata = {}): Promise<void> {
    return this.detachShopAsset(userId, 'LOGO', meta);
  }

  async attachShopBanner(
    userId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<{ bannerMediaId: string; bannerAssetId: string }> {
    return this.attachShopAsset(userId, 'BANNER', input, meta);
  }

  async detachShopBanner(userId: string, meta: RequestMetadata = {}): Promise<void> {
    return this.detachShopAsset(userId, 'BANNER', meta);
  }

  private async attachShopAsset<T extends 'LOGO' | 'BANNER'>(
    userId: string,
    slot: T,
    input: unknown,
    meta: RequestMetadata,
  ): Promise<
    T extends 'LOGO'
      ? { logoMediaId: string; logoAssetId: string }
      : { bannerMediaId: string; bannerAssetId: string }
  > {
    const parsed = AttachShopMediaSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid shop media payload',
      );
    }

    const expectedPurpose =
      slot === 'LOGO' ? MediaPurpose.SHOP_LOGO : MediaPurpose.SHOP_BANNER;
    const sellerProfile = await this.requireApprovedSeller(userId);

    const result = await this.prisma.$transaction(async (tx) => {
      const shop = await tx.shop.findUnique({
        where: { sellerProfileId: sellerProfile.id },
        select: { id: true },
      });
      if (!shop) {
        throw new NotFoundException('Shop not found');
      }

      const asset = await tx.mediaAsset.findFirst({
        where: { id: parsed.data.mediaAssetId, sellerProfileId: sellerProfile.id },
        select: {
          id: true,
          purpose: true,
          intendedEntityId: true,
          providerAssetId: true,
          lifecycleStatus: true,
          moderationStatus: true,
        },
      });
      if (!asset) {
        throw new NotFoundException('Media asset not found');
      }
      if (asset.purpose !== expectedPurpose) {
        throw new BadRequestException(
          `Only ${expectedPurpose} assets can be assigned to shop ${slot.toLowerCase()}`,
        );
      }
      if (asset.intendedEntityId && asset.intendedEntityId !== shop.id) {
        throw new BadRequestException('Media asset is bound to a different shop');
      }
      this.assertAttachableState(asset);

      const compatMediaId = asset.id;
      await tx.shop.update({
        where: { id: shop.id },
        data:
          slot === 'LOGO'
            ? { logoAssetId: asset.id, logoMediaId: compatMediaId }
            : { bannerAssetId: asset.id, bannerMediaId: compatMediaId },
      });

      await tx.auditLog.create({
        data: {
          actorId: userId,
          action: slot === 'LOGO' ? 'SHOP_LOGO_ATTACHED' : 'SHOP_BANNER_ATTACHED',
          entityType: 'Shop',
          entityId: shop.id,
          after: { mediaAssetId: asset.id },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return { id: asset.id, compatMediaId };
    });

    if (slot === 'LOGO') {
      return {
        logoMediaId: result.compatMediaId,
        logoAssetId: result.id,
      } as T extends 'LOGO'
        ? { logoMediaId: string; logoAssetId: string }
        : { bannerMediaId: string; bannerAssetId: string };
    }
    return {
      bannerMediaId: result.compatMediaId,
      bannerAssetId: result.id,
    } as T extends 'LOGO'
      ? { logoMediaId: string; logoAssetId: string }
      : { bannerMediaId: string; bannerAssetId: string };
  }

  private async detachShopAsset(
    userId: string,
    slot: 'LOGO' | 'BANNER',
    meta: RequestMetadata,
  ): Promise<void> {
    const sellerProfile = await this.requireApprovedSeller(userId);
    await this.prisma.$transaction(async (tx) => {
      const shop = await tx.shop.findUnique({
        where: { sellerProfileId: sellerProfile.id },
        select: { id: true, logoAssetId: true, bannerAssetId: true },
      });
      if (!shop) {
        throw new NotFoundException('Shop not found');
      }

      await tx.shop.update({
        where: { id: shop.id },
        data:
          slot === 'LOGO'
            ? { logoAssetId: null, logoMediaId: null }
            : { bannerAssetId: null, bannerMediaId: null },
      });

      await tx.auditLog.create({
        data: {
          actorId: userId,
          action: slot === 'LOGO' ? 'SHOP_LOGO_DETACHED' : 'SHOP_BANNER_DETACHED',
          entityType: 'Shop',
          entityId: shop.id,
          before: {
            mediaAssetId: slot === 'LOGO' ? shop.logoAssetId : shop.bannerAssetId,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
    });
  }

  // ---------------------------------------------------------------- helpers
  private async requireApprovedSeller(userId: string): Promise<{ id: string }> {
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { userId },
      select: { id: true, status: true },
    });
    if (!seller || seller.status !== SellerStatus.APPROVED) {
      throw new ForbiddenException('Approved seller profile required');
    }
    return { id: seller.id };
  }

  private assertAttachableState(asset: {
    lifecycleStatus: MediaLifecycleStatus;
    moderationStatus: MediaModerationStatus;
  }): void {
    if (asset.lifecycleStatus !== MediaLifecycleStatus.READY) {
      throw new BadRequestException(
        `Media asset must be READY before attachment (current: ${asset.lifecycleStatus})`,
      );
    }
    if (
      asset.moderationStatus === MediaModerationStatus.REJECTED ||
      asset.moderationStatus === MediaModerationStatus.REMOVED
    ) {
      throw new BadRequestException(
        `Media asset with moderation status ${asset.moderationStatus} cannot be attached`,
      );
    }
  }

  private assertExactIdSetMatch(existingIds: string[], requestedIds: string[]): void {
    const existingSet = new Set(existingIds);
    const requestedSet = new Set(requestedIds);
    if (
      existingSet.size !== requestedSet.size ||
      existingIds.some((id) => !requestedSet.has(id))
    ) {
      throw new BadRequestException(
        'Reorder payload must contain the exact set of attached media IDs',
      );
    }
  }
}
