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
import type {
  BuyerVendorOrderResponse,
  CheckoutGroupDetail,
  CheckoutGroupListResponse,
} from '@revendo/contracts';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import {
  CancelOrderDto,
  ConvertQuoteToOrderDto,
  ListBuyerOrdersQueryDto,
} from './dto/orders.dto';
import { OrdersService } from './orders.service';

@Controller()
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('BUYER')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post('checkout/quotes/:quoteId/convert')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  convertQuote(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('quoteId') quoteId: string,
    @Body() _dto: ConvertQuoteToOrderDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<CheckoutGroupDetail> {
    return this.ordersService.convertQuoteToOrder(auth.user.id, quoteId, idempotencyKey);
  }

  @Get('orders')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listBuyerOrders(
    @CurrentAuth() auth: AuthenticatedContext,
    @Query() query: ListBuyerOrdersQueryDto,
  ): Promise<CheckoutGroupListResponse> {
    return this.ordersService.listBuyerOrders(auth.user.id, query);
  }

  @Get('orders/groups/:checkoutGroupId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getCheckoutGroup(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('checkoutGroupId') checkoutGroupId: string,
  ): Promise<CheckoutGroupDetail> {
    return this.ordersService.getCheckoutGroup(auth.user.id, checkoutGroupId);
  }

  @Post('orders/groups/:checkoutGroupId/cancel')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  cancelCheckoutGroup(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('checkoutGroupId') checkoutGroupId: string,
    @Body() dto: CancelOrderDto,
  ): Promise<CheckoutGroupDetail> {
    return this.ordersService.cancelCheckoutGroup(auth.user.id, checkoutGroupId, dto);
  }

  @Get('orders/:orderId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getBuyerVendorOrder(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
  ): Promise<BuyerVendorOrderResponse> {
    return this.ordersService.getBuyerVendorOrder(auth.user.id, orderId);
  }

  @Post('orders/:orderId/cancel')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  cancelVendorOrder(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('orderId') orderId: string,
    @Body() dto: CancelOrderDto,
  ): Promise<BuyerVendorOrderResponse> {
    return this.ordersService.cancelVendorOrder(auth.user.id, orderId, dto);
  }
}
