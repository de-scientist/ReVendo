import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { VendorFulfillmentResponse } from '@revendo/contracts';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import {
  DispatchFulfillmentDto,
  MarkDeliveredDto,
  OutForDeliveryDto,
  PrepareFulfillmentDto,
  ReadyFulfillmentDto,
  ReportFulfillmentExceptionDto,
  VerifyCollectionDto,
} from './fulfillment.dto';
import { FulfillmentService } from './fulfillment.service';

@Controller('vendors/me/orders/:orderId/fulfillment')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('VENDOR')
export class VendorFulfillmentController {
  constructor(private readonly fulfillmentService: FulfillmentService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getVendorFulfillment(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
  ): Promise<VendorFulfillmentResponse> {
    return this.fulfillmentService.getVendorFulfillment(auth.user.id, orderId);
  }

  @Post('prepare')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  prepare(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
    @Body() dto: PrepareFulfillmentDto,
  ): Promise<VendorFulfillmentResponse> {
    return this.fulfillmentService.prepareVendorFulfillment(auth.user.id, orderId, dto);
  }

  @Post('ready')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  ready(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
    @Body() dto: ReadyFulfillmentDto,
  ): Promise<VendorFulfillmentResponse> {
    return this.fulfillmentService.markVendorReady(auth.user.id, orderId, dto);
  }

  @Post('dispatch')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  dispatch(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
    @Body() dto: DispatchFulfillmentDto,
  ): Promise<VendorFulfillmentResponse> {
    return this.fulfillmentService.dispatchVendorDelivery(auth.user.id, orderId, dto);
  }

  @Post('out-for-delivery')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  outForDelivery(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
    @Body() dto: OutForDeliveryDto,
  ): Promise<VendorFulfillmentResponse> {
    return this.fulfillmentService.markVendorOutForDelivery(auth.user.id, orderId, dto);
  }

  @Post('delivered')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  delivered(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
    @Body() dto: MarkDeliveredDto,
  ): Promise<VendorFulfillmentResponse> {
    return this.fulfillmentService.markVendorDelivered(auth.user.id, orderId, dto);
  }

  @Post('verify-collection')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verifyCollection(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
    @Body() dto: VerifyCollectionDto,
  ): Promise<VendorFulfillmentResponse> {
    return this.fulfillmentService.verifyVendorCollection(auth.user.id, orderId, dto);
  }

  @Post('report-exception')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  reportException(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
    @Body() dto: ReportFulfillmentExceptionDto,
  ): Promise<VendorFulfillmentResponse> {
    return this.fulfillmentService.reportVendorException(auth.user.id, orderId, dto);
  }
}
