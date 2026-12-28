import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { MediaStorageProvider } from '@prisma/client';
import { createHash } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  MEDIA_MAX_DIMENSION_PX,
  MEDIA_MIN_DIMENSION_PX,
  MEDIA_MAX_PIXELS,
} from '@revendo/contracts';
import {
  CreateUploadAuthorizationInput,
  MediaStorageProviderAdapter,
  ProviderDeleteResult,
  ProviderUploadAuthorization,
  VerifiedProviderAsset,
  VerifyProviderAssetInput,
} from './media-storage.types';
import {
  assertSafeProviderAssetId,
  inspectImageBuffer,
  isAllowedImageMimeType,
  mimeTypeToExtension,
} from './media-validation';

/**
 * Local filesystem storage adapter for development and automated tests.
 * Never permitted in NODE_ENV=production (enforced by env.ts and constructor).
 */
@Injectable()
export class LocalMediaStorageProvider implements MediaStorageProviderAdapter {
  readonly providerType = MediaStorageProvider.LOCAL;
  private readonly logger = new Logger(LocalMediaStorageProvider.name);
  private readonly resolvedRoot: string;

  constructor(
    localRoot: string,
    private readonly publicBaseUrl: string,
    private readonly apiBaseUrl: string,
    nodeEnv: string,
  ) {
    if (nodeEnv === 'production') {
      throw new Error('LocalMediaStorageProvider is strictly prohibited in production');
    }
    this.resolvedRoot = path.resolve(localRoot);
  }

  isConfigured(): boolean {
    return true;
  }

  async createUploadAuthorization(
    input: CreateUploadAuthorizationInput,
  ): Promise<ProviderUploadAuthorization> {
    assertSafeProviderAssetId(input.providerAssetId);
    return {
      method: 'PUT',
      url: `${this.apiBaseUrl.replace(/\/$/, '')}/media/uploads/${input.mediaId}/content`,
      expiresAt: input.expiresAt,
      headers: {
        'X-Upload-Token': input.uploadToken,
        'Content-Type': input.mimeType,
      },
    };
  }

  async storeUploadedContent(providerAssetId: string, buffer: Buffer): Promise<void> {
    const filePath = this.resolveSafePath(providerAssetId);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, buffer);
  }

  async readUploadedContent(providerAssetId: string): Promise<Buffer | null> {
    const filePath = this.resolveSafePath(providerAssetId);
    try {
      return await readFile(filePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  async verifyUploadedAsset(input: VerifyProviderAssetInput): Promise<VerifiedProviderAsset> {
    const filePath = this.resolveSafePath(input.providerAssetId);
    let buffer: Buffer;
    try {
      buffer = await readFile(filePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return { verified: false, reason: 'Uploaded asset was not found in local storage' };
      }
      this.logger.warn(`Local media read error for ${input.mediaId}`);
      return { verified: false, reason: 'Unable to read uploaded asset for verification' };
    }

    const inspection = inspectImageBuffer(buffer, input.declaredMimeType, input.maxFileSizeBytes);
    if (!inspection.valid) {
      return { verified: false, reason: inspection.reason };
    }

    return {
      verified: true,
      mimeType: inspection.mimeType,
      fileExtension: inspection.fileExtension,
      fileSizeBytes: inspection.fileSizeBytes,
      width: inspection.width,
      height: inspection.height,
      checksumSha256: inspection.checksumSha256,
      providerMetadata: {
        adapter: 'local',
      },
    };
  }

  getPublicDeliveryUrl(input: {
    mediaId: string;
    providerAssetId: string | null;
    fileExtension: string;
  }): string {
    return `${this.publicBaseUrl.replace(/\/$/, '')}/${input.mediaId}`;
  }

  async deleteAsset(providerAssetId: string): Promise<ProviderDeleteResult> {
    try {
      const filePath = this.resolveSafePath(providerAssetId);
      await unlink(filePath);
      return { deleted: true, alreadyMissing: false };
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return { deleted: true, alreadyMissing: true };
      }
      return {
        deleted: false,
        retryable: true,
        error: 'Local storage deletion failed',
      };
    }
  }

  private resolveSafePath(providerAssetId: string): string {
    assertSafeProviderAssetId(providerAssetId);
    const target = path.resolve(this.resolvedRoot, providerAssetId);
    if (!target.startsWith(this.resolvedRoot + path.sep)) {
      throw new Error('Resolved path escapes media storage root');
    }
    return target;
  }
}

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  uploadFolder: string;
}

/**
 * Cloudinary storage adapter using server-side signed uploads and Admin API verification.
 * Never exposes `apiSecret` in upload authorizations, responses, logs, or audit records.
 */
@Injectable()
export class CloudinaryMediaStorageProvider implements MediaStorageProviderAdapter {
  readonly providerType = MediaStorageProvider.CLOUDINARY;
  private readonly logger = new Logger(CloudinaryMediaStorageProvider.name);

  constructor(private readonly config: CloudinaryConfig) {
    if (!config.cloudName || !config.apiKey || !config.apiSecret) {
      throw new Error('CloudinaryMediaStorageProvider requires cloudName, apiKey, and apiSecret');
    }
  }

  isConfigured(): boolean {
    return true;
  }

  async createUploadAuthorization(
    input: CreateUploadAuthorizationInput,
  ): Promise<ProviderUploadAuthorization> {
    assertSafeProviderAssetId(input.providerAssetId);
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const publicId = input.providerAssetId;
    const folder = this.config.uploadFolder;

    // Cloudinary signature: alphabetical params joined with '&' + api_secret, SHA-1 hex
    const paramsToSign = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}`;
    const signature = createHash('sha1')
      .update(`${paramsToSign}${this.config.apiSecret}`)
      .digest('hex');

    return {
      method: 'POST',
      url: `https://api.cloudinary.com/v1_1/${encodeURIComponent(this.config.cloudName)}/image/upload`,
      expiresAt: input.expiresAt,
      fields: {
        api_key: this.config.apiKey,
        timestamp,
        folder,
        public_id: publicId,
        signature,
      },
    };
  }

  async verifyUploadedAsset(input: VerifyProviderAssetInput): Promise<VerifiedProviderAsset> {
    assertSafeProviderAssetId(input.providerAssetId);
    const fullPublicId = `${this.config.uploadFolder}/${input.providerAssetId}`;
    const authHeader = Buffer.from(`${this.config.apiKey}:${this.config.apiSecret}`).toString(
      'base64',
    );
    const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(this.config.cloudName)}/resources/image/upload/${encodeURIComponent(fullPublicId)}`;

    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { Authorization: `Basic ${authHeader}` },
      });
      if (!res.ok) {
        return {
          verified: false,
          reason: `Provider verification failed with status ${res.status}`,
        };
      }
      const data = (await res.json()) as {
        format?: string;
        bytes?: number;
        width?: number;
        height?: number;
        etag?: string;
        version?: number;
      };

      const formatToMime: Record<string, string> = {
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        png: 'image/png',
        webp: 'image/webp',
      };
      const actualMime = data.format ? formatToMime[data.format.toLowerCase()] : undefined;
      if (!actualMime || !isAllowedImageMimeType(actualMime)) {
        return { verified: false, reason: 'Unsupported image format reported by provider' };
      }
      if (actualMime !== input.declaredMimeType) {
        return {
          verified: false,
          reason: `Declared MIME type (${input.declaredMimeType}) does not match provider format (${actualMime})`,
        };
      }

      const bytes = Number(data.bytes ?? 0);
      const width = Number(data.width ?? 0);
      const height = Number(data.height ?? 0);
      if (bytes <= 0 || bytes > input.maxFileSizeBytes) {
        return { verified: false, reason: 'Uploaded file size violates marketplace policy' };
      }
      if (
        width < MEDIA_MIN_DIMENSION_PX ||
        height < MEDIA_MIN_DIMENSION_PX ||
        width > MEDIA_MAX_DIMENSION_PX ||
        height > MEDIA_MAX_DIMENSION_PX ||
        width * height > MEDIA_MAX_PIXELS
      ) {
        return { verified: false, reason: 'Uploaded image dimensions violate marketplace policy' };
      }

      return {
        verified: true,
        mimeType: actualMime,
        fileExtension: mimeTypeToExtension(actualMime),
        fileSizeBytes: bytes,
        width,
        height,
        checksumSha256: data.etag ?? null,
        providerMetadata: {
          adapter: 'cloudinary',
          version: data.version ?? null,
        },
      };
    } catch {
      this.logger.warn(`Cloudinary verification request failed for mediaId=${input.mediaId}`);
      return { verified: false, reason: 'Provider verification request failed' };
    }
  }

  getPublicDeliveryUrl(input: {
    mediaId: string;
    providerAssetId: string | null;
    fileExtension: string;
  }): string | null {
    if (!input.providerAssetId) return null;
    return `https://res.cloudinary.com/${encodeURIComponent(this.config.cloudName)}/image/upload/${this.config.uploadFolder}/${input.providerAssetId}.${input.fileExtension}`;
  }

  async deleteAsset(providerAssetId: string): Promise<ProviderDeleteResult> {
    try {
      assertSafeProviderAssetId(providerAssetId);
      const fullPublicId = `${this.config.uploadFolder}/${providerAssetId}`;
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const paramsToSign = `public_id=${fullPublicId}&timestamp=${timestamp}`;
      const signature = createHash('sha1')
        .update(`${paramsToSign}${this.config.apiSecret}`)
        .digest('hex');

      const body = new URLSearchParams({
        public_id: fullPublicId,
        api_key: this.config.apiKey,
        timestamp,
        signature,
      });

      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(this.config.cloudName)}/image/destroy`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        },
      );
      if (!res.ok) {
        return {
          deleted: false,
          retryable: true,
          error: `Cloudinary destroy returned HTTP ${res.status}`,
        };
      }
      const json = (await res.json()) as { result?: string };
      if (json.result === 'ok') {
        return { deleted: true, alreadyMissing: false };
      }
      if (json.result === 'not found') {
        return { deleted: true, alreadyMissing: true };
      }
      return {
        deleted: false,
        retryable: true,
        error: `Unexpected Cloudinary destroy result: ${json.result ?? 'unknown'}`,
      };
    } catch {
      return {
        deleted: false,
        retryable: true,
        error: 'Cloudinary delete request failed',
      };
    }
  }
}

/**
 * Safe fail-closed adapter used when no production storage provider is configured.
 * Explicitly reports unconfigured state without simulating uploads or exposing secrets.
 */
@Injectable()
export class UnconfiguredMediaStorageProvider implements MediaStorageProviderAdapter {
  readonly providerType = MediaStorageProvider.UNCONFIGURED;

  isConfigured(): boolean {
    return false;
  }

  async createUploadAuthorization(): Promise<ProviderUploadAuthorization> {
    throw new ServiceUnavailableException('Media storage provider is not configured');
  }

  async verifyUploadedAsset(): Promise<VerifiedProviderAsset> {
    return { verified: false, reason: 'Media storage provider is not configured' };
  }

  getPublicDeliveryUrl(): string | null {
    return null;
  }

  async deleteAsset(): Promise<ProviderDeleteResult> {
    return {
      deleted: false,
      retryable: true,
      error: 'Media storage provider is not configured',
    };
  }
}
