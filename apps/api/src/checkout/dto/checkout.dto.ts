import { CheckoutQuoteStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class CreateCheckoutQuoteDto {
  @IsOptional()
  @IsString()
  @MaxLength(30)
  cartId?: string;
}

export class RefreshCheckoutQuoteDto {}

export class CancelCheckoutQuoteDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
}

export class ListCheckoutQuotesQueryDto {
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
  @IsEnum(CheckoutQuoteStatus)
  status?: CheckoutQuoteStatus;
}
