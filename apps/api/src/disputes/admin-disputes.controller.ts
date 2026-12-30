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
  DisputeDetail,
  DisputeEvidenceSummary,
  DisputeListResponse,
} from '@revendo/contracts';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireAdminPermissions } from '../authorization/admin-permissions.decorator';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import {
  EscalateDisputeDto,
  ListDisputesQueryDto,
  ResolveDisputeDto,
  SubmitDisputeEvidenceDto,
} from './disputes.dto';
import { DisputesService } from './disputes.service';

@Controller('admin/disputes')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
@RequireAdminPermissions('ADMIN_DISPUTE_READ')
export class AdminDisputesController {
  constructor(private readonly disputesService: DisputesService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listDisputes(@Query() query: ListDisputesQueryDto): Promise<DisputeListResponse> {
    return this.disputesService.listAdminDisputes(query);
  }

  @Get(':disputeId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getDispute(@Param('disputeId') disputeId: string): Promise<DisputeDetail> {
    return this.disputesService.getAdminDispute(disputeId);
  }

  @Post(':disputeId/escalate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_DISPUTE_RESOLVE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  escalateDispute(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('disputeId') disputeId: string,
    @Body() dto: EscalateDisputeDto,
  ): Promise<DisputeDetail> {
    return this.disputesService.escalateAdminDispute(auth.user.id, disputeId, dto);
  }

  @Post(':disputeId/resolve')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_DISPUTE_RESOLVE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  resolveDispute(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('disputeId') disputeId: string,
    @Body() dto: ResolveDisputeDto,
  ): Promise<DisputeDetail> {
    return this.disputesService.resolveAdminDispute(auth.user.id, disputeId, dto);
  }

  @Post(':disputeId/evidence')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @RequireAdminPermissions('ADMIN_DISPUTE_RESOLVE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  submitEvidence(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('disputeId') disputeId: string,
    @Body() dto: SubmitDisputeEvidenceDto,
  ): Promise<DisputeEvidenceSummary> {
    return this.disputesService.submitEvidence(auth.user.id, 'ADMIN', disputeId, dto);
  }
}
