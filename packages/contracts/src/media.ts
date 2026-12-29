import { z } from 'zod';

// ---------------------------------------------------------------- constants & enums
export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];
export const AllowedImageMimeTypeSchema = z.enum(ALLOWED_IMAGE_MIME_TYPES);

export const MEDIA_MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MiB
export const MEDIA_MIN_DIMENSION_PX = 64;
export const MEDIA_MAX_DIMENSION_PX = 6000;
export const MEDIA_MAX_PIXELS = 25_000_000;
export const MEDIA_MAX_COLLECTION_ITEMS = 20;

export const MediaStorageProviderSchema = z.enum(['LOCAL', 'CLOUDINARY', 'UNCONFIGURED']);
export type MediaStorageProvider = z.infer<typeof MediaStorageProviderSchema>;

export const MediaResourceTypeSchema = z.enum(['IMAGE']);
export type MediaResourceType = z.infer<typeof MediaResourceTypeSchema>;

export const MediaPurposeSchema = z.enum([
  'PRODUCT_IMAGE',
  'OFFER_IMAGE',
  'SHOP_LOGO',
  'SHOP_BANNER',
  'RETURN_EVIDENCE',
  'DISPUTE_EVIDENCE',
  'INSPECTION_EVIDENCE',
]);
export type MediaPurpose = z.infer<typeof MediaPurposeSchema>;

export const MediaLifecycleStatusSchema = z.enum([
  'PENDING_UPLOAD',
  'UPLOADED',
  'PROCESSING',
  'READY',
  'REJECTED',
  'DELETE_PENDING',
  'DELETED',
  'FAILED',
]);
export type MediaLifecycleStatus = z.infer<typeof MediaLifecycleStatusSchema>;

export const MediaModerationStatusSchema = z.enum([
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'REMOVED',
]);
export type MediaModerationStatus = z.infer<typeof MediaModerationStatusSchema>;

// ---------------------------------------------------------------- request contracts
export const MediaAltTextSchema = z
  .string()
  .trim()
  .min(1, 'Alt text cannot be empty')
  .max(280, 'Alt text must be at most 280 characters');

export const MediaFilenameSchema = z
  .string()
  .trim()
  .min(1, 'Filename is required')
  .max(255, 'Filename must be at most 255 characters');

export const RequestUploadAuthorizationSchema = z
  .object({
    purpose: MediaPurposeSchema,
    mimeType: AllowedImageMimeTypeSchema,
    fileSizeBytes: z
      .number()
      .int()
      .min(1, 'File size must be at least 1 byte')
      .max(MEDIA_MAX_FILE_SIZE_BYTES, `File size must not exceed ${MEDIA_MAX_FILE_SIZE_BYTES} bytes`),
    originalFilename: MediaFilenameSchema,
    altText: MediaAltTextSchema.nullable().optional(),
    intendedEntityId: z.string().trim().min(1).max(30).nullable().optional(),
  })
  .strict();
export type RequestUploadAuthorizationRequest = z.infer<typeof RequestUploadAuthorizationSchema>;

export const ConfirmMediaUploadSchema = z
  .object({
    altText: MediaAltTextSchema.nullable().optional(),
    providerVersion: z.string().trim().min(1).max(64).optional(),
  })
  .strict();
export type ConfirmMediaUploadRequest = z.infer<typeof ConfirmMediaUploadSchema>;

export const AttachEntityMediaSchema = z
  .object({
    mediaAssetId: z.string().trim().min(1).max(30),
    isPrimary: z.boolean().optional(),
    altText: MediaAltTextSchema.nullable().optional(),
  })
  .strict();
export type AttachEntityMediaRequest = z.infer<typeof AttachEntityMediaSchema>;

export const AttachShopMediaSchema = z
  .object({
    mediaAssetId: z.string().trim().min(1).max(30),
    altText: MediaAltTextSchema.nullable().optional(),
  })
  .strict();
export type AttachShopMediaRequest = z.infer<typeof AttachShopMediaSchema>;

export const ReorderEntityMediaSchema = z
  .object({
    mediaIds: z
      .array(z.string().trim().min(1).max(30))
      .min(1, 'At least one media ID is required')
      .max(MEDIA_MAX_COLLECTION_ITEMS)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: 'Duplicate media IDs are not allowed when reordering',
      }),
  })
  .strict();
export type ReorderEntityMediaRequest = z.infer<typeof ReorderEntityMediaSchema>;

export const AdminListMediaQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    purpose: MediaPurposeSchema.optional(),
    lifecycleStatus: MediaLifecycleStatusSchema.optional(),
    moderationStatus: MediaModerationStatusSchema.optional(),
    ownerUserId: z.string().trim().min(1).max(30).optional(),
    sellerProfileId: z.string().trim().min(1).max(30).optional(),
  })
  .strict();
export type AdminListMediaQuery = z.infer<typeof AdminListMediaQuerySchema>;

export const OwnListMediaQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    purpose: MediaPurposeSchema.optional(),
    lifecycleStatus: MediaLifecycleStatusSchema.optional(),
    moderationStatus: MediaModerationStatusSchema.optional(),
  })
  .strict();
export type OwnListMediaQuery = z.infer<typeof OwnListMediaQuerySchema>;

export const AdminMediaModerationReasonSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, 'Moderation reason must be at least 5 characters')
      .max(500, 'Moderation reason must be at most 500 characters'),
  })
  .strict();
export type AdminMediaModerationReason = z.infer<typeof AdminMediaModerationReasonSchema>;

export const AdminMediaOptionalReasonSchema = z
  .object({
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();
export type AdminMediaOptionalReason = z.infer<typeof AdminMediaOptionalReasonSchema>;

export const AdminMediaCleanupRequestSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(20),
    dryRun: z.boolean().default(false),
  })
  .strict();
export type AdminMediaCleanupRequest = z.infer<typeof AdminMediaCleanupRequestSchema>;

// ---------------------------------------------------------------- response contracts
export const PublicMediaItemSchema = z.object({
  id: z.string().min(1),
  url: z.string().url(),
  altText: z.string().nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  mimeType: AllowedImageMimeTypeSchema,
  sortOrder: z.number().int().min(0),
  isPrimary: z.boolean(),
});
export type PublicMediaItem = z.infer<typeof PublicMediaItemSchema>;

export const EntityMediaItemSchema = PublicMediaItemSchema.extend({
  mediaAssetId: z.string().min(1),
  lifecycleStatus: MediaLifecycleStatusSchema,
  moderationStatus: MediaModerationStatusSchema,
});
export type EntityMediaItem = z.infer<typeof EntityMediaItemSchema>;

export const MediaAssetResponseSchema = z.object({
  id: z.string().min(1),
  ownerUserId: z.string().min(1),
  sellerProfileId: z.string().nullable(),
  purpose: MediaPurposeSchema,
  intendedEntityId: z.string().nullable(),
  storageProvider: MediaStorageProviderSchema,
  resourceType: MediaResourceTypeSchema,
  mimeType: AllowedImageMimeTypeSchema,
  fileExtension: z.string().min(1),
  fileSizeBytes: z.number().int().min(1),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  checksumSha256: z.string().nullable(),
  altText: z.string().nullable(),
  originalFilename: z.string().min(1),
  lifecycleStatus: MediaLifecycleStatusSchema,
  moderationStatus: MediaModerationStatusSchema,
  moderationReason: z.string().nullable(),
  moderatedAt: z.string().datetime({ offset: true }).nullable(),
  uploadExpiresAt: z.string().datetime({ offset: true }).nullable(),
  uploadedAt: z.string().datetime({ offset: true }).nullable(),
  verifiedAt: z.string().datetime({ offset: true }).nullable(),
  failureReason: z.string().nullable(),
  deleteRequestedAt: z.string().datetime({ offset: true }).nullable(),
  deletedAt: z.string().datetime({ offset: true }).nullable(),
  publicUrl: z.string().url().nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type MediaAssetResponse = z.infer<typeof MediaAssetResponseSchema>;

export const AdminMediaAssetResponseSchema = MediaAssetResponseSchema.extend({
  moderatedByUserId: z.string().nullable(),
  deleteAttempts: z.number().int().min(0),
  lastDeleteError: z.string().nullable(),
  attachmentCounts: z.object({
    products: z.number().int().min(0),
    offers: z.number().int().min(0),
    shopLogos: z.number().int().min(0),
    shopBanners: z.number().int().min(0),
  }),
});
export type AdminMediaAssetResponse = z.infer<typeof AdminMediaAssetResponseSchema>;

export const AdminMediaListResponseSchema = z.object({
  data: z.array(AdminMediaAssetResponseSchema),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0),
});
export type AdminMediaListResponse = z.infer<typeof AdminMediaListResponseSchema>;

export const MediaListResponseSchema = z.object({
  data: z.array(MediaAssetResponseSchema),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0),
});
export type MediaListResponse = z.infer<typeof MediaListResponseSchema>;

export const UploadAuthorizationInstructionSchema = z.object({
  method: z.enum(['PUT', 'POST']),
  url: z.string().url(),
  expiresAt: z.string().datetime({ offset: true }),
  headers: z.record(z.string(), z.string()).optional(),
  fields: z.record(z.string(), z.string()).optional(),
});
export type UploadAuthorizationInstruction = z.infer<typeof UploadAuthorizationInstructionSchema>;

export const UploadAuthorizationResponseSchema = z.object({
  media: MediaAssetResponseSchema,
  upload: UploadAuthorizationInstructionSchema,
});
export type UploadAuthorizationResponse = z.infer<typeof UploadAuthorizationResponseSchema>;

export const MediaDeleteResponseSchema = z.object({
  id: z.string().min(1),
  lifecycleStatus: MediaLifecycleStatusSchema,
  deletedAt: z.string().datetime({ offset: true }).nullable(),
  retryPending: z.boolean(),
});
export type MediaDeleteResponse = z.infer<typeof MediaDeleteResponseSchema>;

export const MediaCleanupResponseSchema = z.object({
  dryRun: z.boolean(),
  expiredPendingCleaned: z.number().int().min(0),
  deletePendingRetried: z.number().int().min(0),
  deletedCount: z.number().int().min(0),
  failedCount: z.number().int().min(0),
});
export type MediaCleanupResponse = z.infer<typeof MediaCleanupResponseSchema>;
