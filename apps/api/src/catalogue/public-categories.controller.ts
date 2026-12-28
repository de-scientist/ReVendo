import { Controller, Get } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { CategoryTreeResponse } from '@revendo/contracts';
import { CategoriesService } from './categories.service';

/**
 * Minimal read-only public category taxonomy endpoint.
 * Exposes only ACTIVE categories; full public product discovery belongs to Phase 3.6.
 */
@Controller('categories')
export class PublicCategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  getActiveCategoryTree(): Promise<CategoryTreeResponse> {
    return this.categoriesService.getCategoryTreePublic();
  }
}
