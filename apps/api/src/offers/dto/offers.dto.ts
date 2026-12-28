import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  ProductOfferCondition,
  ProductOfferStatus,
  ReturnPolicyType,
  WarrantyType,
} from '@prisma/client';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateOfferDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  productId!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  vendorSku!: string;

  @Transform(trimString)
  @IsString()
  @Matches(/^(0|[1-9]\d*)$/, { message: 'priceMinor must be a non-negative integer string' })
  priceMinor!: string;

  @IsOptional()
  @Transform(trimString)
  @IsIn(['KES'])
  currency?: 'KES';

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stockQuantity!: number;

  @IsEnum(ProductOfferCondition)
  condition!: ProductOfferCondition;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  offerTitle?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  offerDescription?: string | null;

  @IsEnum(WarrantyType)
  warrantyType!: WarrantyType;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(120)
  warrantyDurationMonths?: number | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  warrantyDescription?: string | null;

  @IsEnum(ReturnPolicyType)
  returnPolicyType!: ReturnPolicyType;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  returnWindowDays?: number | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  returnPolicyDescription?: string | null;
}

export class UpdateOfferDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  vendorSku?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Matches(/^(0|[1-9]\d*)$/, { message: 'priceMinor must be a non-negative integer string' })
  priceMinor?: string;

  @IsOptional()
  @Transform(trimString)
  @IsIn(['KES'])
  currency?: 'KES';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stockQuantity?: number;

  @IsOptional()
  @IsEnum(ProductOfferCondition)
  condition?: ProductOfferCondition;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  offerTitle?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  offerDescription?: string | null;

  @IsOptional()
  @IsEnum(WarrantyType)
  warrantyType?: WarrantyType;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(120)
  warrantyDurationMonths?: number | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  warrantyDescription?: string | null;

  @IsOptional()
  @IsEnum(ReturnPolicyType)
  returnPolicyType?: ReturnPolicyType;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  returnWindowDays?: number | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  returnPolicyDescription?: string | null;
}

export class ArchiveOfferDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason?: string;
}

export class AdminOfferModerationReasonDto {
  @Transform(trimString)
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}

export class AdminOfferOptionalReasonDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason?: string;
}

export class VendorListOffersQueryDto {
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
  @IsEnum(ProductOfferStatus)
  status?: ProductOfferStatus;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  productId?: string;

  @IsOptional()
  @IsEnum(ProductOfferCondition)
  condition?: ProductOfferCondition;

  @IsOptional()
  @IsIn(['newest', 'oldest', 'price_asc', 'price_desc', 'stock_asc', 'stock_desc'])
  sort?: 'newest' | 'oldest' | 'price_asc' | 'price_desc' | 'stock_asc' | 'stock_desc';
}

export class AdminListOffersQueryDto {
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
  @IsEnum(ProductOfferStatus)
  status?: ProductOfferStatus;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  productId?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  shopId?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  sellerProfileId?: string;

  @IsOptional()
  @IsEnum(ProductOfferCondition)
  condition?: ProductOfferCondition;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsIn(['newest', 'oldest', 'price_asc', 'price_desc'])
  sort?: 'newest' | 'oldest' | 'price_asc' | 'price_desc';
}

export class PublicListProductOffersQueryDto {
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
  @IsEnum(ProductOfferCondition)
  condition?: ProductOfferCondition;

  @IsOptional()
  @IsIn(['price_asc', 'price_desc', 'newest'])
  sort?: 'price_asc' | 'price_desc' | 'newest';
}
