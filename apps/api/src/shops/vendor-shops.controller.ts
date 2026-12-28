import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { VendorShopResponse } from '@revendo/contracts';
import type { Request } from 'express';
import type { RequestMetadata } from '../auth/auth.service';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { CloseShopDto, CreateShopDto, UpdateShopDto } from './dto/shops.dto';
import { ShopsService } from './shops.service';

@Controller('vendors/me/shop')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('VENDOR')
export class VendorShopsController {
  constructor(private readonly shopsService: ShopsService) {}

  @Post()
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  createOwnShop(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: CreateShopDto,
    @Req() req: Request,
  ): Promise<VendorShopResponse> {
    return this.shopsService.createOwnShop(auth.user.id, dto, extractMeta(req));
  }

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getOwnShop(@CurrentAuth() auth: AuthenticatedContext): Promise<VendorShopResponse> {
    return this.shopsService.getOwnShop(auth.user.id);
  }

  @Patch()
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  updateOwnShop(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: UpdateShopDto,
    @Req() req: Request,
  ): Promise<VendorShopResponse> {
    return this.shopsService.updateOwnShop(auth.user.id, dto, extractMeta(req));
  }

  @Post('publish')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  publishOwnShop(
    @CurrentAuth() auth: AuthenticatedContext,
    @Req() req: Request,
  ): Promise<VendorShopResponse> {
    return this.shopsService.publishOwnShop(auth.user.id, extractMeta(req));
  }

  @Post('close')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  closeOwnShop(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: CloseShopDto,
    @Req() req: Request,
  ): Promise<VendorShopResponse> {
    return this.shopsService.closeOwnShop(auth.user.id, dto, extractMeta(req));
  }
}

function extractMeta(req: Request): RequestMetadata {
  const userAgentHeader = req.headers['user-agent'];
  const userAgent =
    typeof userAgentHeader === 'string' ? userAgentHeader.slice(0, 512) : undefined;
  const ip = typeof req.ip === 'string' ? req.ip.slice(0, 64) : undefined;
  return { ip, userAgent };
}
