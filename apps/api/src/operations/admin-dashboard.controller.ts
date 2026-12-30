import { Controller, Get, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AdminDashboardSummary } from '@revendo/contracts';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireAdminPermissions } from '../authorization/admin-permissions.decorator';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { AdminDashboardService } from './admin-dashboard.service';

@Controller('admin/dashboard')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
export class AdminDashboardController {
  constructor(private readonly dashboardService: AdminDashboardService) {}

  @Get()
  @RequireAdminPermissions('ADMIN_PLATFORM_READ')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getSummary(@CurrentAuth() auth: AuthenticatedContext): Promise<AdminDashboardSummary> {
    return this.dashboardService.getDashboardSummary(auth.user);
  }
}
