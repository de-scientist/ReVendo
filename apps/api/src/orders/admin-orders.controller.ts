import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type {
  AdminCheckoutGroupDetail,
  AdminCheckoutGroupListResponse,
} from '@revendo/contracts';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { RequireAdminPermissions } from '../authorization/admin-permissions.decorator';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { AdminOrdersService } from './admin-orders.service';

@Controller('admin/orders')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
export class AdminOrdersController {
  constructor(private readonly adminOrdersService: AdminOrdersService) {}

  @Get()
  @RequireAdminPermissions('ADMIN_ORDER_READ')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listOrders(@Query() query: Record<string, unknown>): Promise<AdminCheckoutGroupListResponse> {
    return this.adminOrdersService.listCheckoutGroups(query);
  }

  @Get(':checkoutGroupId')
  @RequireAdminPermissions('ADMIN_ORDER_READ')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getOrderDetail(
    @Param('checkoutGroupId') checkoutGroupId: string,
  ): Promise<AdminCheckoutGroupDetail> {
    return this.adminOrdersService.getCheckoutGroupDetail(checkoutGroupId);
  }
}
