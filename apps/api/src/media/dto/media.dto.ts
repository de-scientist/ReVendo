import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  MediaLifecycleStatus,
  MediaModerationStatus,
  MediaPurpose,
} from '@prisma/client';
import { MEDIA_MAX_COLLECTION_ITEMS, MEDIA_MAX_FILE_SIZE_BYTES } from '@revendo/contracts';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class RequestUploadAuthorizationDto {
  @IsEnum(MediaPurpose)
  purpose!: MediaPurpose;

  @Transform(trimString)
  @IsString()
  @MaxLength(100)
  mimeType!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MEDIA_MAX_FILE_SIZE_BYTES)
  fileSizeBytes!: number;

  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  originalFilename!: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(280)
  altText?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  intendedEntityId?: string | null;
}

export class ConfirmMediaUploadDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(280)
  altText?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  providerVersion?: string;
}

export class AttachEntityMediaDto {
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  mediaAssetId!: string;

  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(280)
  altText?: string | null;
}

export class AttachShopMediaDto {
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  mediaAssetId!: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(280)
  altText?: string | null;
}

export class ReorderEntityMediaDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MEDIA_MAX_COLLECTION_ITEMS)
  @IsString({ each: true })
  mediaIds!: string[];
}

export class OwnListMediaQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @IsOptional()
  @IsEnum(MediaPurpose)
  purpose?: MediaPurpose;

  @IsOptional()
  @IsEnum(MediaLifecycleStatus)
  lifecycleStatus?: MediaLifecycleStatus;

  @IsOptional()
  @IsEnum(MediaModerationStatus)
  moderationStatus?: MediaModerationStatus;
}

export class AdminListMediaQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @IsOptional()
  @IsEnum(MediaPurpose)
  purpose?: MediaPurpose;

  @IsOptional()
  @IsEnum(MediaLifecycleStatus)
  lifecycleStatus?: MediaLifecycleStatus;

  @IsOptional()
  @IsEnum(MediaModerationStatus)
  moderationStatus?: MediaModerationStatus;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  ownerUserId?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  sellerProfileId?: string;
}

export class AdminMediaModerationReasonDto {
  @Transform(trimString)
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}

export class AdminMediaOptionalReasonDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason?: string;
}

export class AdminMediaCleanupDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}
