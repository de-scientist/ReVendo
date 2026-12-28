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
import { PublicCategoriesController } from './public-categories.controller';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [
    AdminCategoriesController,
    PublicCategoriesController,
    AdminBrandsController,
    AdminProductsController,
  ],
  providers: [CategoriesService, BrandsService, ProductsService],
  exports: [CategoriesService, BrandsService, ProductsService],
})
export class CatalogueModule {}
