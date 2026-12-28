import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  AllowedImageMimeType,
  MEDIA_MAX_DIMENSION_PX,
  MEDIA_MAX_FILE_SIZE_BYTES,
  MEDIA_MAX_PIXELS,
  MEDIA_MIN_DIMENSION_PX,
} from '@revendo/contracts';

export interface ImageInspectionSuccess {
  valid: true;
  mimeType: AllowedImageMimeType;
  fileExtension: 'jpg' | 'png' | 'webp';
  fileSizeBytes: number;
  width: number;
  height: number;
  checksumSha256: string;
}

export interface ImageInspectionFailure {
  valid: false;
  reason: string;
}

export type ImageInspectionResult = ImageInspectionSuccess | ImageInspectionFailure;

export function isAllowedImageMimeType(mime: string): mime is AllowedImageMimeType {
  return (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(mime);
}

export function mimeTypeToExtension(mimeType: AllowedImageMimeType): 'jpg' | 'png' | 'webp' {
  switch (mimeType) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
  }
}

/**
 * Normalizes an untrusted client filename for display/metadata only.
 * Never use this value to construct filesystem or storage paths.
 */
export function sanitizeOriginalFilename(raw: string): string {
  const base = path.posix.basename(raw.replace(/\\/g, '/')).trim();
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '-').replace(/^\.+/, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'upload';
  }
  return cleaned.slice(0, 255);
}

/**
 * Validates that a storage key is strictly opaque and free of path traversal.
 */
export function assertSafeProviderAssetId(providerAssetId: string): void {
  if (
    !providerAssetId ||
    providerAssetId.length > 255 ||
    providerAssetId.includes('..') ||
    providerAssetId.includes('\\') ||
    providerAssetId.startsWith('/') ||
    !/^[a-zA-Z0-9][a-zA-Z0-9/_.-]*[a-zA-Z0-9]$/.test(providerAssetId)
  ) {
    throw new Error('Unsafe storage asset identifier');
  }
}

/**
 * Inspects raw image bytes:
 * - Rejects empty, oversized, script/SVG/HTML, or executable payloads.
 * - Detects actual image format from magic bytes and verifies it matches declaredMimeType.
 * - Extracts and validates image dimensions from binary headers.
 * - Computes SHA-256 checksum.
 */
export function inspectImageBuffer(
  buffer: Buffer,
  declaredMimeType: AllowedImageMimeType,
  maxBytes: number = MEDIA_MAX_FILE_SIZE_BYTES,
): ImageInspectionResult {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { valid: false, reason: 'Uploaded file is empty' };
  }
  if (buffer.length > maxBytes) {
    return { valid: false, reason: `File size exceeds maximum limit of ${maxBytes} bytes` };
  }

  if (looksLikeDangerousPayload(buffer)) {
    return { valid: false, reason: 'Rejected script, markup, SVG, or executable content' };
  }

  const detected = detectImageMimeFromMagicBytes(buffer);
  if (!detected) {
    return { valid: false, reason: 'Unsupported or unrecognized image format' };
  }
  if (detected !== declaredMimeType) {
    return {
      valid: false,
      reason: `Declared MIME type (${declaredMimeType}) does not match detected image format (${detected})`,
    };
  }

  const dimensions = parseImageDimensions(buffer, detected);
  if (!dimensions) {
    return { valid: false, reason: 'Corrupt or unreadable image dimensions' };
  }

  const { width, height } = dimensions;
  if (
    width < MEDIA_MIN_DIMENSION_PX ||
    height < MEDIA_MIN_DIMENSION_PX ||
    width > MEDIA_MAX_DIMENSION_PX ||
    height > MEDIA_MAX_DIMENSION_PX ||
    width * height > MEDIA_MAX_PIXELS
  ) {
    return {
      valid: false,
      reason: `Image dimensions (${width}x${height}) are outside allowed bounds`,
    };
  }

  const checksumSha256 = createHash('sha256').update(buffer).digest('hex');

  return {
    valid: true,
    mimeType: detected,
    fileExtension: mimeTypeToExtension(detected),
    fileSizeBytes: buffer.length,
    width,
    height,
    checksumSha256,
  };
}

function looksLikeDangerousPayload(buffer: Buffer): boolean {
  // Executable signatures: PE/MZ, ELF, Mach-O, Shebang
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) return true; // MZ
  if (buffer.length >= 4 && buffer[0] === 0x7f && buffer.subarray(1, 4).toString('ascii') === 'ELF') {
    return true;
  }
  if (buffer.length >= 2 && buffer[0] === 0x23 && buffer[1] === 0x21) return true; // #!

  const head = buffer.subarray(0, Math.min(512, buffer.length)).toString('utf8').trimStart().toLowerCase();
  if (
    head.startsWith('<svg') ||
    head.startsWith('<?xml') ||
    head.startsWith('<!doctype') ||
    head.startsWith('<html') ||
    head.startsWith('<script')
  ) {
    return true;
  }
  return false;
}

function detectImageMimeFromMagicBytes(buffer: Buffer): AllowedImageMimeType | null {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // WebP: RIFF <4 bytes> WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

function parseImageDimensions(
  buffer: Buffer,
  mimeType: AllowedImageMimeType,
): { width: number; height: number } | null {
  switch (mimeType) {
    case 'image/png':
      return parsePngDimensions(buffer);
    case 'image/jpeg':
      return parseJpegDimensions(buffer);
    case 'image/webp':
      return parseWebpDimensions(buffer);
  }
}

function parsePngDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 24) return null;
  if (buffer.subarray(12, 16).toString('ascii') !== 'IHDR') return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width <= 0 || height <= 0) return null;
  return { width, height };
}

function parseJpegDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) {
      return null;
    }
    while (offset < buffer.length && buffer[offset] === 0xff) {
      offset++;
    }
    if (offset >= buffer.length) return null;
    const marker = buffer[offset];
    offset++;

    // Standalone markers without length
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      continue;
    }
    if (offset + 2 > buffer.length) return null;
    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buffer.length) return null;

    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof) {
      if (segmentLength < 7 || offset + 7 > buffer.length) return null;
      const height = buffer.readUInt16BE(offset + 3);
      const width = buffer.readUInt16BE(offset + 5);
      if (width <= 0 || height <= 0) return null;
      return { width, height };
    }

    offset += segmentLength;
  }
  return null;
}

function parseWebpDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 30) return null;
  const chunkHeader = buffer.subarray(12, 16).toString('ascii');

  if (chunkHeader === 'VP8 ') {
    // Lossy VP8 bitstream
    if (buffer.length < 30) return null;
    if (buffer[23] !== 0x9d || buffer[24] !== 0x01 || buffer[25] !== 0x2a) return null;
    const width = buffer.readUInt16LE(26) & 0x3fff;
    const height = buffer.readUInt16LE(28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }

  if (chunkHeader === 'VP8L') {
    // Lossless VP8L
    if (buffer.length < 25 || buffer[20] !== 0x2f) return null;
    const b1 = buffer[21];
    const b2 = buffer[22];
    const b3 = buffer[23];
    const b4 = buffer[24];
    const width = 1 + (((b2 & 0x3f) << 8) | b1);
    const height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
    return width > 0 && height > 0 ? { width, height } : null;
  }

  if (chunkHeader === 'VP8X') {
    // Extended WebP
    if (buffer.length < 30) return null;
    const width = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
    const height = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));
    return width > 0 && height > 0 ? { width, height } : null;
  }

  return null;
}
