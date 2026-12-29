import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AdminProductListResponse } from '@revendo/contracts';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { AdminListProductsQueryDto } from './dto/catalogue.dto';
import { ProductsService } from './products.service';

@Controller('vendors/me/catalogue')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('VENDOR')
export class VendorCatalogueController {
  constructor(private readonly productsService: ProductsService) {}

  @Get('products')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  listPublishedProducts(
    @Query() query: AdminListProductsQueryDto,
  ): Promise<AdminProductListResponse> {
    return this.productsService.listPublishedProductsForVendor(query);
  }
}
