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
import { CategoryStatus } from '@prisma/client';
import type {
  AdminCategoryListResponse,
  CategoryAttributeDefinitionResponse,
  CategoryDetail,
  CategorySummary,
  CategoryTreeResponse,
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
import { CategoriesService } from './categories.service';
import {
  AdminListCategoriesQueryDto,
  CreateCategoryAttributeDefinitionDto,
  CreateCategoryDto,
  UpdateCategoryDto,
} from './dto/catalogue.dto';

@Controller('admin/categories')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
@RequireAdminPermissions('ADMIN_CATALOGUE_READ')
export class AdminCategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  createCategory(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: CreateCategoryDto,
    @Req() req: Request,
  ): Promise<CategorySummary> {
    return this.categoriesService.createCategory(auth.user.id, dto, extractMeta(req));
  }

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  listCategories(
    @Query() query: AdminListCategoriesQueryDto,
  ): Promise<AdminCategoryListResponse> {
    return this.categoriesService.listCategoriesAdmin(query);
  }

  @Get('tree')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  getCategoryTree(
    @Query('status') status?: CategoryStatus,
  ): Promise<CategoryTreeResponse> {
    return this.categoriesService.getCategoryTreeAdmin(status);
  }

  @Get(':categoryId')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  getCategory(@Param('categoryId') categoryId: string): Promise<CategoryDetail> {
    return this.categoriesService.getCategoryAdmin(categoryId);
  }

  @Patch(':categoryId')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  updateCategory(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('categoryId') categoryId: string,
    @Body() dto: UpdateCategoryDto,
    @Req() req: Request,
  ): Promise<CategorySummary> {
    return this.categoriesService.updateCategory(
      auth.user.id,
      categoryId,
      dto,
      extractMeta(req),
    );
  }

  @Post(':categoryId/activate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  activateCategory(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('categoryId') categoryId: string,
    @Req() req: Request,
  ): Promise<CategorySummary> {
    return this.categoriesService.activateCategory(
      auth.user.id,
      categoryId,
      extractMeta(req),
    );
  }

  @Post(':categoryId/archive')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  archiveCategory(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('categoryId') categoryId: string,
    @Req() req: Request,
  ): Promise<CategorySummary> {
    return this.categoriesService.archiveCategory(
      auth.user.id,
      categoryId,
      extractMeta(req),
    );
  }

  @Post(':categoryId/reactivate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  reactivateCategory(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('categoryId') categoryId: string,
    @Req() req: Request,
  ): Promise<CategorySummary> {
    return this.categoriesService.reactivateCategory(
      auth.user.id,
      categoryId,
      extractMeta(req),
    );
  }

  @Post(':categoryId/attributes')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_CATALOGUE_MODERATE')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  addAttributeDefinition(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('categoryId') categoryId: string,
    @Body() dto: CreateCategoryAttributeDefinitionDto,
    @Req() req: Request,
  ): Promise<CategoryAttributeDefinitionResponse> {
    return this.categoriesService.addAttributeDefinition(
      auth.user.id,
      categoryId,
      dto,
      extractMeta(req),
    );
  }

  @Get(':categoryId/attributes')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  listAttributeDefinitions(
    @Param('categoryId') categoryId: string,
  ): Promise<CategoryAttributeDefinitionResponse[]> {
    return this.categoriesService.listAttributeDefinitions(categoryId);
  }
}

function extractMeta(req: Request): RequestMetadata {
  const userAgentHeader = req.headers['user-agent'];
  const userAgent =
    typeof userAgentHeader === 'string' ? userAgentHeader.slice(0, 512) : undefined;
  const ip = typeof req.ip === 'string' ? req.ip.slice(0, 64) : undefined;
  return { ip, userAgent };
}
