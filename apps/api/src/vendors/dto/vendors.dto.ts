import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { SellerStatus, VendorApplicationStatus } from '@prisma/client';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class SupportingDocumentDto {
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  label!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reference!: string;
}

export class CreateVendorApplicationDto {
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  businessName!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  businessDescription!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  businessLocation!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  county!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  town!: string;

  @IsOptional()
  @Transform(trimString)
  @IsEmail()
  @MaxLength(255)
  businessEmail?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  businessPhone?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  businessRegistrationNumber?: string | null;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SupportingDocumentDto)
  supportingDocuments?: SupportingDocumentDto[] | null;
}

export class UpdateVendorApplicationDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  businessName?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  businessDescription?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  businessLocation?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  county?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  town?: string;

  @IsOptional()
  @Transform(trimString)
  @IsEmail()
  @MaxLength(255)
  businessEmail?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  businessPhone?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  businessRegistrationNumber?: string | null;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SupportingDocumentDto)
  supportingDocuments?: SupportingDocumentDto[] | null;
}

export class RejectVendorApplicationDto {
  @Transform(trimString)
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}

export class SuspendVendorDto {
  @Transform(trimString)
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}

export class ReinstateVendorDto {
  @Transform(trimString)
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}

export class WithdrawVendorApplicationDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason?: string;
}

export class AdminListVendorApplicationsQueryDto {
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
  @IsEnum(VendorApplicationStatus)
  status?: VendorApplicationStatus;
}

export class AdminListVendorsQueryDto {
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
  @IsEnum(SellerStatus)
  status?: SellerStatus;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  search?: string;
}
