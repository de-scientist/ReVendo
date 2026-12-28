# Phase 3.5 — Product Media Architecture, Secure Uploads, Ownership, Moderation & Delivery

## 1. Overview & Product Objective

Phase 3.5 introduces a reusable, provider-agnostic media foundation for ReVendo (JB Mercantile) supporting:

1. **Canonical Product Media** (`PRODUCT_IMAGE`) — Admin-managed images describing canonical product models (`ProductMedia`).
2. **Vendor ProductOffer Media** (`OFFER_IMAGE`) — Vendor-managed images showing a specific listing's actual condition, packaging, or accessories (`ProductOfferMedia`).
3. **Shop Branding Media** (`SHOP_LOGO`, `SHOP_BANNER`) — Vendor-managed shop logo and banner assets linked to `Shop` (`logoAssetId`, `bannerAssetId`) while preserving backward-compatible `logoMediaId` / `bannerMediaId` fields.
4. **Extensible Foundation** — `MediaAsset` + `MediaStorageProviderAdapter` decouples metadata, ownership, moderation, and attachment from physical storage.

Canonical product media and vendor offer media are strictly separated at both the database schema and API/authorization layers.

---

## 2. Media Domain Architecture & Provider Abstraction

### Domain Separation

- **Metadata & Ownership (`MediaAsset`)**: Tracks `ownerUserId`, `sellerProfileId`, `purpose`, optional `intendedEntityId`, `lifecycleStatus`, `moderationStatus`, verified dimensions, checksum, and single-use upload authorization hash.
- **Entity Attachments (`ProductMedia`, `ProductOfferMedia`, `Shop.logoAssetId`, `Shop.bannerAssetId`)**: Enforces referential integrity, purpose isolation, deterministic ordering (`sortOrder`), and single-primary constraints (`isPrimary`).
- **Physical Storage (`MediaStorageProviderAdapter`)**:
  - `LocalMediaStorageProvider` (`LOCAL`): Development and automated test adapter storing files under `MEDIA_LOCAL_ROOT` using path-traversal-safe opaque keys. Strictly prohibited in `NODE_ENV=production`.
  - `CloudinaryMediaStorageProvider` (`CLOUDINARY`): Server-side SHA-1 signed upload authorizations, Admin API asset verification, and Destroy API deletion. Never exposes `CLOUDINARY_API_SECRET`.
  - `UnconfiguredMediaStorageProvider` (`UNCONFIGURED`): Fail-closed adapter used when no production storage provider is configured. Explicitly rejects upload authorization and reports unconfigured status rather than simulating uploads.

### Current Provider Readiness

- **Tested Local Behavior**: `LocalMediaStorageProvider` is fully implemented and verified via unit, contract, and PostgreSQL HTTP integration tests (upload authorization, binary upload, magic-byte/dimension/checksum verification, public delivery, and deletion/cleanup).
- **Cloudinary / Production Status**: `CloudinaryMediaStorageProvider` is implemented and unit-tested for signature generation (without secret leakage) and fail-closed unconfigured behavior, **but live Cloudinary credentials and production network integration are not configured or tested in this environment**.

---

## 3. Supported File Types, Size & Dimension Limits

| Policy | Value |
| --- | --- |
| Allowed MIME types | `image/jpeg`, `image/png`, `image/webp` |
| Rejected formats | `image/svg+xml`, HTML, XML, scripts, PE/ELF executables, unknown formats |
| Max file size | `5,242,880` bytes (5 MiB, configurable via `MEDIA_MAX_FILE_SIZE_BYTES`) |
| Min dimensions | `64 x 64` px |
| Max dimensions | `6000 x 6000` px (max `25,000,000` total pixels) |
| Max items per entity | `20` per `Product` or `ProductOffer` |

All uploaded bytes are inspected server-side using magic-byte signatures (`FF D8 FF`, `89 50 4E 47 0D 0A 1A 0A`, `RIFF....WEBP`), binary header dimension parsing (JPEG SOF, PNG IHDR, WebP VP8/VP8L/VP8X), and declared-vs-detected MIME matching. Filenames are normalized only for metadata display and are never used to construct storage paths.

---

## 4. Upload Lifecycle

1. **Request Upload Authorization** (`POST /api/v1/media/upload-authorizations`):
   - Validates capability, `SellerProfile.status === APPROVED` (for vendor media), `purpose`, file metadata, and optional `intendedEntityId` ownership.
   - Creates `MediaAsset` in `PENDING_UPLOAD` with `moderationStatus = PENDING_REVIEW` and a SHA-256-hashed, single-use, short-lived `uploadToken` (`MEDIA_UPLOAD_TTL_SECONDS`, default `900s`).
2. **Upload Content** (`PUT /api/v1/media/uploads/:mediaId/content` for `LOCAL`, or direct signed `POST` to Cloudinary):
   - Validates `X-Upload-Token`, expiry, and single-use consumption atomically.
   - Transitions `MediaAsset` to `UPLOADED`.
3. **Confirm & Verify** (`POST /api/v1/media/:mediaId/confirm`):
   - Invokes `storageProvider.verifyUploadedAsset(...)` to inspect actual stored bytes/metadata.
   - On failure: transitions to `FAILED` with `failureReason` and returns `400`.
   - On success: records verified `width`, `height`, `fileSizeBytes`, `checksumSha256`, and transitions to `READY` (moderation remains `PENDING_REVIEW`).
4. **Attach to Entity**:
   - Product (`ADMIN`): `POST /api/v1/admin/products/:productId/media`
   - Offer (`VENDOR`): `POST /api/v1/vendors/me/offers/:offerId/media`
   - Shop Logo / Banner (`VENDOR`): `PUT /api/v1/vendors/me/shop/logo`, `PUT /api/v1/vendors/me/shop/banner`

---

## 5. Authorization Matrix

| Operation | Anonymous | Buyer (`USER`) | Vendor (`VENDOR` + `APPROVED` Seller) | Admin (`ADMIN`) |
| --- | --- | --- | --- | --- |
| Upload/manage `PRODUCT_IMAGE` | Denied (`401`) | Denied (`403`) | Denied (`403`) | Allowed |
| Upload/manage `OFFER_IMAGE` | Denied (`401`) | Denied (`403`) | Own offers only (`404` cross-vendor) | Read/Moderation |
| Upload/manage `SHOP_LOGO` / `SHOP_BANNER` | Denied (`401`) | Denied (`403`) | Own shop only (`404` cross-vendor) | Read/Moderation |
| Approve / Reject / Remove media | Denied (`401`) | Denied (`403`) | Denied (`403`) | Allowed (audited) |
| Orphan cleanup (`POST /admin/media/cleanup`) | Denied (`401`) | Denied (`403`) | Denied (`403`) | Allowed (bounded, audited) |
| Public media (`GET /media/public/:mediaId`) | Allowed iff `READY` + `APPROVED` + visible parent | Same | Same | Same |

---

## 6. Lifecycle, Moderation & Public Delivery Rules

- **Lifecycle States**: `PENDING_UPLOAD`, `UPLOADED`, `PROCESSING`, `READY`, `REJECTED`, `DELETE_PENDING`, `DELETED`, `FAILED`.
- **Moderation States**: `PENDING_REVIEW`, `APPROVED`, `REJECTED`, `REMOVED`.
- **Offer Separation**: Approving or rejecting offer media does **not** alter `ProductOffer.status`.
- **Public Delivery Gate**: Media is publicly served and included in public product/offer/shop responses **only** when:
  1. `MediaAsset.lifecycleStatus === READY` AND `MediaAsset.moderationStatus === APPROVED`, AND
  2. At least one publicly visible parent entity references it:
     - `Product.status === ACTIVE`
     - `ProductOffer` matches `ACTIVE_PUBLIC_OFFER_WHERE` (`ACTIVE`, `stockQuantity > 0`, `Product.ACTIVE`, `Shop.ACTIVE`, `SellerProfile.APPROVED`, `User.ACTIVE`)
     - `Shop.status === ACTIVE` with `SellerProfile.APPROVED` and `User.ACTIVE`.
- **Sanitization**: Public payloads never expose `ownerUserId`, `uploadTokenHash`, provider secrets, moderation notes, or internal storage paths.

---

## 7. Ordering, Deletion & Orphan Cleanup

- **Deterministic Ordering & Single Primary**: `ProductMedia` and `ProductOfferMedia` enforce unique `(entityId, sortOrder)` and PostgreSQL partial unique indexes (`WHERE "isPrimary" = true`). Reordering and primary changes execute inside `SELECT ... FOR UPDATE` transactions.
- **Primary Replacement**: Detaching or rejecting/removing a primary image automatically promotes the lowest-`sortOrder` remaining eligible image, or leaves no primary image if none remain.
- **Safe Deletion**: `DELETE /api/v1/media/:mediaId` blocks with `409 Conflict` if any active entity references exist. After detachment, it transitions to `DELETE_PENDING`, calls `storageProvider.deleteAsset(...)` idempotently, and marks `DELETED` on success (or records `deleteAttempts` and `lastDeleteError` for retry on transient failure). Repeated `DELETE` calls are idempotent.
- **Bounded Cleanup**: `POST /api/v1/admin/media/cleanup` (`limit` 1–50, optional `dryRun`) cleans expired unconfirmed `PENDING_UPLOAD` records and retries `DELETE_PENDING` records that have zero entity references.

---

## 8. Environment Variables & Cloudinary Requirements

| Variable | Default / Purpose |
| --- | --- |
| `MEDIA_STORAGE_PROVIDER` | `local` (dev/test), `cloudinary`, or `unconfigured` (`local` rejected in `production`) |
| `MEDIA_LOCAL_ROOT` | `.local-media` (local storage directory for dev/test) |
| `MEDIA_PUBLIC_BASE_URL` | Optional override for public delivery URL base |
| `MEDIA_UPLOAD_TTL_SECONDS` | `900` (upload authorization TTL, 60–3600s) |
| `MEDIA_MAX_FILE_SIZE_BYTES` | `5242880` (5 MiB max file size) |
| `CLOUDINARY_CLOUD_NAME` | Required when `MEDIA_STORAGE_PROVIDER=cloudinary` |
| `CLOUDINARY_API_KEY` | Required when `MEDIA_STORAGE_PROVIDER=cloudinary` |
| `CLOUDINARY_API_SECRET` | Required when `MEDIA_STORAGE_PROVIDER=cloudinary` (never exposed) |
| `CLOUDINARY_UPLOAD_FOLDER` | `revendo` |

---

## 9. Migration & Local Development

- Migration: `prisma/migrations/20261228175000_phase3_5_product_media_architecture/migration.sql`
- Local verification commands (PowerShell, with `.env` loaded):
  ```powershell
  npm run typecheck
  npm run lint
  npm test
  npm run test:integration
  npm run build
  ```

---

## 10. Security Considerations & Outstanding Limitations

- **No Production Cloudinary E2E**: Cloudinary integration is implemented behind `MediaStorageProviderAdapter` and unit-tested for signing/unconfigured fail-closed behavior, but live Cloudinary upload/verification/destroy calls require production credentials in a staging environment.
- **Local Adapter Scope**: `LocalMediaStorageProvider` is strictly for local development and automated tests; `env.ts` and the adapter constructor reject `local` in `NODE_ENV=production`.
- **Image Re-encoding**: Phase 3.5 validates magic bytes, MIME consistency, dimensions, and size without native C++ image transcoding dependencies; server-side EXIF stripping / derivative generation can be added inside `PROCESSING` in a future phase without changing the domain model or API contracts.
