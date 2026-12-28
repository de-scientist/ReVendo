import { Controller, Get, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { PublicBrandListResponse } from '@revendo/contracts';
import { BrandsService } from './brands.service';
import { PublicListBrandsQueryDto } from './dto/public-catalogue.dto';

@Controller('brands')
export class PublicBrandsController {
  constructor(private readonly brandsService: BrandsService) {}

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  listActiveBrands(
    @Query() query: PublicListBrandsQueryDto,
  ): Promise<PublicBrandListResponse> {
    return this.brandsService.listBrandsPublic(query);
  }
}
