import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AdminFulfillmentDetail, AdminFulfillmentListResponse } from '@revendo/contracts';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireAdminPermissions } from '../authorization/admin-permissions.decorator';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import {
  AdminListFulfillmentsQueryDto,
  ResolveFulfillmentExceptionDto,
} from './fulfillment.dto';
import { FulfillmentService } from './fulfillment.service';

@Controller('admin/fulfillments')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
@RequireAdminPermissions('ADMIN_FULFILLMENT_READ')
export class AdminFulfillmentController {
  constructor(private readonly fulfillmentService: FulfillmentService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listFulfillments(
    @Query() query: AdminListFulfillmentsQueryDto,
  ): Promise<AdminFulfillmentListResponse> {
    return this.fulfillmentService.listAdminFulfillments(query);
  }

  @Get(':fulfillmentId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getFulfillmentDetail(
    @Param('fulfillmentId') fulfillmentId: string,
  ): Promise<AdminFulfillmentDetail> {
    return this.fulfillmentService.getAdminFulfillmentDetail(fulfillmentId);
  }

  @Post('exceptions/:exceptionId/resolve')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_FULFILLMENT_MANAGE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  resolveException(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('exceptionId') exceptionId: string,
    @Body() dto: ResolveFulfillmentExceptionDto,
  ): Promise<AdminFulfillmentDetail> {
    return this.fulfillmentService.resolveExceptionAdmin(auth.user.id, exceptionId, dto);
  }
}
