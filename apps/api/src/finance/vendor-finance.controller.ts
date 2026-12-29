import {
  Controller,
  ForbiddenException,
  Get,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JournalEntryStatus } from '@prisma/client';
import { SessionAuthGuard, type AuthenticatedRequest } from '../auth/session-auth.guard';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { PrismaService } from '../database/prisma.service';
import { ListSettlementsQueryDto, PaginationQueryDto } from './finance.dto';
import { JournalEntryService } from './journal-entry.service';
import { SettlementService } from './settlement.service';
import { VendorPayableService } from './vendor-payable.service';

@Controller('vendors/me/finance')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('VENDOR')
export class VendorFinanceController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vendorPayableService: VendorPayableService,
    private readonly journalEntryService: JournalEntryService,
    private readonly settlementService: SettlementService,
  ) {}

  private async resolveSellerProfileId(userId: string): Promise<string> {
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!seller) {
      throw new ForbiddenException('Seller profile required for vendor finance access.');
    }
    return seller.id;
  }

  @Get('summary')
  async getSummary(@CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>) {
    const sellerProfileId = await this.resolveSellerProfileId(auth.user.id);
    const [balance, activeHolds] = await Promise.all([
      this.vendorPayableService.getVendorBalanceSummary(sellerProfileId),
      this.settlementService.listHolds({ sellerProfileId, status: 'ACTIVE' }),
    ]);
    return { balance, activeHolds };
  }

  @Get('ledger')
  async getLedger(
    @CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>,
    @Query() query: PaginationQueryDto,
  ) {
    const sellerProfileId = await this.resolveSellerProfileId(auth.user.id);
    return this.journalEntryService.listJournals({
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 20,
      status: JournalEntryStatus.POSTED,
      sellerProfileId,
    });
  }

  @Get('settlements')
  async listSettlements(
    @CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>,
    @Query() query: ListSettlementsQueryDto,
  ) {
    const sellerProfileId = await this.resolveSellerProfileId(auth.user.id);
    return this.settlementService.listSettlements({
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 20,
      sellerProfileId,
      status: query.status,
    });
  }

  @Get('settlements/:settlementId')
  async getSettlement(
    @CurrentAuth() auth: NonNullable<AuthenticatedRequest['auth']>,
    @Param('settlementId') settlementId: string,
  ) {
    const sellerProfileId = await this.resolveSellerProfileId(auth.user.id);
    return this.settlementService.getSettlementDetail(settlementId, sellerProfileId);
  }
}
