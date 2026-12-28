import {
  AdminMediaCleanupRequestSchema,
  AdminMediaModerationReasonSchema,
  AttachEntityMediaSchema,
  AttachShopMediaSchema,
  MEDIA_MAX_FILE_SIZE_BYTES,
  PublicMediaItemSchema,
  ReorderEntityMediaSchema,
  RequestUploadAuthorizationSchema,
} from './media';

describe('Phase 3.5 Media Contracts', () => {
  it('validates RequestUploadAuthorizationSchema and rejects unsupported MIME or oversized files', () => {
    const valid = RequestUploadAuthorizationSchema.parse({
      purpose: 'OFFER_IMAGE',
      mimeType: 'image/webp',
      fileSizeBytes: 102_400,
      originalFilename: 'thinkpad-t14-front.webp',
      altText: 'Front view of ThinkPad T14',
      intendedEntityId: 'offer_123',
    });
    expect(valid.purpose).toBe('OFFER_IMAGE');

    expect(
      RequestUploadAuthorizationSchema.safeParse({
        purpose: 'OFFER_IMAGE',
        mimeType: 'image/svg+xml',
        fileSizeBytes: 1024,
        originalFilename: 'evil.svg',
      }).success,
    ).toBe(false);

    expect(
      RequestUploadAuthorizationSchema.safeParse({
        purpose: 'OFFER_IMAGE',
        mimeType: 'image/png',
        fileSizeBytes: MEDIA_MAX_FILE_SIZE_BYTES + 1,
        originalFilename: 'huge.png',
      }).success,
    ).toBe(false);
  });

  it('validates ReorderEntityMediaSchema and rejects duplicate IDs', () => {
    expect(
      ReorderEntityMediaSchema.parse({ mediaIds: ['med_1', 'med_2', 'med_3'] }).mediaIds,
    ).toEqual(['med_1', 'med_2', 'med_3']);

    expect(
      ReorderEntityMediaSchema.safeParse({ mediaIds: ['med_1', 'med_1'] }).success,
    ).toBe(false);
  });

  it('validates attachment, moderation, cleanup, and public media response contracts', () => {
    expect(
      AttachEntityMediaSchema.parse({ mediaAssetId: 'med_1', isPrimary: true }).isPrimary,
    ).toBe(true);

    expect(
      AttachShopMediaSchema.parse({ mediaAssetId: 'med_2', altText: 'Shop banner' }).mediaAssetId,
    ).toBe('med_2');

    expect(
      AdminMediaModerationReasonSchema.safeParse({ reason: 'ok' }).success,
    ).toBe(false);
    expect(
      AdminMediaModerationReasonSchema.parse({ reason: 'Blurry or water-marked image' }).reason,
    ).toBe('Blurry or water-marked image');

    const cleanup = AdminMediaCleanupRequestSchema.parse({});
    expect(cleanup.limit).toBe(20);
    expect(cleanup.dryRun).toBe(false);

    const publicItem = PublicMediaItemSchema.parse({
      id: 'med_1',
      url: 'http://127.0.0.1:3001/api/v1/media/public/med_1',
      altText: 'Laptop',
      width: 800,
      height: 600,
      mimeType: 'image/png',
      sortOrder: 0,
      isPrimary: true,
    });
    expect(publicItem.isPrimary).toBe(true);
  });
});
