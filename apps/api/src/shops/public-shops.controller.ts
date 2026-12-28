import { Controller, Get, Param, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type {
  PublicShopDetail,
  PublicShopListResponse,
  PublicShopProductsResponse,
} from '@revendo/contracts';
import { PublicListShopsQueryDto, PublicShopProductsQueryDto } from './dto/shops.dto';
import { ShopsService } from './shops.service';

@Controller('shops')
export class PublicShopsController {
  constructor(private readonly shopsService: ShopsService) {}

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  listShops(@Query() query: PublicListShopsQueryDto): Promise<PublicShopListResponse> {
    return this.shopsService.listPublicShops(query);
  }

  @Get(':slug')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  getShopBySlug(@Param('slug') slug: string): Promise<PublicShopDetail> {
    return this.shopsService.getPublicShopBySlug(slug);
  }

  @Get(':slug/products')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  getShopProducts(
    @Param('slug') slug: string,
    @Query() query: PublicShopProductsQueryDto,
  ): Promise<PublicShopProductsResponse> {
    return this.shopsService.getPublicShopProducts(slug, query);
  }
}
