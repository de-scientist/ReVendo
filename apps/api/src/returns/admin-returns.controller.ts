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
import type {
  ReturnEvidenceSummary,
  ReturnRequestDetail,
  ReturnRequestListResponse,
} from '@revendo/contracts';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireAdminPermissions } from '../authorization/admin-permissions.decorator';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { AdminResolveReturnDto, ListReturnsQueryDto } from './returns.dto';
import { ReturnsService } from './returns.service';

@Controller('admin/returns')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
@RequireAdminPermissions('ADMIN_RETURN_READ')
export class AdminReturnsController {
  constructor(private readonly returnsService: ReturnsService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listReturns(@Query() query: ListReturnsQueryDto): Promise<ReturnRequestListResponse> {
    return this.returnsService.listAdminReturns(query);
  }

  @Get(':returnId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getReturn(@Param('returnId') returnId: string): Promise<ReturnRequestDetail> {
    return this.returnsService.getAdminReturn(returnId);
  }

  @Post(':returnId/resolve')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_RETURN_REVIEW')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  resolveReturn(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnId') returnId: string,
    @Body() dto: AdminResolveReturnDto,
  ): Promise<ReturnRequestDetail> {
    return this.returnsService.resolveAdminReturn(auth.user.id, returnId, dto);
  }

  @Get(':returnId/evidence/:evidenceId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getEvidence(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnId') returnId: string,
    @Param('evidenceId') evidenceId: string,
  ): Promise<ReturnEvidenceSummary> {
    return this.returnsService.getAuthorizedReturnEvidence(
      auth.user.id,
      'ADMIN',
      returnId,
      evidenceId,
    );
  }
}
