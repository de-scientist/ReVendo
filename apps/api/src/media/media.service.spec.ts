import 'reflect-metadata';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { PrismaService } from '../database/prisma.service';
import { AdminMediaController } from './admin-media.controller';
import { EntityMediaService } from './entity-media.service';
import { MediaController } from './media.controller';
import { MediaModule } from './media.module';
import {
  CloudinaryMediaStorageProvider,
  UnconfiguredMediaStorageProvider,
} from './media-storage.adapters';
import { MediaService } from './media.service';
import {
  assertSafeProviderAssetId,
  inspectImageBuffer,
  sanitizeOriginalFilename,
} from './media-validation';
import { PublicMediaController } from './public-media.controller';

function buildMinimalPng(width = 120, height = 90): Buffer {
  const buf = Buffer.alloc(32);
  // PNG signature
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  // IHDR chunk length (13) + type
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8; // bit depth
  buf[25] = 2; // color type
  return buf;
}

function buildMinimalJpeg(width = 200, height = 150): Buffer {
  return Buffer.from([
    0xff, 0xd8, // SOI
    0xff, 0xc0, // SOF0
    0x00, 0x0b, // length = 11
    0x08,       // precision
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03, 0x01, 0x11, 0x00,
    0xff, 0xd9, // EOI
  ]);
}

function buildMinimalWebp(width = 320, height = 240): Buffer {
  const buf = Buffer.alloc(30);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(22, 4);
  buf.write('WEBP', 8, 'ascii');
  buf.write('VP8 ', 12, 'ascii');
  buf.writeUInt32LE(10, 16);
  buf[23] = 0x9d;
  buf[24] = 0x01;
  buf[25] = 0x2a;
  buf.writeUInt16LE(width, 26);
  buf.writeUInt16LE(height, 28);
  return buf;
}

describe('MediaModule, Validation & Storage Adapters', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('initializes MediaModule with expected controllers and services in AppModule', async () => {
    process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ?? 'postgresql://revendo:revendo@localhost:5432/revendo_test';
    process.env.SESSION_SECRET =
      process.env.SESSION_SECRET ?? 'unit-test-session-secret-32-chars!!';

    jest.spyOn(PrismaService.prototype, '$connect').mockResolvedValue(undefined);
    jest.spyOn(PrismaService.prototype, '$disconnect').mockResolvedValue(undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
    try {
      const mediaModule = app.select(MediaModule);
      expect(mediaModule.get(MediaService)).toBeInstanceOf(MediaService);
      expect(mediaModule.get(EntityMediaService)).toBeInstanceOf(EntityMediaService);
      expect(mediaModule.get(MediaController)).toBeInstanceOf(MediaController);
      expect(mediaModule.get(AdminMediaController)).toBeInstanceOf(AdminMediaController);
      expect(mediaModule.get(PublicMediaController)).toBeInstanceOf(PublicMediaController);
    } finally {
      await app.close();
    }
  });

  it('validates PNG, JPEG, and WebP buffers and extracts dimensions & checksum', () => {
    const png = inspectImageBuffer(buildMinimalPng(120, 90), 'image/png');
    expect(png.valid).toBe(true);
    if (png.valid) {
      expect(png.width).toBe(120);
      expect(png.height).toBe(90);
      expect(png.fileExtension).toBe('png');
      expect(png.checksumSha256).toHaveLength(64);
    }

    const jpg = inspectImageBuffer(buildMinimalJpeg(200, 150), 'image/jpeg');
    expect(jpg.valid).toBe(true);
    if (jpg.valid) {
      expect(jpg.width).toBe(200);
      expect(jpg.height).toBe(150);
    }

    const webp = inspectImageBuffer(buildMinimalWebp(320, 240), 'image/webp');
    expect(webp.valid).toBe(true);
    if (webp.valid) {
      expect(webp.width).toBe(320);
      expect(webp.height).toBe(240);
    }
  });

  it('rejects MIME spoofing, SVG/HTML/executables, corrupt images, and invalid dimensions', () => {
    const spoofed = inspectImageBuffer(buildMinimalPng(120, 90), 'image/jpeg');
    expect(spoofed.valid).toBe(false);

    const svg = inspectImageBuffer(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image/png');
    expect(svg.valid).toBe(false);

    const exe = inspectImageBuffer(Buffer.from('MZ\x90\x00'), 'image/png');
    expect(exe.valid).toBe(false);

    const tiny = inspectImageBuffer(buildMinimalPng(16, 16), 'image/png');
    expect(tiny.valid).toBe(false);

    const corrupt = inspectImageBuffer(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png');
    expect(corrupt.valid).toBe(false);

    const oversized = inspectImageBuffer(buildMinimalPng(120, 90), 'image/png', 10);
    expect(oversized.valid).toBe(false);
  });

  it('sanitizes filenames and blocks path traversal in storage keys', () => {
    expect(sanitizeOriginalFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeOriginalFilename('C:\\fakepath\\my photo (1).png')).toBe('my-photo--1-.png');
    expect(sanitizeOriginalFilename('...')).toBe('upload');

    expect(() => assertSafeProviderAssetId('../secret')).toThrow();
    expect(() => assertSafeProviderAssetId('/abs/path')).toThrow();
    expect(() => assertSafeProviderAssetId('offer_image/med_123')).not.toThrow();
  });

  it('signs Cloudinary upload authorizations without exposing apiSecret and fails closed when unconfigured', async () => {
    const cloudinary = new CloudinaryMediaStorageProvider({
      cloudName: 'revendo-demo',
      apiKey: 'key_123',
      apiSecret: 'super_secret_do_not_leak',
      uploadFolder: 'revendo',
    });

    const auth = await cloudinary.createUploadAuthorization({
      mediaId: 'med_1',
      purpose: 'OFFER_IMAGE',
      providerAssetId: 'offer_image/med_1',
      mimeType: 'image/png',
      fileSizeBytes: 1024,
      uploadToken: 'tok_1',
      expiresAt: new Date(Date.now() + 60_000),
    });

    expect(auth.method).toBe('POST');
    expect(auth.fields?.api_key).toBe('key_123');
    expect(auth.fields?.signature).toHaveLength(40);
    expect(JSON.stringify(auth)).not.toContain('super_secret_do_not_leak');

    const unconfigured = new UnconfiguredMediaStorageProvider();
    expect(unconfigured.isConfigured()).toBe(false);
    await expect(
      unconfigured.createUploadAuthorization(),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
