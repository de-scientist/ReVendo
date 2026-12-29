import { Injectable, Optional } from '@nestjs/common';
import type { CartValidationResponse } from '@revendo/contracts';
import { EntityMediaService } from '../media/entity-media.service';
import { toCartResponse } from './cart.mapper';
import { type CartWithItemsRecord } from './cart.repository';

@Injectable()
export class CartValidationService {
  constructor(@Optional() private readonly entityMediaService?: EntityMediaService) {}

  validateCartRecord(
    cart: CartWithItemsRecord,
    now: Date = new Date(),
  ): CartValidationResponse {
    return toCartResponse(cart, this.entityMediaService, now);
  }
}
