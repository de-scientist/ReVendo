import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { MediaModule } from '../media/media.module';
import { CartController } from './cart.controller';
import { CartRepository } from './cart.repository';
import { CartValidationService } from './cart-validation.service';
import { CartService } from './cart.service';

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule, MediaModule],
  controllers: [CartController],
  providers: [CartRepository, CartValidationService, CartService],
  exports: [CartService, CartValidationService],
})
export class CartModule {}
