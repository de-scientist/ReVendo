import { Type } from 'class-transformer';
import {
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
  DisputeCategory,
  DisputeEvidenceVisibility,
  DisputeResolutionOutcome,
  DisputeStatus,
  ReturnEvidenceType,
} from '@prisma/client';

export class CreateDisputeDto {
  @IsEnum(DisputeCategory)
  category!: DisputeCategory;

  @IsString()
  @MinLength(5)
  @MaxLength(200)
  title!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  description!: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  fulfillmentId?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  returnRequestId?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  refundId?: string;
}

export class SubmitDisputeEvidenceDto {
  @IsEnum(ReturnEvidenceType)
  evidenceType!: ReturnEvidenceType;

  @IsOptional()
  @IsEnum(DisputeEvidenceVisibility)
  visibility?: DisputeEvidenceVisibility;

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

export class EscalateDisputeDto {
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  reason!: string;
}

export class ResolveDisputeDto {
  @IsEnum(DisputeResolutionOutcome)
  outcome!: DisputeResolutionOutcome;

  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  rationale!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  financialConsequence!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  returnConsequence!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  inventoryConsequence!: string;

  @IsOptional()
  @IsBoolean()
  appealEligible?: boolean = true;
}

export class ListDisputesQueryDto {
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
  @IsEnum(DisputeStatus)
  status?: DisputeStatus;
}
