import { Type } from 'class-transformer';
import {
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
import {
  FulfillmentExceptionCategory,
  FulfillmentExceptionStatus,
  FulfillmentMethod,
  FulfillmentStatus,
} from '@prisma/client';

export class DeliveryAddressDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  recipientName!: string;

  @IsString()
  @MinLength(7)
  @MaxLength(25)
  recipientPhone!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  county!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  town!: string;

  @IsString()
  @MinLength(4)
  @MaxLength(255)
  addressLine!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  deliveryNotes?: string;
}

export class ConfigureFulfillmentDto {
  @IsEnum(FulfillmentMethod)
  method!: FulfillmentMethod;

  @IsOptional()
  @ValidateNested()
  @Type(() => DeliveryAddressDto)
  deliveryAddress?: DeliveryAddressDto;
}

export class PrepareFulfillmentDto {
  @IsOptional()
  @IsEnum(FulfillmentMethod)
  method?: FulfillmentMethod;

  @IsOptional()
  @ValidateNested()
  @Type(() => DeliveryAddressDto)
  deliveryAddress?: DeliveryAddressDto;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class ReadyFulfillmentDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  pickupInstructions?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class DispatchFulfillmentDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  carrierName!: string;

  @IsOptional()
  @IsString()
  @MinLength(4)
  @MaxLength(40)
  carrierContact?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  trackingReference?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(255)
  handoverEvidenceRef!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class OutForDeliveryDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  trackingReference?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  evidenceReference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class MarkDeliveredDto {
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  evidenceReference!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class VerifyCollectionDto {
  @IsString()
  @MinLength(6)
  @MaxLength(32)
  collectionCode!: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  evidenceReference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class ConfirmReceiptDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class ReportFulfillmentExceptionDto {
  @IsEnum(FulfillmentExceptionCategory)
  category!: FulfillmentExceptionCategory;

  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  description!: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  evidenceReference?: string;
}

export class ResolveFulfillmentExceptionDto {
  @IsEnum(['RESOLVE', 'DISMISS'])
  decision!: 'RESOLVE' | 'DISMISS';

  @IsString()
  @MinLength(5)
  @MaxLength(500)
  resolutionNote!: string;

  @IsOptional()
  @IsEnum(FulfillmentStatus)
  restoreStatus?: FulfillmentStatus;
}

export class AdminListFulfillmentsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  pageSize?: number;

  @IsOptional()
  @IsEnum(FulfillmentStatus)
  status?: FulfillmentStatus;

  @IsOptional()
  @IsEnum(FulfillmentMethod)
  method?: FulfillmentMethod;

  @IsOptional()
  @IsEnum(FulfillmentExceptionStatus)
  exceptionStatus?: FulfillmentExceptionStatus;
}
