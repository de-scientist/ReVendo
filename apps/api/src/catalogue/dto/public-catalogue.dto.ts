import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ProductOfferCondition } from '@prisma/client';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const parseOptionalBool = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === 'true' || lower === '1') return true;
    if (lower === 'false' || lower === '0') return false;
  }
  return value;
};

export class PublicListProductsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  pageSize?: number;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  categoryId?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(140)
  categorySlug?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  brandId?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  brandSlug?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Matches(/^(0|[1-9]\d*)$/, {
    message: 'minPriceMinor must be a non-negative integer string',
  })
  minPriceMinor?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Matches(/^(0|[1-9]\d*)$/, {
    message: 'maxPriceMinor must be a non-negative integer string',
  })
  maxPriceMinor?: string;

  @IsOptional()
  @IsEnum(ProductOfferCondition)
  condition?: ProductOfferCondition;

  @IsOptional()
  @Transform(parseOptionalBool)
  @IsBoolean()
  inStock?: boolean;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  shopId?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(80)
  shopSlug?: string;

  @IsOptional()
  @Transform(trimString)
  @IsIn(['relevance', 'newest', 'price_asc', 'price_desc', 'name_asc'])
  sort?: 'relevance' | 'newest' | 'price_asc' | 'price_desc' | 'name_asc';
}

export class PublicListBrandsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  categoryId?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(140)
  categorySlug?: string;
}
