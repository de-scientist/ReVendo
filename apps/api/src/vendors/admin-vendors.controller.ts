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
import type {
  AdminVendorApplicationListResponse,
  AdminVendorDetailResponse,
  AdminVendorListResponse,
  SellerProfileSummary,
  VendorApplicationResponse,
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
  AdminListVendorApplicationsQueryDto,
  AdminListVendorsQueryDto,
  ReinstateVendorDto,
  RejectVendorApplicationDto,
  SuspendVendorDto,
} from './dto/vendors.dto';
import { VendorsService } from './vendors.service';

@Controller('admin/vendors')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
@RequireAdminPermissions('ADMIN_VENDOR_READ')
export class AdminVendorsController {
  constructor(private readonly vendorsService: VendorsService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listVendors(@Query() query: AdminListVendorsQueryDto): Promise<AdminVendorListResponse> {
    return this.vendorsService.listVendorsAdmin(query);
  }

  @Get('applications')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listApplications(
    @Query() query: AdminListVendorApplicationsQueryDto,
  ): Promise<AdminVendorApplicationListResponse> {
    return this.vendorsService.listApplicationsAdmin(query);
  }

  @Get('applications/:applicationId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getApplication(
    @Param('applicationId') applicationId: string,
  ): Promise<VendorApplicationResponse> {
    return this.vendorsService.getApplicationAdmin(applicationId);
  }

  @Get(':vendorId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getVendor(@Param('vendorId') vendorId: string): Promise<AdminVendorDetailResponse> {
    return this.vendorsService.getVendorAdmin(vendorId);
  }

  @Post('applications/:applicationId/approve')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_VENDOR_APPROVE')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  approveApplication(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('applicationId') applicationId: string,
    @Req() req: Request,
  ): Promise<VendorApplicationResponse> {
    return this.vendorsService.approveApplicationAdmin(
      auth.user.id,
      applicationId,
      extractMeta(req),
    );
  }

  @Post('applications/:applicationId/reject')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_VENDOR_REVIEW')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  rejectApplication(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('applicationId') applicationId: string,
    @Body() dto: RejectVendorApplicationDto,
    @Req() req: Request,
  ): Promise<VendorApplicationResponse> {
    return this.vendorsService.rejectApplicationAdmin(
      auth.user.id,
      applicationId,
      dto,
      extractMeta(req),
    );
  }

  @Post(':vendorId/suspend')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_VENDOR_SUSPEND')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  suspendVendor(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('vendorId') vendorId: string,
    @Body() dto: SuspendVendorDto,
    @Req() req: Request,
  ): Promise<SellerProfileSummary> {
    return this.vendorsService.suspendVendorAdmin(
      auth.user.id,
      vendorId,
      dto,
      extractMeta(req),
    );
  }

  @Post(':vendorId/reinstate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_VENDOR_SUSPEND')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  reinstateVendor(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('vendorId') vendorId: string,
    @Body() dto: ReinstateVendorDto,
    @Req() req: Request,
  ): Promise<SellerProfileSummary> {
    return this.vendorsService.reinstateVendorAdmin(
      auth.user.id,
      vendorId,
      dto,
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
