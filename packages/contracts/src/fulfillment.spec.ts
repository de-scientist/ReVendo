import {
  ConfigureFulfillmentInputSchema,
  DispatchFulfillmentInputSchema,
  FulfillmentDetailSchema,
  ReportFulfillmentExceptionInputSchema,
  ResolveFulfillmentExceptionInputSchema,
  VerifyCollectionInputSchema,
} from './fulfillment';

describe('Fulfillment contracts', () => {
  it('requires deliveryAddress when configuring DELIVERY fulfillment', () => {
    const missingAddr = ConfigureFulfillmentInputSchema.safeParse({ method: 'DELIVERY' });
    expect(missingAddr.success).toBe(false);

    const validDelivery = ConfigureFulfillmentInputSchema.safeParse({
      method: 'DELIVERY',
      deliveryAddress: {
        recipientName: 'Amina Wanjiku',
        recipientPhone: '+254712345678',
        county: 'Nairobi',
        town: 'Westlands',
        addressLine: 'Ring Road Westlands, Suite 4',
      },
    });
    expect(validDelivery.success).toBe(true);

    const validPickup = ConfigureFulfillmentInputSchema.safeParse({ method: 'PICKUP' });
    expect(validPickup.success).toBe(true);
  });

  it('validates dispatch and collection verification inputs', () => {
    expect(
      DispatchFulfillmentInputSchema.safeParse({
        carrierName: 'ReVendo Rider',
        handoverEvidenceRef: 'POD-WAYBILL-001',
        trackingReference: 'TRK-001',
      }).success,
    ).toBe(true);

    expect(
      DispatchFulfillmentInputSchema.safeParse({
        carrierName: 'ReVendo Rider',
      }).success,
    ).toBe(false);

    expect(
      VerifyCollectionInputSchema.safeParse({
        collectionCode: 'A1B2C3D4E5',
      }).success,
    ).toBe(true);
  });

  it('validates exception reporting and admin resolution inputs', () => {
    expect(
      ReportFulfillmentExceptionInputSchema.safeParse({
        category: 'CARRIER_NO_SHOW',
        description: 'Carrier did not arrive at scheduled handover window.',
      }).success,
    ).toBe(true);

    expect(
      ResolveFulfillmentExceptionInputSchema.safeParse({
        decision: 'RESOLVE',
        resolutionNote: 'Carrier rescheduled and handover verified.',
        restoreStatus: 'READY_FOR_HANDOVER',
      }).success,
    ).toBe(true);

    expect(FulfillmentDetailSchema).toBeDefined();
  });
});
