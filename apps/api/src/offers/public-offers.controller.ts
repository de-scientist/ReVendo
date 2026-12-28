import { Controller, Get, Param, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { PublicProductOffersResponse } from '@revendo/contracts';
import { PublicListProductOffersQueryDto } from './dto/offers.dto';
import { OffersService } from './offers.service';

@Controller('products')
export class PublicOffersController {
  constructor(private readonly offersService: OffersService) {}

  @Get(':productSlug/offers')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  listProductOffers(
    @Param('productSlug') productSlug: string,
    @Query() query: PublicListProductOffersQueryDto,
  ): Promise<PublicProductOffersResponse> {
    return this.offersService.listPublicProductOffers(productSlug, query);
  }
}
