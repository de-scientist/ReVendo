import type { MediaStorageProvider } from '@prisma/client';
import type { AllowedImageMimeType, MediaPurpose } from '@revendo/contracts';

export const MEDIA_STORAGE_PROVIDER = Symbol('MEDIA_STORAGE_PROVIDER');

export interface CreateUploadAuthorizationInput {
  mediaId: string;
  purpose: MediaPurpose;
  providerAssetId: string;
  mimeType: AllowedImageMimeType;
  fileSizeBytes: number;
  uploadToken: string;
  expiresAt: Date;
}

export interface ProviderUploadAuthorization {
  method: 'PUT' | 'POST';
  url: string;
  expiresAt: Date;
  headers?: Record<string, string>;
  fields?: Record<string, string>;
}

export interface VerifyProviderAssetInput {
  mediaId: string;
  providerAssetId: string;
  declaredMimeType: AllowedImageMimeType;
  maxFileSizeBytes: number;
}

export interface VerifiedProviderAssetSuccess {
  verified: true;
  mimeType: AllowedImageMimeType;
  fileExtension: 'jpg' | 'png' | 'webp';
  fileSizeBytes: number;
  width: number;
  height: number;
  checksumSha256: string | null;
  providerMetadata?: Record<string, unknown>;
}

export interface VerifiedProviderAssetFailure {
  verified: false;
  reason: string;
}

export type VerifiedProviderAsset =
  | VerifiedProviderAssetSuccess
  | VerifiedProviderAssetFailure;

export interface ProviderDeleteResult {
  deleted: boolean;
  alreadyMissing?: boolean;
  retryable?: boolean;
  error?: string;
}

export interface MediaStorageProviderAdapter {
  readonly providerType: MediaStorageProvider;

  isConfigured(): boolean;

  createUploadAuthorization(
    input: CreateUploadAuthorizationInput,
  ): Promise<ProviderUploadAuthorization>;

  storeUploadedContent?(providerAssetId: string, buffer: Buffer): Promise<void>;

  readUploadedContent?(providerAssetId: string): Promise<Buffer | null>;

  verifyUploadedAsset(input: VerifyProviderAssetInput): Promise<VerifiedProviderAsset>;

  getPublicDeliveryUrl(input: {
    mediaId: string;
    providerAssetId: string | null;
    fileExtension: string;
  }): string | null;

  deleteAsset(providerAssetId: string): Promise<ProviderDeleteResult>;
}
