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
import { RefundProvider, RefundStatus } from '@prisma/client';
import type { RefundSimulationMode } from './refund-execution.adapter';

export class CreateRefundItemDto {
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  orderItemId!: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  returnItemId?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  quantity!: number;
}

export class CreateRefundDto {
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  vendorOrderId!: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  returnRequestId?: string;

  @IsString()
  @MinLength(3)
  @MaxLength(120)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  explanation?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CreateRefundItemDto)
  items!: CreateRefundItemDto[];
}

export class ApproveRefundDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  note?: string;
}

export class RejectRefundDto {
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}

export class AuthorizeRefundDto {
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  authorizationReason!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(120)
  idempotencyKey!: string;
}

export class ExecuteSimulationRefundDto {
  @IsOptional()
  @IsEnum(RefundProvider)
  provider?: RefundProvider = RefundProvider.SIMULATION;

  @IsOptional()
  @IsEnum(['SUCCEED', 'FAIL', 'DELAYED_PENDING', 'UNKNOWN_STATUS'])
  simulationMode?: RefundSimulationMode = 'SUCCEED';
}

export class ProcessRefundCallbackDto {
  @IsEnum(RefundProvider)
  provider!: RefundProvider;

  @IsString()
  @MinLength(3)
  @MaxLength(140)
  providerEventId!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(80)
  merchantReference!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  providerTransactionRef?: string;

  @IsEnum(['SUCCEEDED', 'FAILED', 'REVERSED', 'UNKNOWN'])
  status!: 'SUCCEEDED' | 'FAILED' | 'REVERSED' | 'UNKNOWN';

  @IsString()
  @MinLength(1)
  @MaxLength(30)
  observedAmountMinor!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(3)
  currency!: string;
}

export class ListRefundsQueryDto {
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
  @IsEnum(RefundStatus)
  status?: RefundStatus;
}
