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
import type { DisputeEvidenceSummary, DisputeListResponse } from '@revendo/contracts';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { ListDisputesQueryDto, SubmitDisputeEvidenceDto } from './disputes.dto';
import { DisputesService } from './disputes.service';

@Controller('vendors/me/disputes')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('VENDOR')
export class VendorDisputesController {
  constructor(private readonly disputesService: DisputesService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listDisputes(
    @CurrentAuth() auth: AuthenticatedContext,
    @Query() query: ListDisputesQueryDto,
  ): Promise<DisputeListResponse> {
    return this.disputesService.listVendorDisputes(auth.user.id, query);
  }

  @Post(':disputeId/evidence')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  submitEvidence(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('disputeId') disputeId: string,
    @Body() dto: SubmitDisputeEvidenceDto,
  ): Promise<DisputeEvidenceSummary> {
    return this.disputesService.submitEvidence(auth.user.id, 'VENDOR', disputeId, dto);
  }
}
