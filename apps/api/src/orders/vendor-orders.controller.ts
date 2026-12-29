import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { VendorPortalOrderListResponse } from '@revendo/contracts';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { ListVendorOrdersQueryDto } from './dto/orders.dto';
import { OrdersService } from './orders.service';

@Controller('vendors/me/orders')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('VENDOR')
export class VendorOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listVendorOrders(
    @CurrentAuth() auth: AuthenticatedContext,
    @Query() query: ListVendorOrdersQueryDto,
  ): Promise<VendorPortalOrderListResponse> {
    return this.ordersService.listVendorOrdersForSeller(auth.user.id, query);
  }
}
