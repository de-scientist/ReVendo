import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AdminShopListResponse, VendorShopResponse } from '@revendo/contracts';
import type { Request } from 'express';
import type { RequestMetadata } from '../auth/auth.service';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireAdminPermissions } from '../authorization/admin-permissions.decorator';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { AdminListShopsQueryDto, ReactivateShopDto, SuspendShopDto } from './dto/shops.dto';
import { ShopsService } from './shops.service';

@Controller('admin/shops')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
@RequireAdminPermissions('ADMIN_VENDOR_READ')
export class AdminShopsController {
  constructor(private readonly shopsService: ShopsService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listShops(@Query() query: AdminListShopsQueryDto): Promise<AdminShopListResponse> {
    return this.shopsService.listShopsAdmin(query);
  }

  @Get(':shopId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getShop(@Param('shopId') shopId: string): Promise<VendorShopResponse> {
    return this.shopsService.getShopAdmin(shopId);
  }

  @Post(':shopId/suspend')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_VENDOR_SUSPEND')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  suspendShop(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('shopId') shopId: string,
    @Body() dto: SuspendShopDto,
    @Req() req: Request,
  ): Promise<VendorShopResponse> {
    return this.shopsService.suspendShopAdmin(auth.user.id, shopId, dto, extractMeta(req));
  }

  @Post(':shopId/reactivate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_VENDOR_SUSPEND')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  reactivateShop(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('shopId') shopId: string,
    @Body() dto: ReactivateShopDto,
    @Req() req: Request,
  ): Promise<VendorShopResponse> {
    return this.shopsService.reactivateShopAdmin(auth.user.id, shopId, dto, extractMeta(req));
  }
}

function extractMeta(req: Request): RequestMetadata {
  const userAgentHeader = req.headers['user-agent'];
  const userAgent =
    typeof userAgentHeader === 'string' ? userAgentHeader.slice(0, 512) : undefined;
  const ip = typeof req.ip === 'string' ? req.ip.slice(0, 64) : undefined;
  return { ip, userAgent };
}
