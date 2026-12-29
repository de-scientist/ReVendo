import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { CheckoutQuoteListResponse, CheckoutQuoteResponse } from '@revendo/contracts';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { CheckoutService } from './checkout.service';
import {
  CancelCheckoutQuoteDto,
  CreateCheckoutQuoteDto,
  ListCheckoutQuotesQueryDto,
} from './dto/checkout.dto';

@Controller('checkout/quotes')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('BUYER')
export class CheckoutController {
  constructor(private readonly checkoutService: CheckoutService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  createQuote(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: CreateCheckoutQuoteDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<CheckoutQuoteResponse> {
    return this.checkoutService.createQuote(auth.user.id, dto, idempotencyKey);
  }

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listQuotes(
    @CurrentAuth() auth: AuthenticatedContext,
    @Query() query: ListCheckoutQuotesQueryDto,
  ): Promise<CheckoutQuoteListResponse> {
    return this.checkoutService.listQuotes(auth.user.id, query);
  }

  @Get(':quoteId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getQuote(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('quoteId') quoteId: string,
  ): Promise<CheckoutQuoteResponse> {
    return this.checkoutService.getQuote(auth.user.id, quoteId);
  }

  @Post(':quoteId/refresh')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  refreshQuote(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('quoteId') quoteId: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<CheckoutQuoteResponse> {
    return this.checkoutService.refreshQuote(auth.user.id, quoteId, idempotencyKey);
  }

  @Post(':quoteId/cancel')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  cancelQuote(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('quoteId') quoteId: string,
    @Body() dto: CancelCheckoutQuoteDto,
  ): Promise<CheckoutQuoteResponse> {
    return this.checkoutService.cancelQuote(auth.user.id, quoteId, dto);
  }
}
