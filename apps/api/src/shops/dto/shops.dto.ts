import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ProductOfferCondition, ShopStatus } from '@prisma/client';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateShopDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(80)
  slug?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(5)
  @MaxLength(280)
  shortDescription?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(10)
  @MaxLength(5000)
  description?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  logoMediaId?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  bannerMediaId?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  county?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  town?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsEmail()
  @MaxLength(255)
  publicEmail?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  publicPhone?: string | null;
}

export class UpdateShopDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(80)
  slug?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(5)
  @MaxLength(280)
  shortDescription?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(10)
  @MaxLength(5000)
  description?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  logoMediaId?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  bannerMediaId?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  county?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  town?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsEmail()
  @MaxLength(255)
  publicEmail?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  publicPhone?: string | null;
}

export class CloseShopDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason?: string;
}

export class SuspendShopDto {
  @Transform(trimString)
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}

export class ReactivateShopDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason?: string;
}

export class PublicListShopsQueryDto {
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
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  county?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  town?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsIn(['newest', 'name_asc', 'name_desc'])
  sort?: 'newest' | 'name_asc' | 'name_desc';
}

export class AdminListShopsQueryDto {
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
  @IsEnum(ShopStatus)
  status?: ShopStatus;
}

export class PublicPaginationQueryDto {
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
}

export class PublicShopProductsQueryDto {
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
  @Transform(trimString)
  @IsIn(['newest', 'price_asc', 'price_desc', 'name_asc'])
  sort?: 'newest' | 'price_asc' | 'price_desc' | 'name_asc';
}
