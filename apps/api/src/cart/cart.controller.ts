import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type {
  AcknowledgeCartItemPriceResponse,
  CartResponse,
  CartValidationResponse,
} from '@revendo/contracts';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { CurrentAuth } from '../authorization/current-auth.decorator';
import { CartService } from './cart.service';
import {
  AcknowledgeCartItemPriceDto,
  AddCartItemDto,
  UpdateCartItemDto,
} from './dto/cart.dto';

@Controller('cart')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('BUYER')
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getOrCreateCart(@CurrentAuth() auth: AuthenticatedContext): Promise<CartResponse> {
    return this.cartService.getOrCreateCart(auth.user.id);
  }

  @Post('validate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  validateCart(@CurrentAuth() auth: AuthenticatedContext): Promise<CartValidationResponse> {
    return this.cartService.validateCart(auth.user.id);
  }

  @Post('items/:itemId/acknowledge-price')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  acknowledgeItemPrice(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('itemId') itemId: string,
    @Body() dto: AcknowledgeCartItemPriceDto,
  ): Promise<AcknowledgeCartItemPriceResponse> {
    return this.cartService.acknowledgeItemPrice(auth.user.id, itemId, dto);
  }

  @Post('items')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  addItem(
    @CurrentAuth() auth: AuthenticatedContext,
    @Body() dto: AddCartItemDto,
  ): Promise<CartResponse> {
    return this.cartService.addItem(auth.user.id, dto);
  }

  @Patch('items/:itemId')
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  updateItemQuantity(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateCartItemDto,
  ): Promise<CartResponse> {
    return this.cartService.updateItemQuantity(auth.user.id, itemId, dto);
  }

  @Delete('items/:itemId')
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  removeItem(
    @CurrentAuth() auth: AuthenticatedContext,
    @Param('itemId') itemId: string,
  ): Promise<CartResponse> {
    return this.cartService.removeItem(auth.user.id, itemId);
  }

  @Delete('items')
  @UseGuards(CsrfGuard, SessionAuthGuard, CapabilitiesGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  clearCart(@CurrentAuth() auth: AuthenticatedContext): Promise<CartResponse> {
    return this.cartService.clearCart(auth.user.id);
  }
}
