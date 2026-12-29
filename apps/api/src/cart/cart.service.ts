import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { CartStatus, Prisma } from '@prisma/client';
import {
  AcknowledgeCartItemPriceRequestSchema,
  type AcknowledgeCartItemPriceResponse,
  AddCartItemRequestSchema,
  type CartResponse,
  type CartValidationResponse,
  MAX_CART_ITEM_QUANTITY,
  UpdateCartItemRequestSchema,
} from '@revendo/contracts';
import { OwnershipService } from '../authorization/ownership.service';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { EntityMediaService } from '../media/entity-media.service';
import { toCartResponse } from './cart.mapper';
import { CartRepository, CART_WITH_ITEMS_INCLUDE, type DbClient } from './cart.repository';
import { CartValidationService } from './cart-validation.service';

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cartRepository: CartRepository,
    private readonly ownershipService: OwnershipService,
    @Inject(APP_ENV) private readonly env: AppEnv,
    @Optional() private readonly entityMediaService?: EntityMediaService,
    @Optional() private readonly cartValidationService?: CartValidationService,
  ) {}

  private validateAndMap(cart: Parameters<typeof toCartResponse>[0], now?: Date): CartResponse {
    if (this.cartValidationService) {
      return this.cartValidationService.validateCartRecord(cart, now);
    }
    return toCartResponse(cart, this.entityMediaService, now);
  }

  private nextExpiryDate(now: Date = new Date()): Date {
    const ttlMs = this.env.CART_TTL_DAYS * 24 * 60 * 60 * 1000;
    return new Date(now.getTime() + ttlMs);
  }

  private async ensureActiveCart(userId: string, db: DbClient = this.prisma) {
    const now = new Date();
    const existing = await this.cartRepository.findActiveCartByUserId(userId, db);

    if (existing && existing.expiresAt > now) {
      return existing;
    }

    if (existing && existing.expiresAt <= now) {
      await this.cartRepository.markCartExpired(existing.id, userId, db);
    }

    try {
      return await this.cartRepository.createActiveCart(userId, this.nextExpiryDate(now), db);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const concurrent = await this.cartRepository.findActiveCartByUserId(userId, db);
        if (concurrent && concurrent.expiresAt > now) {
          return concurrent;
        }
      }
      throw err;
    }
  }

  async getOrCreateCart(userId: string): Promise<CartResponse> {
    const cart = await this.ensureActiveCart(userId);
    return this.validateAndMap(cart);
  }

  async validateCart(userId: string): Promise<CartValidationResponse> {
    const now = new Date();
    const existing = await this.cartRepository.findActiveCartByUserId(userId);
    if (existing) {
      return this.validateAndMap(existing, now);
    }
    const created = await this.ensureActiveCart(userId);
    return this.validateAndMap(created, now);
  }

  async addItem(userId: string, input: unknown): Promise<CartResponse> {
    const parsed = AddCartItemRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid cart item payload');
    }

    const { productOfferId, quantity } = parsed.data;
    const baseCart = await this.ensureActiveCart(userId);

    const updatedCart = await this.prisma.$transaction(async (tx) => {
      await this.cartRepository.lockCartRow(baseCart.id, tx);

      const now = new Date();
      const lockedCart = await tx.cart.findFirst({
        where: { id: baseCart.id, userId, status: CartStatus.ACTIVE },
        select: { id: true, currency: true, expiresAt: true },
      });

      if (!lockedCart || lockedCart.expiresAt <= now) {
        throw new ConflictException('Cart is no longer active. Please retry.');
      }

      const offer = await this.cartRepository.findEligibleOffer(productOfferId, tx);
      if (!offer) {
        throw new NotFoundException('Product offer not found or unavailable');
      }

      if (offer.currency !== lockedCart.currency) {
        throw new BadRequestException('Offer currency does not match cart currency');
      }

      const existingItem = await this.cartRepository.findCartItemInCart(
        lockedCart.id,
        productOfferId,
        tx,
      );
      const nextQuantity = existingItem ? existingItem.quantity + quantity : quantity;

      if (nextQuantity > MAX_CART_ITEM_QUANTITY) {
        throw new BadRequestException(
          `Quantity cannot exceed ${MAX_CART_ITEM_QUANTITY} units per offer`,
        );
      }

      const availableStock = Math.max(0, offer.stockQuantity - (offer.reservedQuantity ?? 0));
      if (nextQuantity > availableStock) {
        throw new ConflictException(
          `Requested quantity exceeds available stock (${availableStock} available)`,
        );
      }

      if (existingItem) {
        await tx.cartItem.update({
          where: { id: existingItem.id },
          data: { quantity: nextQuantity },
        });
      } else {
        await tx.cartItem.create({
          data: {
            cartId: lockedCart.id,
            productOfferId,
            quantity: nextQuantity,
            observedUnitPriceMinor: offer.priceMinor,
            priceObservedAt: now,
          },
        });
      }

      await this.cartRepository.touchCartExpiry(
        lockedCart.id,
        userId,
        this.nextExpiryDate(now),
        tx,
      );

      return tx.cart.findUniqueOrThrow({
        where: { id: lockedCart.id },
        include: CART_WITH_ITEMS_INCLUDE,
      });
    });

    return this.validateAndMap(updatedCart);
  }

  async updateItemQuantity(
    userId: string,
    itemId: string,
    input: unknown,
  ): Promise<CartResponse> {
    const parsed = UpdateCartItemRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid quantity payload');
    }

    const normalizedItemId = itemId.trim();
    if (!normalizedItemId || normalizedItemId.length > 30) {
      throw new NotFoundException('Cart item not found');
    }

    const { quantity } = parsed.data;

    const updatedCart = await this.prisma.$transaction(async (tx) => {
      const ownedItem = await this.cartRepository.findOwnedCartItem(
        normalizedItemId,
        userId,
        tx,
      );
      if (!ownedItem) {
        this.ownershipService.assertOwnedBy(null, userId, 'Cart item');
        throw new NotFoundException('Cart item not found');
      }

      const now = new Date();
      if (ownedItem.cart.expiresAt <= now) {
        throw new ConflictException('Cart has expired');
      }

      await this.cartRepository.lockCartRow(ownedItem.cartId, tx);

      const offer = await this.cartRepository.findEligibleOffer(ownedItem.productOfferId, tx);
      if (!offer) {
        throw new ConflictException('This offer is no longer available for purchase');
      }

      const availableStock = Math.max(0, offer.stockQuantity - (offer.reservedQuantity ?? 0));
      if (quantity > availableStock) {
        throw new ConflictException(
          `Requested quantity exceeds available stock (${availableStock} available)`,
        );
      }

      const updated = await tx.cartItem.updateMany({
        where: { id: ownedItem.id, cartId: ownedItem.cartId },
        data: { quantity },
      });
      this.ownershipService.assertMutationCount(updated.count, 'Cart item');

      await this.cartRepository.touchCartExpiry(
        ownedItem.cartId,
        userId,
        this.nextExpiryDate(now),
        tx,
      );

      return tx.cart.findUniqueOrThrow({
        where: { id: ownedItem.cartId },
        include: CART_WITH_ITEMS_INCLUDE,
      });
    });

    return this.validateAndMap(updatedCart);
  }

  async acknowledgeItemPrice(
    userId: string,
    itemId: string,
    input: unknown = {},
  ): Promise<AcknowledgeCartItemPriceResponse> {
    const parsed = AcknowledgeCartItemPriceRequestSchema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid price acknowledgement payload',
      );
    }

    const normalizedItemId = itemId.trim();
    if (!normalizedItemId || normalizedItemId.length > 30) {
      throw new NotFoundException('Cart item not found');
    }

    const expectedUnitPriceMinor =
      parsed.data.expectedUnitPriceMinor !== undefined
        ? BigInt(parsed.data.expectedUnitPriceMinor)
        : undefined;

    const updatedCart = await this.prisma.$transaction(async (tx) => {
      const ownedItem = await this.cartRepository.findOwnedCartItem(
        normalizedItemId,
        userId,
        tx,
      );
      if (!ownedItem) {
        this.ownershipService.assertOwnedBy(null, userId, 'Cart item');
        throw new NotFoundException('Cart item not found');
      }

      const now = new Date();
      if (ownedItem.cart.expiresAt <= now) {
        throw new ConflictException('Cart has expired');
      }

      await this.cartRepository.lockCartRow(ownedItem.cartId, tx);
      await this.cartRepository.lockOfferForShare(ownedItem.productOfferId, tx);

      const offer = await this.cartRepository.findEligibleOffer(ownedItem.productOfferId, tx);
      if (!offer) {
        throw new ConflictException(
          'This offer is no longer available and its price cannot be acknowledged',
        );
      }

      const availableStock = Math.max(0, offer.stockQuantity - (offer.reservedQuantity ?? 0));
      if (availableStock <= 0) {
        throw new ConflictException(
          'This offer is currently out of stock and its price cannot be acknowledged',
        );
      }

      if (expectedUnitPriceMinor !== undefined && expectedUnitPriceMinor !== offer.priceMinor) {
        throw new ConflictException(
          'Offer price has changed since you viewed it. Please review the updated price.',
        );
      }

      const updated = await tx.cartItem.updateMany({
        where: { id: ownedItem.id, cartId: ownedItem.cartId },
        data: {
          observedUnitPriceMinor: offer.priceMinor,
          priceObservedAt: now,
          priceAcknowledgedAt: now,
        },
      });
      this.ownershipService.assertMutationCount(updated.count, 'Cart item');

      await this.cartRepository.touchCartExpiry(
        ownedItem.cartId,
        userId,
        this.nextExpiryDate(now),
        tx,
      );

      return tx.cart.findUniqueOrThrow({
        where: { id: ownedItem.cartId },
        include: CART_WITH_ITEMS_INCLUDE,
      });
    });

    return this.validateAndMap(updatedCart);
  }

  async removeItem(userId: string, itemId: string): Promise<CartResponse> {
    const normalizedItemId = itemId.trim();
    if (!normalizedItemId || normalizedItemId.length > 30) {
      throw new NotFoundException('Cart item not found');
    }

    const updatedCart = await this.prisma.$transaction(async (tx) => {
      const ownedItem = await this.cartRepository.findOwnedCartItem(
        normalizedItemId,
        userId,
        tx,
      );
      if (!ownedItem) {
        this.ownershipService.assertOwnedBy(null, userId, 'Cart item');
        throw new NotFoundException('Cart item not found');
      }

      const now = new Date();
      if (ownedItem.cart.expiresAt <= now) {
        throw new ConflictException('Cart has expired');
      }

      await this.cartRepository.lockCartRow(ownedItem.cartId, tx);

      const deleted = await tx.cartItem.deleteMany({
        where: { id: ownedItem.id, cartId: ownedItem.cartId },
      });
      this.ownershipService.assertMutationCount(deleted.count, 'Cart item');

      await this.cartRepository.touchCartExpiry(
        ownedItem.cartId,
        userId,
        this.nextExpiryDate(now),
        tx,
      );

      return tx.cart.findUniqueOrThrow({
        where: { id: ownedItem.cartId },
        include: CART_WITH_ITEMS_INCLUDE,
      });
    });

    return this.validateAndMap(updatedCart);
  }

  async clearCart(userId: string): Promise<CartResponse> {
    const baseCart = await this.ensureActiveCart(userId);

    const updatedCart = await this.prisma.$transaction(async (tx) => {
      await this.cartRepository.lockCartRow(baseCart.id, tx);

      const now = new Date();
      const lockedCart = await tx.cart.findFirst({
        where: { id: baseCart.id, userId, status: CartStatus.ACTIVE },
        select: { id: true, expiresAt: true },
      });

      if (!lockedCart || lockedCart.expiresAt <= now) {
        throw new ConflictException('Cart is no longer active. Please retry.');
      }

      await tx.cartItem.deleteMany({
        where: { cartId: lockedCart.id },
      });

      await this.cartRepository.touchCartExpiry(
        lockedCart.id,
        userId,
        this.nextExpiryDate(now),
        tx,
      );

      return tx.cart.findUniqueOrThrow({
        where: { id: lockedCart.id },
        include: CART_WITH_ITEMS_INCLUDE,
      });
    });

    return this.validateAndMap(updatedCart);
  }
}
