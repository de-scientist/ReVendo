import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  FinancialAccountType,
  FinancialHoldReason,
  FinancialHoldScope,
  FinancialHoldStatus,
  FinancialReconciliationStatus,
  FinancialReconciliationType,
  FinancialSourceDomain,
  JournalEntryStatus,
  NormalBalance,
  PayoutProvider,
  SettlementStatus,
} from '@prisma/client';

export class PaginationQueryDto {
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
}

export class CreateFinancialAccountDto {
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  code!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsEnum(FinancialAccountType)
  accountType!: FinancialAccountType;

  @IsEnum(NormalBalance)
  normalBalance!: NormalBalance;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsString()
  parentAccountId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

export class ListJournalsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(JournalEntryStatus)
  status?: JournalEntryStatus;

  @IsOptional()
  @IsEnum(FinancialSourceDomain)
  sourceDomain?: FinancialSourceDomain;

  @IsOptional()
  @IsString()
  sourceRecordId?: string;

  @IsOptional()
  @IsString()
  accountId?: string;

  @IsOptional()
  @IsString()
  sellerProfileId?: string;
}

export class ReverseJournalDto {
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(120)
  idempotencyKey!: string;
}

export class ListReconciliationsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(FinancialReconciliationStatus)
  status?: FinancialReconciliationStatus;

  @IsOptional()
  @IsEnum(FinancialReconciliationType)
  reconciliationType?: FinancialReconciliationType;
}

export class ResolveReconciliationDto {
  @IsEnum(['RESOLVED', 'MANUAL_REVIEW_REQUIRED'])
  status!: 'RESOLVED' | 'MANUAL_REVIEW_REQUIRED';

  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  resolutionNote!: string;
}

export class ListHoldsQueryDto {
  @IsOptional()
  @IsString()
  sellerProfileId?: string;

  @IsOptional()
  @IsEnum(FinancialHoldStatus)
  status?: FinancialHoldStatus;
}

export class CreateHoldDto {
  @IsString()
  @MinLength(1)
  sellerProfileId!: string;

  @IsOptional()
  @IsString()
  vendorOrderId?: string;

  @IsOptional()
  @IsString()
  settlementId?: string;

  @IsEnum(FinancialHoldReason)
  reason!: FinancialHoldReason;

  @IsEnum(FinancialHoldScope)
  scope!: FinancialHoldScope;

  @IsOptional()
  @IsString()
  @Matches(/^[1-9]\d*$/, { message: 'amountMinor must be a positive integer string' })
  amountMinor?: string;

  @IsString()
  @MinLength(5)
  @MaxLength(300)
  releaseCondition!: string;
}

export class ReleaseHoldDto {
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  releaseNote!: string;
}

export class ListSettlementsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  sellerProfileId?: string;

  @IsOptional()
  @IsEnum(SettlementStatus)
  status?: SettlementStatus;
}

export class CalculateSettlementDto {
  @IsString()
  @MinLength(1)
  sellerProfileId!: string;

  @IsOptional()
  @IsDateString()
  periodStart?: string;

  @IsOptional()
  @IsDateString()
  periodEnd?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(720)
  holdHoursOverride?: number;

  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(120)
  idempotencyKey?: string;
}

export class ApproveSettlementDto {
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  approvalNote!: string;
}

export class RejectSettlementDto {
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  rejectionReason!: string;
}

export class HoldSettlementDto {
  @IsEnum(FinancialHoldReason)
  reason!: FinancialHoldReason;

  @IsString()
  @MinLength(5)
  @MaxLength(300)
  releaseCondition!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[1-9]\d*$/, { message: 'amountMinor must be a positive integer string' })
  amountMinor?: string;
}

export class SimulatePayoutDto {
  @IsOptional()
  @IsEnum(PayoutProvider)
  provider?: PayoutProvider = PayoutProvider.SIMULATION;

  @IsOptional()
  @IsEnum(['SUCCEED', 'FAIL'])
  outcome?: 'SUCCEED' | 'FAIL' = 'SUCCEED';

  @IsString()
  @MinLength(8)
  @MaxLength(120)
  idempotencyKey!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class ListFinancialAuditQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  entityType?: string;

  @IsOptional()
  @IsString()
  entityId?: string;

  @IsOptional()
  @IsString()
  action?: string;
}
