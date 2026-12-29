import { ConflictException } from '@nestjs/common';
import { FulfillmentMethod, FulfillmentStatus } from '@prisma/client';
import {
  assertValidFulfillmentTransition,
  getAllowedVendorActions,
  isValidFulfillmentTransition,
} from './fulfillment.state-machine';

describe('Fulfillment state machine', () => {
  it('enforces valid DELIVERY lifecycle transitions and rejects invalid skips', () => {
    expect(
      isValidFulfillmentTransition(
        FulfillmentMethod.DELIVERY,
        FulfillmentStatus.PENDING,
        FulfillmentStatus.PREPARING,
      ),
    ).toBe(true);
    expect(
      isValidFulfillmentTransition(
        FulfillmentMethod.DELIVERY,
        FulfillmentStatus.PREPARING,
        FulfillmentStatus.READY_FOR_HANDOVER,
      ),
    ).toBe(true);
    expect(
      isValidFulfillmentTransition(
        FulfillmentMethod.DELIVERY,
        FulfillmentStatus.READY_FOR_HANDOVER,
        FulfillmentStatus.IN_TRANSIT,
      ),
    ).toBe(true);
    expect(
      isValidFulfillmentTransition(
        FulfillmentMethod.DELIVERY,
        FulfillmentStatus.IN_TRANSIT,
        FulfillmentStatus.DELIVERED,
      ),
    ).toBe(true);
    expect(
      isValidFulfillmentTransition(
        FulfillmentMethod.DELIVERY,
        FulfillmentStatus.DELIVERED,
        FulfillmentStatus.COMPLETED,
      ),
    ).toBe(true);

    // Cannot skip from PREPARING directly to DELIVERED or COMPLETED
    expect(() =>
      assertValidFulfillmentTransition(
        FulfillmentMethod.DELIVERY,
        FulfillmentStatus.PREPARING,
        FulfillmentStatus.DELIVERED,
      ),
    ).toThrow(ConflictException);

    // Cannot transition DELIVERY into READY_FOR_PICKUP
    expect(
      isValidFulfillmentTransition(
        FulfillmentMethod.DELIVERY,
        FulfillmentStatus.PREPARING,
        FulfillmentStatus.READY_FOR_PICKUP,
      ),
    ).toBe(false);
  });

  it('enforces valid PICKUP lifecycle transitions and rejects invalid skips', () => {
    expect(
      isValidFulfillmentTransition(
        FulfillmentMethod.PICKUP,
        FulfillmentStatus.PENDING,
        FulfillmentStatus.PREPARING,
      ),
    ).toBe(true);
    expect(
      isValidFulfillmentTransition(
        FulfillmentMethod.PICKUP,
        FulfillmentStatus.PREPARING,
        FulfillmentStatus.READY_FOR_PICKUP,
      ),
    ).toBe(true);
    expect(
      isValidFulfillmentTransition(
        FulfillmentMethod.PICKUP,
        FulfillmentStatus.READY_FOR_PICKUP,
        FulfillmentStatus.COLLECTED,
      ),
    ).toBe(true);
    expect(
      isValidFulfillmentTransition(
        FulfillmentMethod.PICKUP,
        FulfillmentStatus.COLLECTED,
        FulfillmentStatus.COMPLETED,
      ),
    ).toBe(true);

    // Cannot confirm completion before collection
    expect(
      isValidFulfillmentTransition(
        FulfillmentMethod.PICKUP,
        FulfillmentStatus.READY_FOR_PICKUP,
        FulfillmentStatus.COMPLETED,
      ),
    ).toBe(false);
  });

  it('computes allowed vendor actions based on payment, method, and status', () => {
    expect(
      getAllowedVendorActions(FulfillmentMethod.DELIVERY, null, false),
    ).toEqual([]);

    expect(
      getAllowedVendorActions(FulfillmentMethod.DELIVERY, null, true),
    ).toEqual(['PREPARE']);

    expect(
      getAllowedVendorActions(
        FulfillmentMethod.DELIVERY,
        FulfillmentStatus.READY_FOR_HANDOVER,
        true,
      ),
    ).toEqual(['DISPATCH', 'REPORT_EXCEPTION']);

    expect(
      getAllowedVendorActions(
        FulfillmentMethod.PICKUP,
        FulfillmentStatus.READY_FOR_PICKUP,
        true,
      ),
    ).toEqual(['VERIFY_COLLECTION', 'REPORT_EXCEPTION']);

    expect(
      getAllowedVendorActions(
        FulfillmentMethod.PICKUP,
        FulfillmentStatus.COMPLETED,
        true,
      ),
    ).toEqual([]);
  });
});
