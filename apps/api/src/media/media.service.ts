import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  BrandStatus,
  CategoryStatus,
  MediaLifecycleStatus,
  MediaModerationStatus,
  MediaPurpose,
  MediaResourceType,
  Prisma,
  ProductStatus,
  SellerStatus,
  ShopStatus,
  UserStatus,
} from '@prisma/client';
import {
  AdminListMediaQuerySchema,
  AdminMediaAssetResponse,
  AdminMediaCleanupRequestSchema,
  AdminMediaListResponse,
  AdminMediaModerationReasonSchema,
  AdminMediaOptionalReasonSchema,
  AllowedImageMimeType,
  ConfirmMediaUploadSchema,
  MediaAssetResponse,
  MediaCleanupResponse,
  MediaDeleteResponse,
  MediaListResponse,
  OwnListMediaQuerySchema,
  RequestUploadAuthorizationSchema,
  UploadAuthorizationResponse,
} from '@revendo/contracts';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { RequestMetadata } from '../auth/auth.service';
import type { AuthenticatedContext } from '../auth/session.service';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { ACTIVE_PUBLIC_OFFER_WHERE } from '../offers/offers.visibility';
import {
  MEDIA_STORAGE_PROVIDER,
  MediaStorageProviderAdapter,
} from './media-storage.types';
import {
  isAllowedImageMimeType,
  mimeTypeToExtension,
  sanitizeOriginalFilename,
} from './media-validation';

const MEDIA_ASSET_SELECT = {
  id: true,
  ownerUserId: true,
  sellerProfileId: true,
  purpose: true,
  intendedEntityId: true,
  storageProvider: true,
  providerAssetId: true,
  resourceType: true,
  mimeType: true,
  fileExtension: true,
  fileSizeBytes: true,
  width: true,
  height: true,
  checksumSha256: true,
  altText: true,
  originalFilename: true,
  lifecycleStatus: true,
  moderationStatus: true,
  moderationReason: true,
  moderatedByUserId: true,
  moderatedAt: true,
  uploadTokenHash: true,
  uploadExpiresAt: true,
  uploadConsumedAt: true,
  uploadedAt: true,
  verifiedAt: true,
  failureReason: true,
  deleteRequestedAt: true,
  deletedAt: true,
  deleteAttempts: true,
  lastDeleteError: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.MediaAssetSelect;

type MediaAssetRecord = Prisma.MediaAssetGetPayload<{ select: typeof MEDIA_ASSET_SELECT }>;

const ADMIN_MEDIA_ASSET_SELECT = {
  ...MEDIA_ASSET_SELECT,
  _count: {
    select: {
      productAttachments: true,
      offerAttachments: true,
      shopLogos: true,
      shopBanners: true,
    },
  },
} satisfies Prisma.MediaAssetSelect;

type AdminMediaAssetRecord = Prisma.MediaAssetGetPayload<{
  select: typeof ADMIN_MEDIA_ASSET_SELECT;
}>;

@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_ENV) private readonly env: AppEnv,
    @Inject(MEDIA_STORAGE_PROVIDER)
    private readonly storageProvider: MediaStorageProviderAdapter,
  ) {}

  async requestUploadAuthorization(
    auth: AuthenticatedContext,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<UploadAuthorizationResponse> {
    const parsed = RequestUploadAuthorizationSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid upload authorization request',
      );
    }

    if (!this.storageProvider.isConfigured()) {
      throw new ServiceUnavailableException('Media storage provider is not configured');
    }

    const data = parsed.data;
    if (data.fileSizeBytes > this.env.MEDIA_MAX_FILE_SIZE_BYTES) {
      throw new BadRequestException(
        `File size exceeds maximum limit of ${this.env.MEDIA_MAX_FILE_SIZE_BYTES} bytes`,
      );
    }

    const { sellerProfileId, intendedEntityId } = await this.validateUploadPurposeAndOwnership(
      auth,
      data.purpose,
      data.intendedEntityId ?? null,
    );

    const mediaId = `med_${randomBytes(10).toString('hex')}`;
    const uploadToken = randomBytes(32).toString('hex');
    const uploadTokenHash = hashUploadToken(uploadToken);
    const expiresAt = new Date(Date.now() + this.env.MEDIA_UPLOAD_TTL_SECONDS * 1000);
    const fileExtension = mimeTypeToExtension(data.mimeType);
    const safeFilename = sanitizeOriginalFilename(data.originalFilename);
    const providerAssetId = `${data.purpose.toLowerCase()}/${mediaId}`;

    const uploadInstruction = await this.storageProvider.createUploadAuthorization({
      mediaId,
      purpose: data.purpose,
      providerAssetId,
      mimeType: data.mimeType,
      fileSizeBytes: data.fileSizeBytes,
      uploadToken,
      expiresAt,
    });

    const created = await this.prisma.$transaction(async (tx) => {
      const asset = await tx.mediaAsset.create({
        data: {
          id: mediaId,
          ownerUserId: auth.user.id,
          sellerProfileId,
          purpose: data.purpose,
          intendedEntityId,
          storageProvider: this.storageProvider.providerType,
          providerAssetId,
          resourceType: MediaResourceType.IMAGE,
          mimeType: data.mimeType,
          fileExtension,
          fileSizeBytes: data.fileSizeBytes,
          altText: data.altText ?? null,
          originalFilename: safeFilename,
          lifecycleStatus: MediaLifecycleStatus.PENDING_UPLOAD,
          moderationStatus: MediaModerationStatus.PENDING_REVIEW,
          uploadTokenHash,
          uploadExpiresAt: expiresAt,
        },
        select: MEDIA_ASSET_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId: auth.user.id,
          action: 'MEDIA_UPLOAD_AUTHORIZED',
          entityType: 'MediaAsset',
          entityId: asset.id,
          after: {
            purpose: asset.purpose,
            intendedEntityId: asset.intendedEntityId,
            storageProvider: asset.storageProvider,
            mimeType: asset.mimeType,
            fileSizeBytes: asset.fileSizeBytes,
            lifecycleStatus: asset.lifecycleStatus,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return asset;
    });

    return {
      media: this.toMediaAssetResponse(created),
      upload: {
        method: uploadInstruction.method,
        url: uploadInstruction.url,
        expiresAt: uploadInstruction.expiresAt.toISOString(),
        ...(uploadInstruction.headers ? { headers: uploadInstruction.headers } : {}),
        ...(uploadInstruction.fields ? { fields: uploadInstruction.fields } : {}),
      },
    };
  }

  async uploadLocalContent(
    auth: AuthenticatedContext,
    mediaId: string,
    uploadToken: string | undefined,
    rawBody: Buffer,
    meta: RequestMetadata = {},
  ): Promise<MediaAssetResponse> {
    if (!this.storageProvider.storeUploadedContent) {
      throw new BadRequestException('Direct content upload is not supported for this provider');
    }
    if (!uploadToken || uploadToken.trim().length < 16) {
      throw new ForbiddenException('Valid upload authorization token is required');
    }
    if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
      throw new BadRequestException('Empty upload payload');
    }
    if (rawBody.length > this.env.MEDIA_MAX_FILE_SIZE_BYTES) {
      throw new BadRequestException(
        `File size exceeds maximum limit of ${this.env.MEDIA_MAX_FILE_SIZE_BYTES} bytes`,
      );
    }

    const existing = await this.prisma.mediaAsset.findFirst({
      where: { id: mediaId, ownerUserId: auth.user.id },
      select: MEDIA_ASSET_SELECT,
    });
    if (!existing) {
      throw new NotFoundException('Media asset not found');
    }
    if (!existing.uploadTokenHash || !verifyUploadTokenHash(uploadToken, existing.uploadTokenHash)) {
      throw new ForbiddenException('Invalid upload authorization token');
    }
    if (existing.uploadConsumedAt || existing.lifecycleStatus !== MediaLifecycleStatus.PENDING_UPLOAD) {
      throw new ConflictException('Upload authorization has already been consumed');
    }
    const now = new Date();
    if (!existing.uploadExpiresAt || existing.uploadExpiresAt <= now) {
      throw new BadRequestException('Upload authorization has expired');
    }
    if (!existing.providerAssetId) {
      throw new BadRequestException('Media asset is missing storage reference');
    }

    const claimed = await this.prisma.mediaAsset.updateMany({
      where: {
        id: mediaId,
        ownerUserId: auth.user.id,
        lifecycleStatus: MediaLifecycleStatus.PENDING_UPLOAD,
        uploadConsumedAt: null,
        uploadExpiresAt: { gt: now },
      },
      data: {
        uploadConsumedAt: now,
        uploadedAt: now,
        lifecycleStatus: MediaLifecycleStatus.UPLOADED,
      },
    });
    if (claimed.count !== 1) {
      throw new ConflictException('Upload authorization is no longer valid');
    }

    await this.storageProvider.storeUploadedContent(existing.providerAssetId, rawBody);

    const updated = await this.prisma.$transaction(async (tx) => {
      const asset = await tx.mediaAsset.findUniqueOrThrow({
        where: { id: mediaId },
        select: MEDIA_ASSET_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId: auth.user.id,
          action: 'MEDIA_CONTENT_UPLOADED',
          entityType: 'MediaAsset',
          entityId: asset.id,
          after: {
            lifecycleStatus: asset.lifecycleStatus,
            receivedBytes: rawBody.length,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return asset;
    });

    return this.toMediaAssetResponse(updated);
  }

  async confirmUpload(
    auth: AuthenticatedContext,
    mediaId: string,
    input: unknown = {},
    meta: RequestMetadata = {},
  ): Promise<MediaAssetResponse> {
    const parsed = ConfirmMediaUploadSchema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid upload confirmation payload',
      );
    }

    const existing = await this.prisma.mediaAsset.findUnique({
      where: { id: mediaId },
      select: MEDIA_ASSET_SELECT,
    });
    if (!existing) {
      throw new NotFoundException('Media asset not found');
    }

    this.assertCanManageAsset(auth, existing);

    if (
      existing.lifecycleStatus !== MediaLifecycleStatus.PENDING_UPLOAD &&
      existing.lifecycleStatus !== MediaLifecycleStatus.UPLOADED
    ) {
      throw new ConflictException(
        `Media asset in ${existing.lifecycleStatus} state cannot be confirmed`,
      );
    }

    const now = new Date();
    if (
      existing.lifecycleStatus === MediaLifecycleStatus.PENDING_UPLOAD &&
      existing.uploadExpiresAt &&
      existing.uploadExpiresAt <= now
    ) {
      await this.prisma.mediaAsset.update({
        where: { id: existing.id },
        data: {
          lifecycleStatus: MediaLifecycleStatus.FAILED,
          failureReason: 'Upload authorization expired before upload completion',
        },
      });
      throw new BadRequestException('Upload authorization has expired');
    }

    if (!existing.providerAssetId || !isAllowedImageMimeType(existing.mimeType)) {
      throw new BadRequestException('Media asset has invalid storage or MIME metadata');
    }

    const verification = await this.storageProvider.verifyUploadedAsset({
      mediaId: existing.id,
      providerAssetId: existing.providerAssetId,
      declaredMimeType: existing.mimeType,
      maxFileSizeBytes: this.env.MEDIA_MAX_FILE_SIZE_BYTES,
    });

    if (!verification.verified) {
      await this.prisma.$transaction(async (tx) => {
        await tx.mediaAsset.update({
          where: { id: existing.id },
          data: {
            lifecycleStatus: MediaLifecycleStatus.FAILED,
            failureReason: verification.reason.slice(0, 500),
            uploadConsumedAt: existing.uploadConsumedAt ?? now,
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: auth.user.id,
            action: 'MEDIA_UPLOAD_FAILED',
            entityType: 'MediaAsset',
            entityId: existing.id,
            after: {
              lifecycleStatus: MediaLifecycleStatus.FAILED,
              reason: verification.reason.slice(0, 500),
            },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });
      });
      throw new BadRequestException(verification.reason);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const asset = await tx.mediaAsset.update({
        where: { id: existing.id },
        data: {
          mimeType: verification.mimeType,
          fileExtension: verification.fileExtension,
          fileSizeBytes: verification.fileSizeBytes,
          width: verification.width,
          height: verification.height,
          checksumSha256: verification.checksumSha256,
          altText:
            parsed.data.altText !== undefined ? parsed.data.altText : existing.altText,
          lifecycleStatus: MediaLifecycleStatus.READY,
          uploadedAt: existing.uploadedAt ?? now,
          uploadConsumedAt: existing.uploadConsumedAt ?? now,
          verifiedAt: now,
          providerMetadata: (verification.providerMetadata ?? undefined) as
            | Prisma.InputJsonValue
            | undefined,
          failureReason: null,
        },
        select: MEDIA_ASSET_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId: auth.user.id,
          action: 'MEDIA_UPLOAD_VERIFIED',
          entityType: 'MediaAsset',
          entityId: asset.id,
          after: {
            lifecycleStatus: asset.lifecycleStatus,
            mimeType: asset.mimeType,
            fileSizeBytes: asset.fileSizeBytes,
            width: asset.width,
            height: asset.height,
            checksumSha256: asset.checksumSha256,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return asset;
    });

    return this.toMediaAssetResponse(updated);
  }

  async listMediaOwn(
    auth: AuthenticatedContext,
    query: unknown,
  ): Promise<MediaListResponse> {
    const parsed = OwnListMediaQuerySchema.safeParse(query ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid media query');
    }

    const { page, pageSize, purpose, lifecycleStatus, moderationStatus } = parsed.data;
    const where: Prisma.MediaAssetWhereInput = {
      ownerUserId: auth.user.id,
      ...(purpose ? { purpose } : {}),
      ...(lifecycleStatus ? { lifecycleStatus } : { lifecycleStatus: { not: 'DELETED' } }),
      ...(moderationStatus ? { moderationStatus } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.mediaAsset.findMany({
        where,
        select: MEDIA_ASSET_SELECT,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.mediaAsset.count({ where }),
    ]);

    return {
      data: rows.map((row) => this.toMediaAssetResponse(row)),
      page,
      pageSize,
      total,
    };
  }

  async getMediaAssetOwn(
    auth: AuthenticatedContext,
    mediaId: string,
  ): Promise<MediaAssetResponse> {
    const asset = await this.prisma.mediaAsset.findUnique({
      where: { id: mediaId },
      select: MEDIA_ASSET_SELECT,
    });
    if (!asset) {
      throw new NotFoundException('Media asset not found');
    }
    if (
      asset.ownerUserId !== auth.user.id &&
      !auth.user.capabilities.includes('ADMIN')
    ) {
      throw new NotFoundException('Media asset not found');
    }
    return this.toMediaAssetResponse(asset);
  }

  async deleteMediaAsset(
    auth: AuthenticatedContext,
    mediaId: string,
    meta: RequestMetadata = {},
  ): Promise<MediaDeleteResponse> {
    const existing = await this.prisma.mediaAsset.findUnique({
      where: { id: mediaId },
      select: ADMIN_MEDIA_ASSET_SELECT,
    });
    if (!existing) {
      throw new NotFoundException('Media asset not found');
    }

    this.assertCanManageAsset(auth, existing);

    if (existing.lifecycleStatus === MediaLifecycleStatus.DELETED) {
      return {
        id: existing.id,
        lifecycleStatus: MediaLifecycleStatus.DELETED,
        deletedAt: existing.deletedAt ? existing.deletedAt.toISOString() : null,
        retryPending: false,
      };
    }

    const totalRefs =
      existing._count.productAttachments +
      existing._count.offerAttachments +
      existing._count.shopLogos +
      existing._count.shopBanners;
    if (totalRefs > 0) {
      throw new ConflictException(
        'Cannot delete media asset while it is still attached to active entities',
      );
    }

    const now = new Date();
    await this.prisma.mediaAsset.update({
      where: { id: existing.id },
      data: {
        lifecycleStatus: MediaLifecycleStatus.DELETE_PENDING,
        deleteRequestedAt: existing.deleteRequestedAt ?? now,
      },
    });

    if (!existing.providerAssetId) {
      const deleted = await this.prisma.$transaction(async (tx) => {
        const asset = await tx.mediaAsset.update({
          where: { id: existing.id },
          data: {
            lifecycleStatus: MediaLifecycleStatus.DELETED,
            deletedAt: now,
            lastDeleteError: null,
          },
          select: MEDIA_ASSET_SELECT,
        });
        await tx.auditLog.create({
          data: {
            actorId: auth.user.id,
            action: 'MEDIA_DELETED',
            entityType: 'MediaAsset',
            entityId: asset.id,
            after: { lifecycleStatus: MediaLifecycleStatus.DELETED },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });
        return asset;
      });
      return {
        id: deleted.id,
        lifecycleStatus: deleted.lifecycleStatus,
        deletedAt: deleted.deletedAt ? deleted.deletedAt.toISOString() : null,
        retryPending: false,
      };
    }

    const deleteResult = await this.storageProvider.deleteAsset(existing.providerAssetId);
    if (deleteResult.deleted) {
      const deleted = await this.prisma.$transaction(async (tx) => {
        const asset = await tx.mediaAsset.update({
          where: { id: existing.id },
          data: {
            lifecycleStatus: MediaLifecycleStatus.DELETED,
            deletedAt: now,
            lastDeleteError: null,
          },
          select: MEDIA_ASSET_SELECT,
        });
        await tx.auditLog.create({
          data: {
            actorId: auth.user.id,
            action: 'MEDIA_DELETED',
            entityType: 'MediaAsset',
            entityId: asset.id,
            after: {
              lifecycleStatus: MediaLifecycleStatus.DELETED,
              alreadyMissing: Boolean(deleteResult.alreadyMissing),
            },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });
        return asset;
      });
      return {
        id: deleted.id,
        lifecycleStatus: deleted.lifecycleStatus,
        deletedAt: deleted.deletedAt ? deleted.deletedAt.toISOString() : null,
        retryPending: false,
      };
    }

    const pending = await this.prisma.$transaction(async (tx) => {
      const asset = await tx.mediaAsset.update({
        where: { id: existing.id },
        data: {
          lifecycleStatus: MediaLifecycleStatus.DELETE_PENDING,
          deleteAttempts: { increment: 1 },
          lastDeleteError: (deleteResult.error ?? 'Storage deletion failed').slice(0, 500),
        },
        select: MEDIA_ASSET_SELECT,
      });
      await tx.auditLog.create({
        data: {
          actorId: auth.user.id,
          action: 'MEDIA_DELETE_RETRY_NEEDED',
          entityType: 'MediaAsset',
          entityId: asset.id,
          after: {
            lifecycleStatus: MediaLifecycleStatus.DELETE_PENDING,
            deleteAttempts: asset.deleteAttempts,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
      return asset;
    });

    return {
      id: pending.id,
      lifecycleStatus: pending.lifecycleStatus,
      deletedAt: null,
      retryPending: true,
    };
  }

  // ---------------------------------------------------------------- admin moderation & cleanup
  async listMediaAdmin(query: unknown): Promise<AdminMediaListResponse> {
    const parsed = AdminListMediaQuerySchema.safeParse(query ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid media query');
    }

    const { page, pageSize, purpose, lifecycleStatus, moderationStatus, ownerUserId, sellerProfileId } =
      parsed.data;

    const where: Prisma.MediaAssetWhereInput = {
      ...(purpose ? { purpose } : {}),
      ...(lifecycleStatus ? { lifecycleStatus } : {}),
      ...(moderationStatus ? { moderationStatus } : {}),
      ...(ownerUserId ? { ownerUserId } : {}),
      ...(sellerProfileId ? { sellerProfileId } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.mediaAsset.findMany({
        where,
        select: ADMIN_MEDIA_ASSET_SELECT,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.mediaAsset.count({ where }),
    ]);

    return {
      data: rows.map((row) => this.toAdminMediaAssetResponse(row)),
      page,
      pageSize,
      total,
    };
  }

  async getMediaAdmin(mediaId: string): Promise<AdminMediaAssetResponse> {
    const asset = await this.prisma.mediaAsset.findUnique({
      where: { id: mediaId },
      select: ADMIN_MEDIA_ASSET_SELECT,
    });
    if (!asset) {
      throw new NotFoundException('Media asset not found');
    }
    return this.toAdminMediaAssetResponse(asset);
  }

  async approveMediaAdmin(
    actorId: string,
    mediaId: string,
    input: unknown = {},
    meta: RequestMetadata = {},
  ): Promise<AdminMediaAssetResponse> {
    const parsed = AdminMediaOptionalReasonSchema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid moderation payload');
    }

    const existing = await this.prisma.mediaAsset.findUnique({
      where: { id: mediaId },
      select: ADMIN_MEDIA_ASSET_SELECT,
    });
    if (!existing) {
      throw new NotFoundException('Media asset not found');
    }
    if (existing.lifecycleStatus !== MediaLifecycleStatus.READY) {
      throw new ConflictException(
        `Only READY media can be approved (current status: ${existing.lifecycleStatus})`,
      );
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const asset = await tx.mediaAsset.update({
        where: { id: existing.id },
        data: {
          moderationStatus: MediaModerationStatus.APPROVED,
          moderationReason: parsed.data.reason ?? null,
          moderatedByUserId: actorId,
          moderatedAt: now,
        },
        select: ADMIN_MEDIA_ASSET_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'MEDIA_APPROVED',
          entityType: 'MediaAsset',
          entityId: asset.id,
          before: { moderationStatus: existing.moderationStatus },
          after: {
            moderationStatus: asset.moderationStatus,
            reason: asset.moderationReason,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return asset;
    });

    return this.toAdminMediaAssetResponse(updated);
  }

  async rejectMediaAdmin(
    actorId: string,
    mediaId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<AdminMediaAssetResponse> {
    const parsed = AdminMediaModerationReasonSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Rejection reason is required',
      );
    }

    return this.moderateNegativeAdmin(
      actorId,
      mediaId,
      MediaModerationStatus.REJECTED,
      MediaLifecycleStatus.REJECTED,
      parsed.data.reason,
      'MEDIA_REJECTED',
      meta,
    );
  }

  async removeMediaAdmin(
    actorId: string,
    mediaId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<AdminMediaAssetResponse> {
    const parsed = AdminMediaModerationReasonSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Removal reason is required',
      );
    }

    return this.moderateNegativeAdmin(
      actorId,
      mediaId,
      MediaModerationStatus.REMOVED,
      MediaLifecycleStatus.REJECTED,
      parsed.data.reason,
      'MEDIA_REMOVED',
      meta,
    );
  }

  async cleanupOrphanedMediaAdmin(
    actorId: string,
    input: unknown = {},
    meta: RequestMetadata = {},
  ): Promise<MediaCleanupResponse> {
    const parsed = AdminMediaCleanupRequestSchema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid cleanup request');
    }

    const { limit, dryRun } = parsed.data;
    const now = new Date();

    const orphanFilter: Prisma.MediaAssetWhereInput = {
      productAttachments: { none: {} },
      offerAttachments: { none: {} },
      shopLogos: { none: {} },
      shopBanners: { none: {} },
    };

    const expiredPending = await this.prisma.mediaAsset.findMany({
      where: {
        ...orphanFilter,
        lifecycleStatus: MediaLifecycleStatus.PENDING_UPLOAD,
        uploadExpiresAt: { lt: now },
      },
      select: MEDIA_ASSET_SELECT,
      take: limit,
      orderBy: { createdAt: 'asc' },
    });

    const deletePending = await this.prisma.mediaAsset.findMany({
      where: {
        ...orphanFilter,
        lifecycleStatus: MediaLifecycleStatus.DELETE_PENDING,
      },
      select: MEDIA_ASSET_SELECT,
      take: limit,
      orderBy: { deleteRequestedAt: 'asc' },
    });

    if (dryRun) {
      return {
        dryRun: true,
        expiredPendingCleaned: expiredPending.length,
        deletePendingRetried: deletePending.length,
        deletedCount: 0,
        failedCount: 0,
      };
    }

    let expiredPendingCleaned = 0;
    let deletedCount = 0;
    let failedCount = 0;

    for (const asset of expiredPending) {
      await this.prisma.mediaAsset.update({
        where: { id: asset.id },
        data: {
          lifecycleStatus: MediaLifecycleStatus.FAILED,
          failureReason: 'Expired unconfirmed upload cleaned up',
        },
      });
      expiredPendingCleaned++;
    }

    for (const asset of deletePending) {
      if (!asset.providerAssetId) {
        await this.prisma.mediaAsset.update({
          where: { id: asset.id },
          data: { lifecycleStatus: MediaLifecycleStatus.DELETED, deletedAt: now },
        });
        deletedCount++;
        continue;
      }

      const res = await this.storageProvider.deleteAsset(asset.providerAssetId);
      if (res.deleted) {
        await this.prisma.mediaAsset.update({
          where: { id: asset.id },
          data: {
            lifecycleStatus: MediaLifecycleStatus.DELETED,
            deletedAt: now,
            lastDeleteError: null,
          },
        });
        deletedCount++;
      } else {
        await this.prisma.mediaAsset.update({
          where: { id: asset.id },
          data: {
            deleteAttempts: { increment: 1 },
            lastDeleteError: (res.error ?? 'Cleanup delete failed').slice(0, 500),
          },
        });
        failedCount++;
      }
    }

    await this.prisma.auditLog.create({
      data: {
        actorId,
        action: 'MEDIA_CLEANUP_EXECUTED',
        entityType: 'MediaAsset',
        entityId: 'batch',
        after: {
          dryRun,
          expiredPendingCleaned,
          deletePendingRetried: deletePending.length,
          deletedCount,
          failedCount,
        },
        ip: meta.ip ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });

    return {
      dryRun: false,
      expiredPendingCleaned,
      deletePendingRetried: deletePending.length,
      deletedCount,
      failedCount,
    };
  }

  // ---------------------------------------------------------------- public delivery
  async getPublicMediaContent(
    mediaId: string,
  ): Promise<{ buffer: Buffer; mimeType: AllowedImageMimeType }> {
    const asset = await this.prisma.mediaAsset.findFirst({
      where: {
        id: mediaId,
        lifecycleStatus: MediaLifecycleStatus.READY,
        moderationStatus: MediaModerationStatus.APPROVED,
        OR: [
          {
            productAttachments: {
              some: {
                product: {
                  status: ProductStatus.ACTIVE,
                  brand: { status: BrandStatus.ACTIVE },
                  category: { status: CategoryStatus.ACTIVE },
                },
              },
            },
          },
          {
            offerAttachments: {
              some: { offer: ACTIVE_PUBLIC_OFFER_WHERE },
            },
          },
          {
            shopLogos: {
              some: {
                status: ShopStatus.ACTIVE,
                sellerProfile: {
                  status: SellerStatus.APPROVED,
                  user: { status: UserStatus.ACTIVE },
                },
              },
            },
          },
          {
            shopBanners: {
              some: {
                status: ShopStatus.ACTIVE,
                sellerProfile: {
                  status: SellerStatus.APPROVED,
                  user: { status: UserStatus.ACTIVE },
                },
              },
            },
          },
        ],
      },
      select: MEDIA_ASSET_SELECT,
    });

    if (!asset || !asset.providerAssetId || !isAllowedImageMimeType(asset.mimeType)) {
      throw new NotFoundException('Media not found');
    }
    if (!this.storageProvider.readUploadedContent) {
      throw new NotFoundException('Media content endpoint is not active for this storage provider');
    }

    const buffer = await this.storageProvider.readUploadedContent(asset.providerAssetId);
    if (!buffer) {
      throw new NotFoundException('Media not found');
    }

    return { buffer, mimeType: asset.mimeType };
  }

  getPublicDeliveryUrl(asset: {
    id: string;
    providerAssetId: string | null;
    fileExtension: string;
  }): string | null {
    return this.storageProvider.getPublicDeliveryUrl({
      mediaId: asset.id,
      providerAssetId: asset.providerAssetId,
      fileExtension: asset.fileExtension,
    });
  }

  // ---------------------------------------------------------------- helpers
  private async moderateNegativeAdmin(
    actorId: string,
    mediaId: string,
    moderationStatus: MediaModerationStatus,
    lifecycleStatus: MediaLifecycleStatus,
    reason: string,
    auditAction: string,
    meta: RequestMetadata,
  ): Promise<AdminMediaAssetResponse> {
    const existing = await this.prisma.mediaAsset.findUnique({
      where: { id: mediaId },
      select: ADMIN_MEDIA_ASSET_SELECT,
    });
    if (!existing) {
      throw new NotFoundException('Media asset not found');
    }
    if (existing.lifecycleStatus === MediaLifecycleStatus.DELETED) {
      throw new ConflictException('Deleted media cannot be moderated');
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const asset = await tx.mediaAsset.update({
        where: { id: existing.id },
        data: {
          moderationStatus,
          lifecycleStatus,
          moderationReason: reason,
          moderatedByUserId: actorId,
          moderatedAt: now,
        },
        select: ADMIN_MEDIA_ASSET_SELECT,
      });

      // Reassign primary image if this rejected/removed asset was primary on any product or offer
      await this.demotePrimaryForModeratedAsset(tx, existing.id);

      await tx.auditLog.create({
        data: {
          actorId,
          action: auditAction,
          entityType: 'MediaAsset',
          entityId: asset.id,
          before: {
            moderationStatus: existing.moderationStatus,
            lifecycleStatus: existing.lifecycleStatus,
          },
          after: {
            moderationStatus: asset.moderationStatus,
            lifecycleStatus: asset.lifecycleStatus,
            reason: asset.moderationReason,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return asset;
    });

    return this.toAdminMediaAssetResponse(updated);
  }

  private async demotePrimaryForModeratedAsset(
    tx: Prisma.TransactionClient,
    mediaAssetId: string,
  ): Promise<void> {
    const productPrimaries = await tx.productMedia.findMany({
      where: { mediaAssetId, isPrimary: true },
      select: { id: true, productId: true },
    });
    for (const pm of productPrimaries) {
      await tx.productMedia.update({
        where: { id: pm.id },
        data: { isPrimary: false },
      });
      const replacement = await tx.productMedia.findFirst({
        where: {
          productId: pm.productId,
          mediaAssetId: { not: mediaAssetId },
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

    const offerPrimaries = await tx.productOfferMedia.findMany({
      where: { mediaAssetId, isPrimary: true },
      select: { id: true, offerId: true },
    });
    for (const om of offerPrimaries) {
      await tx.productOfferMedia.update({
        where: { id: om.id },
        data: { isPrimary: false },
      });
      const replacement = await tx.productOfferMedia.findFirst({
        where: {
          offerId: om.offerId,
          mediaAssetId: { not: mediaAssetId },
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
  }

  private async validateUploadPurposeAndOwnership(
    auth: AuthenticatedContext,
    purpose: MediaPurpose,
    intendedEntityId: string | null,
  ): Promise<{ sellerProfileId: string | null; intendedEntityId: string | null }> {
    if (purpose === MediaPurpose.PRODUCT_IMAGE) {
      if (!auth.user.capabilities.includes('ADMIN')) {
        throw new ForbiddenException('Only administrators may upload canonical product media');
      }
      if (intendedEntityId) {
        const product = await this.prisma.product.findUnique({
          where: { id: intendedEntityId },
          select: { id: true },
        });
        if (!product) {
          throw new NotFoundException('Target canonical product not found');
        }
      }
      return { sellerProfileId: null, intendedEntityId };
    }

    if (!auth.user.capabilities.includes('VENDOR')) {
      throw new ForbiddenException('Vendor capability required for this media purpose');
    }

    const sellerProfile = await this.prisma.sellerProfile.findUnique({
      where: { userId: auth.user.id },
      select: { id: true, status: true },
    });
    if (!sellerProfile || sellerProfile.status !== SellerStatus.APPROVED) {
      throw new ForbiddenException('Approved seller profile required to upload vendor media');
    }

    if (intendedEntityId) {
      if (purpose === MediaPurpose.OFFER_IMAGE) {
        const offer = await this.prisma.productOffer.findFirst({
          where: { id: intendedEntityId, sellerProfileId: sellerProfile.id },
          select: { id: true },
        });
        if (!offer) {
          throw new NotFoundException('Target offer not found');
        }
      } else {
        const shop = await this.prisma.shop.findFirst({
          where: { id: intendedEntityId, sellerProfileId: sellerProfile.id },
          select: { id: true },
        });
        if (!shop) {
          throw new NotFoundException('Target shop not found');
        }
      }
    }

    return { sellerProfileId: sellerProfile.id, intendedEntityId };
  }

  private assertCanManageAsset(auth: AuthenticatedContext, asset: MediaAssetRecord): void {
    const isAdmin = auth.user.capabilities.includes('ADMIN');
    if (asset.purpose === MediaPurpose.PRODUCT_IMAGE) {
      if (!isAdmin) {
        throw new ForbiddenException('Only administrators may manage canonical product media');
      }
      return;
    }
    if (asset.ownerUserId !== auth.user.id && !isAdmin) {
      throw new NotFoundException('Media asset not found');
    }
  }

  private toMediaAssetResponse(record: MediaAssetRecord): MediaAssetResponse {
    const publicUrl =
      record.lifecycleStatus === MediaLifecycleStatus.READY &&
      record.moderationStatus === MediaModerationStatus.APPROVED
        ? this.getPublicDeliveryUrl(record)
        : null;

    return {
      id: record.id,
      ownerUserId: record.ownerUserId,
      sellerProfileId: record.sellerProfileId,
      purpose: record.purpose,
      intendedEntityId: record.intendedEntityId,
      storageProvider: record.storageProvider,
      resourceType: record.resourceType,
      mimeType: record.mimeType as AllowedImageMimeType,
      fileExtension: record.fileExtension,
      fileSizeBytes: record.fileSizeBytes,
      width: record.width,
      height: record.height,
      checksumSha256: record.checksumSha256,
      altText: record.altText,
      originalFilename: record.originalFilename,
      lifecycleStatus: record.lifecycleStatus,
      moderationStatus: record.moderationStatus,
      moderationReason: record.moderationReason,
      moderatedAt: record.moderatedAt ? record.moderatedAt.toISOString() : null,
      uploadExpiresAt: record.uploadExpiresAt ? record.uploadExpiresAt.toISOString() : null,
      uploadedAt: record.uploadedAt ? record.uploadedAt.toISOString() : null,
      verifiedAt: record.verifiedAt ? record.verifiedAt.toISOString() : null,
      failureReason: record.failureReason,
      deleteRequestedAt: record.deleteRequestedAt
        ? record.deleteRequestedAt.toISOString()
        : null,
      deletedAt: record.deletedAt ? record.deletedAt.toISOString() : null,
      publicUrl,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private toAdminMediaAssetResponse(record: AdminMediaAssetRecord): AdminMediaAssetResponse {
    return {
      ...this.toMediaAssetResponse(record),
      moderatedByUserId: record.moderatedByUserId,
      deleteAttempts: record.deleteAttempts,
      lastDeleteError: record.lastDeleteError,
      attachmentCounts: {
        products: record._count.productAttachments,
        offers: record._count.offerAttachments,
        shopLogos: record._count.shopLogos,
        shopBanners: record._count.shopBanners,
      },
    };
  }
}

function hashUploadToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function verifyUploadTokenHash(token: string, expectedHash: string): boolean {
  const actualBuf = Buffer.from(hashUploadToken(token), 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}
