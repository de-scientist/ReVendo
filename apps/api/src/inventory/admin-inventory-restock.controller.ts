import { Type } from 'class-transformer';
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { InventoryAdjustmentSummary } from '@revendo/contracts';
import { IsInt, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireAdminPermissions } from '../authorization/admin-permissions.decorator';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { InventoryRestockService } from './inventory-restock.service';

export class AuthorizeRestockDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  quantity!: number;

  @IsString()
  @MinLength(5)
  @MaxLength(500)
  authorizationNote!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(120)
  idempotencyKey!: string;
}

@Controller('admin/returns/items')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
@RequireAdminPermissions('ADMIN_RETURN_REVIEW')
export class AdminInventoryRestockController {
  constructor(private readonly restockService: InventoryRestockService) {}

  @Post(':returnItemId/restock')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  authorizeRestock(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnItemId') returnItemId: string,
    @Body() dto: AuthorizeRestockDto,
  ): Promise<InventoryAdjustmentSummary> {
    return this.restockService.authorizeRestock(auth.user.id, {
      returnItemId,
      quantity: dto.quantity,
      authorizationNote: dto.authorizationNote,
      idempotencyKey: dto.idempotencyKey,
    });
  }
}
