import {
  Body,
  Controller,
  Delete,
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
import type {
  AdminProductListResponse,
  EntityMediaItem,
  ProductResponse,
} from '@revendo/contracts';
import type { Request } from 'express';
import type { RequestMetadata } from '../auth/auth.service';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireAdminPermissions } from '../authorization/admin-permissions.decorator';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import {
  AttachEntityMediaDto,
  ReorderEntityMediaDto,
} from '../media/dto/media.dto';
import { EntityMediaService } from '../media/entity-media.service';
import {
  AdminListProductsQueryDto,
  CreateProductDto,
  UpdateProductDto,
} from './dto/catalogue.dto';
import { ProductsService } from './products.service';

@Controller('admin/products')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
@RequireAdminPermissions('ADMIN_CATALOGUE_READ')
export class AdminProductsController {
  constructor(
    private readonly productsService: ProductsService,
    private readonly entityMediaService: EntityMediaService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  createProduct(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: CreateProductDto,
    @Req() req: Request,
  ): Promise<ProductResponse> {
    return this.productsService.createProduct(auth.user.id, dto, extractMeta(req));
  }

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  listProducts(
    @Query() query: AdminListProductsQueryDto,
  ): Promise<AdminProductListResponse> {
    return this.productsService.listProductsAdmin(query);
  }

  @Get(':productId')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  getProduct(@Param('productId') productId: string): Promise<ProductResponse> {
    return this.productsService.getProductAdmin(productId);
  }

  @Patch(':productId')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  updateProduct(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('productId') productId: string,
    @Body() dto: UpdateProductDto,
    @Req() req: Request,
  ): Promise<ProductResponse> {
    return this.productsService.updateProduct(
      auth.user.id,
      productId,
      dto,
      extractMeta(req),
    );
  }

  @Post(':productId/publish')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  publishProduct(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('productId') productId: string,
    @Req() req: Request,
  ): Promise<ProductResponse> {
    return this.productsService.publishProduct(auth.user.id, productId, extractMeta(req));
  }

  @Post(':productId/archive')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  archiveProduct(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('productId') productId: string,
    @Req() req: Request,
  ): Promise<ProductResponse> {
    return this.productsService.archiveProduct(auth.user.id, productId, extractMeta(req));
  }

  @Post(':productId/media')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  attachProductMedia(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('productId') productId: string,
    @Body() dto: AttachEntityMediaDto,
    @Req() req: Request,
  ): Promise<EntityMediaItem[]> {
    return this.entityMediaService.attachProductMedia(
      auth.user.id,
      productId,
      dto,
      extractMeta(req),
    );
  }

  @Patch(':productId/media/reorder')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  reorderProductMedia(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('productId') productId: string,
    @Body() dto: ReorderEntityMediaDto,
    @Req() req: Request,
  ): Promise<EntityMediaItem[]> {
    return this.entityMediaService.reorderProductMedia(
      auth.user.id,
      productId,
      dto,
      extractMeta(req),
    );
  }

  @Post(':productId/media/:mediaId/primary')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  setPrimaryProductMedia(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('productId') productId: string,
    @Param('mediaId') mediaId: string,
    @Req() req: Request,
  ): Promise<EntityMediaItem[]> {
    return this.entityMediaService.setPrimaryProductMedia(
      auth.user.id,
      productId,
      mediaId,
      extractMeta(req),
    );
  }

  @Delete(':productId/media/:mediaId')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  detachProductMedia(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('productId') productId: string,
    @Param('mediaId') mediaId: string,
    @Req() req: Request,
  ): Promise<EntityMediaItem[]> {
    return this.entityMediaService.detachProductMedia(
      auth.user.id,
      productId,
      mediaId,
      extractMeta(req),
    );
  }
}

function extractMeta(req: Request): RequestMetadata {
  const userAgentHeader = req.headers['user-agent'];
  const userAgent =
    typeof userAgentHeader === 'string' ? userAgentHeader.slice(0, 512) : undefined;
  const ip = typeof req.ip === 'string' ? req.ip.slice(0, 64) : undefined;
  return { ip, userAgent };
}
