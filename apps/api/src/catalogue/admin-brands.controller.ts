import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AdminBrandListResponse, BrandResponse } from '@revendo/contracts';
import type { Request } from 'express';
import type { RequestMetadata } from '../auth/auth.service';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireAdminPermissions } from '../authorization/admin-permissions.decorator';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { BrandsService } from './brands.service';
import {
  AdminListBrandsQueryDto,
  CreateBrandDto,
  UpdateBrandDto,
} from './dto/catalogue.dto';

@Controller('admin/brands')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
@RequireAdminPermissions('ADMIN_CATALOGUE_READ')
export class AdminBrandsController {
  constructor(private readonly brandsService: BrandsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  createBrand(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: CreateBrandDto,
    @Req() req: Request,
  ): Promise<BrandResponse> {
    return this.brandsService.createBrand(auth.user.id, dto, extractMeta(req));
  }

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  listBrands(@Query() query: AdminListBrandsQueryDto): Promise<AdminBrandListResponse> {
    return this.brandsService.listBrandsAdmin(query);
  }

  @Get(':brandId')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  getBrand(@Param('brandId') brandId: string): Promise<BrandResponse> {
    return this.brandsService.getBrandAdmin(brandId);
  }

  @Patch(':brandId')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  updateBrand(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('brandId') brandId: string,
    @Body() dto: UpdateBrandDto,
    @Req() req: Request,
  ): Promise<BrandResponse> {
    return this.brandsService.updateBrand(auth.user.id, brandId, dto, extractMeta(req));
  }
}

function extractMeta(req: Request): RequestMetadata {
  const userAgentHeader = req.headers['user-agent'];
  const userAgent =
    typeof userAgentHeader === 'string' ? userAgentHeader.slice(0, 512) : undefined;
  const ip = typeof req.ip === 'string' ? req.ip.slice(0, 64) : undefined;
  return { ip, userAgent };
}
