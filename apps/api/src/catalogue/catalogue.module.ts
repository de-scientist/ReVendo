import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { AdminBrandsController } from './admin-brands.controller';
import { AdminCategoriesController } from './admin-categories.controller';
import { AdminProductsController } from './admin-products.controller';
import { BrandsService } from './brands.service';
import { CategoriesService } from './categories.service';
import { ProductsService } from './products.service';
import { PublicBrandsController } from './public-brands.controller';
import { PublicCategoriesController } from './public-categories.controller';
import { PublicProductsController } from './public-products.controller';
import { PublicProductsService } from './public-products.service';
import { VendorCatalogueController } from './vendor-catalogue.controller';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [
    AdminCategoriesController,
    PublicCategoriesController,
    AdminBrandsController,
    PublicBrandsController,
    AdminProductsController,
    PublicProductsController,
    VendorCatalogueController,
  ],
  providers: [CategoriesService, BrandsService, ProductsService, PublicProductsService],
  exports: [CategoriesService, BrandsService, ProductsService, PublicProductsService],
})
export class CatalogueModule {}
