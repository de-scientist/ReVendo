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
import type { BuyerFulfillmentResponse, CollectionCodeResponse } from '@revendo/contracts';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import {
  ConfigureFulfillmentDto,
  ConfirmReceiptDto,
  ReportFulfillmentExceptionDto,
} from './fulfillment.dto';
import { FulfillmentService } from './fulfillment.service';

@Controller('orders/:orderId/fulfillment')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('BUYER')
export class BuyerFulfillmentController {
  constructor(private readonly fulfillmentService: FulfillmentService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getBuyerFulfillment(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
  ): Promise<BuyerFulfillmentResponse> {
    return this.fulfillmentService.getBuyerFulfillment(auth.user.id, orderId);
  }

  @Post('configure')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  configureFulfillment(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
    @Body() dto: ConfigureFulfillmentDto,
  ): Promise<BuyerFulfillmentResponse> {
    return this.fulfillmentService.configureBuyerFulfillment(auth.user.id, orderId, dto);
  }

  @Post('collection-code')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  generateCollectionCode(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
  ): Promise<CollectionCodeResponse> {
    return this.fulfillmentService.generateBuyerCollectionCode(auth.user.id, orderId);
  }

  @Post('confirm-receipt')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  confirmReceipt(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
    @Body() dto: ConfirmReceiptDto,
  ): Promise<BuyerFulfillmentResponse> {
    return this.fulfillmentService.confirmBuyerReceipt(auth.user.id, orderId, dto);
  }

  @Post('report-exception')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  reportException(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
    @Body() dto: ReportFulfillmentExceptionDto,
  ): Promise<BuyerFulfillmentResponse> {
    return this.fulfillmentService.reportBuyerException(auth.user.id, orderId, dto);
  }
}
