import { Controller, Get, Param, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { PublicProductDetail, PublicProductListResponse } from '@revendo/contracts';
import { PublicListProductsQueryDto } from './dto/public-catalogue.dto';
import { PublicProductsService } from './public-products.service';

@Controller('products')
export class PublicProductsController {
  constructor(private readonly publicProductsService: PublicProductsService) {}

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  listPublicProducts(
    @Query() query: PublicListProductsQueryDto,
  ): Promise<PublicProductListResponse> {
    return this.publicProductsService.listPublicProducts(query);
  }

  @Get(':productSlug')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  getPublicProductBySlug(
    @Param('productSlug') productSlug: string,
  ): Promise<PublicProductDetail> {
    return this.publicProductsService.getPublicProductBySlug(productSlug);
  }
}
