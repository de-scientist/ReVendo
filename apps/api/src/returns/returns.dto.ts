import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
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
  ReturnEvidenceType,
  ReturnInspectionOutcome,
  ReturnReason,
  ReturnRequestStatus,
  ReturnRequestedResolution,
} from '@prisma/client';

export class CreateReturnItemDto {
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  orderItemId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  quantity!: number;
}

export class CreateReturnRequestDto {
  @IsEnum(ReturnReason)
  reason!: ReturnReason;

  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  explanation!: string;

  @IsEnum(ReturnRequestedResolution)
  requestedResolution!: ReturnRequestedResolution;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CreateReturnItemDto)
  items!: CreateReturnItemDto[];
}

export class WithdrawReturnDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  note?: string;
}

export class SubmitReturnEvidenceDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  returnItemId?: string;

  @IsEnum(ReturnEvidenceType)
  evidenceType!: ReturnEvidenceType;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  mediaAssetId?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(255)
  fileReference!: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  contentType?: string;

  @IsOptional()
  @IsString()
  @MinLength(16)
  @MaxLength(64)
  checksumSha256?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  description?: string;
}

export class DispatchReturnDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  carrierName?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  trackingReference!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RequestReturnInfoDto {
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  note!: string;
}

export class ApproveReturnItemDto {
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  returnItemId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  authorizedQuantity!: number;
}

export class ApproveReturnDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  note?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ApproveReturnItemDto)
  items?: ApproveReturnItemDto[];
}

export class RejectReturnDto {
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  reason!: string;
}

export class ReceiveReturnItemDto {
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  returnItemId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000)
  receivedQuantity!: number;
}

export class ReceiveReturnDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReceiveReturnItemDto)
  items!: ReceiveReturnItemDto[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class InspectReturnItemDto {
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  returnItemId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  inspectedQuantity!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000)
  acceptedQuantity!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000)
  rejectedQuantity!: number;

  @IsEnum(ReturnInspectionOutcome)
  inspectionOutcome!: ReturnInspectionOutcome;

  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  inspectionNote!: string;
}

export class InspectReturnDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => InspectReturnItemDto)
  items!: InspectReturnItemDto[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class AdminResolveReturnDto {
  @IsEnum(['APPROVE', 'REJECT', 'CLOSE'])
  decision!: 'APPROVE' | 'REJECT' | 'CLOSE';

  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  explanation!: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ApproveReturnItemDto)
  items?: ApproveReturnItemDto[];
}

export class ListReturnsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 20;

  @IsOptional()
  @IsEnum(ReturnRequestStatus)
  status?: ReturnRequestStatus;
}
