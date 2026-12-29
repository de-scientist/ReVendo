import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MAX_CART_ITEM_QUANTITY } from '@revendo/contracts';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class AddCartItemDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  productOfferId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_CART_ITEM_QUANTITY)
  quantity?: number;
}

export class UpdateCartItemDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_CART_ITEM_QUANTITY)
  quantity!: number;
}

export class AcknowledgeCartItemPriceDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Matches(/^\d+$/, { message: 'expectedUnitPriceMinor must be a non-negative integer string' })
  @MaxLength(20)
  expectedUnitPriceMinor?: string;
}
