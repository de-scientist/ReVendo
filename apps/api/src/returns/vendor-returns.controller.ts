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
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import {
  ApproveReturnDto,
  InspectReturnDto,
  ListReturnsQueryDto,
  ReceiveReturnDto,
  RejectReturnDto,
  RequestReturnInfoDto,
  SubmitReturnEvidenceDto,
} from './returns.dto';
import { ReturnsService } from './returns.service';

@Controller('vendors/me/returns')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('VENDOR')
export class VendorReturnsController {
  constructor(private readonly returnsService: ReturnsService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listReturns(
    @CurrentAuth() auth: AuthenticatedContext,
    @Query() query: ListReturnsQueryDto,
  ): Promise<ReturnRequestListResponse> {
    return this.returnsService.listVendorReturns(auth.user.id, query);
  }

  @Get(':returnId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getReturn(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnId') returnId: string,
  ): Promise<ReturnRequestDetail> {
    return this.returnsService.getVendorReturn(auth.user.id, returnId);
  }

  @Post(':returnId/request-information')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  requestInformation(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnId') returnId: string,
    @Body() dto: RequestReturnInfoDto,
  ): Promise<ReturnRequestDetail> {
    return this.returnsService.requestVendorInformation(auth.user.id, returnId, dto);
  }

  @Post(':returnId/approve')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  approve(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnId') returnId: string,
    @Body() dto: ApproveReturnDto,
  ): Promise<ReturnRequestDetail> {
    return this.returnsService.approveVendorReturn(auth.user.id, returnId, dto);
  }

  @Post(':returnId/reject')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  reject(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnId') returnId: string,
    @Body() dto: RejectReturnDto,
  ): Promise<ReturnRequestDetail> {
    return this.returnsService.rejectVendorReturn(auth.user.id, returnId, dto);
  }

  @Post(':returnId/receive')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  receive(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnId') returnId: string,
    @Body() dto: ReceiveReturnDto,
  ): Promise<ReturnRequestDetail> {
    return this.returnsService.receiveVendorReturn(auth.user.id, returnId, dto);
  }

  @Post(':returnId/inspect')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  inspect(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnId') returnId: string,
    @Body() dto: InspectReturnDto,
  ): Promise<ReturnRequestDetail> {
    return this.returnsService.inspectVendorReturn(auth.user.id, returnId, dto);
  }

  @Post(':returnId/evidence')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  submitEvidence(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('returnId') returnId: string,
    @Body() dto: SubmitReturnEvidenceDto,
  ): Promise<ReturnEvidenceSummary> {
    return this.returnsService.submitReturnEvidence(auth.user.id, 'VENDOR', returnId, dto);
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
      'VENDOR',
      returnId,
      evidenceId,
    );
  }
}
