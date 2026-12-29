import { ConflictException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { InventoryService } from './inventory.service';

describe('InventoryService (Unit)', () => {
  let service: InventoryService;
  let prismaMock: {
    $transaction: jest.Mock;
    productOffer: { count: jest.Mock; update: jest.Mock };
    auditLog: { create: jest.Mock };
  };

  beforeEach(() => {
    prismaMock = {
      $transaction: jest.fn(),
      productOffer: { count: jest.fn(), update: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    service = new InventoryService(prismaMock as unknown as PrismaService);
  });

  it('locks offers in deterministic ascending offerId order', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([
        { id: 'offer_a', stockQuantity: 5, reservedQuantity: 1, priceMinor: 1000n, currency: 'KES', status: 'ACTIVE' },
        { id: 'offer_b', stockQuantity: 3, reservedQuantity: 0, priceMinor: 2000n, currency: 'KES', status: 'ACTIVE' },
      ]),
    };

    const result = await service.lockOffersForUpdate(tx as never, ['offer_b', 'offer_a', 'offer_b']);
    expect(result.size).toBe(2);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const valuesArg = tx.$queryRaw.mock.calls[0][1];
    expect(valuesArg).toEqual(['offer_a', 'offer_b']);
  });

  it('reserves stock when availableQuantity >= requestedQuantity', async () => {
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      inventoryReservation: {
        create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'res_1', ...data })),
      },
    };
    const locked = new Map([
      [
        'offer_1',
        {
          id: 'offer_1',
          stockQuantity: 10,
          reservedQuantity: 3,
          priceMinor: 50000n,
          currency: 'KES',
          status: 'ACTIVE',
        },
      ],
    ]);

    const res = await service.reserveForOrderItems(
      tx as never,
      [
        {
          productOfferId: 'offer_1',
          productName: 'ThinkPad',
          checkoutGroupId: 'cg_1',
          vendorOrderId: 'vo_1',
          orderItemId: 'oi_1',
          quantity: 5,
        },
      ],
      new Date('2026-12-29T18:00:00.000Z'),
      locked,
    );

    expect(res).toHaveLength(1);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.inventoryReservation.create).toHaveBeenCalledTimes(1);
  });

  it('rejects reservation when requestedQuantity > stockQuantity - reservedQuantity without mutating', async () => {
    const tx = {
      $executeRaw: jest.fn(),
      inventoryReservation: { create: jest.fn() },
    };
    const locked = new Map([
      [
        'offer_1',
        {
          id: 'offer_1',
          stockQuantity: 10,
          reservedQuantity: 3,
          priceMinor: 50000n,
          currency: 'KES',
          status: 'ACTIVE',
        },
      ],
    ]);

    await expect(
      service.reserveForOrderItems(
        tx as never,
        [
          {
            productOfferId: 'offer_1',
            productName: 'ThinkPad',
            checkoutGroupId: 'cg_1',
            vendorOrderId: 'vo_1',
            orderItemId: 'oi_1',
            quantity: 8,
          },
        ],
        new Date('2026-12-29T18:00:00.000Z'),
        locked,
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.inventoryReservation.create).not.toHaveBeenCalled();
  });

  it('idempotently skips non-ACTIVE reservations on releaseReservations', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([
        { id: 'res_1', productOfferId: 'offer_1', quantity: 2, status: 'RELEASED' },
      ]),
      $executeRaw: jest.fn(),
      inventoryReservation: { updateMany: jest.fn() },
    };

    const result = await service.releaseReservations(
      tx as never,
      ['res_1'],
      'RELEASED',
      'RETRY_CANCEL',
    );

    expect(result.releasedCount).toBe(0);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.inventoryReservation.updateMany).not.toHaveBeenCalled();
  });

  it('reconciles safe mismatches and flags unsafe ones for operator intervention', async () => {
    const tx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([
          {
            offerId: 'offer_safe',
            stockQuantity: 10,
            offerReservedQuantity: 5,
            activeReservationSum: 1n,
            committedReservationSum: 1n,
            stockHoldingSum: 2n,
          },
          {
            offerId: 'offer_unsafe',
            stockQuantity: 3,
            offerReservedQuantity: 1,
            activeReservationSum: 2n,
            committedReservationSum: 3n,
            stockHoldingSum: 5n,
          },
        ])
        .mockResolvedValueOnce([
          { id: 'offer_safe', stockQuantity: 10, reservedQuantity: 5, priceMinor: 100n, currency: 'KES', status: 'ACTIVE' },
          { id: 'offer_unsafe', stockQuantity: 3, reservedQuantity: 1, priceMinor: 100n, currency: 'KES', status: 'ACTIVE' },
        ]),
      productOffer: {
        count: jest.fn().mockResolvedValue(2),
        update: jest.fn().mockResolvedValue({}),
      },
      auditLog: {
        create: jest.fn().mockResolvedValue({}),
      },
    };
    prismaMock.$transaction.mockImplementation(async (fn) => fn(tx));

    const result = await service.reconcileReservedQuantities('admin_1');
    expect(result.discrepanciesFound).toBe(2);
    expect(result.correctedCount).toBe(1);
    expect(result.operatorInterventionCount).toBe(1);
    expect(result.discrepancies[0].committedReservationSum).toBe(1);
    expect(result.discrepancies[0].stockHoldingSum).toBe(2);
    expect(tx.productOffer.update).toHaveBeenCalledTimes(1);
    expect(tx.productOffer.update).toHaveBeenCalledWith({
      where: { id: 'offer_safe' },
      data: { reservedQuantity: 2 },
    });
  });

  it('commits ACTIVE reservations for payment without modifying physical stock', async () => {
    const future = new Date(Date.now() + 60_000);
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([
        { id: 'res_1', status: 'ACTIVE', expiresAt: future },
      ]),
      inventoryReservation: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const result = await service.commitReservationsForPayment(tx as never, ['res_1']);
    expect(result.committedCount).toBe(1);
    expect(tx.inventoryReservation.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'COMMITTED' }),
      }),
    );
  });

  it('consumes COMMITTED reservations for fulfillment and rejects non-COMMITTED ones', async () => {
    const txOk = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([
          { id: 'res_1', productOfferId: 'offer_1', quantity: 2, status: 'COMMITTED' },
        ])
        .mockResolvedValueOnce([
          { id: 'offer_1', stockQuantity: 10, reservedQuantity: 2, priceMinor: 100n, currency: 'KES', status: 'ACTIVE' },
        ]),
      $executeRaw: jest.fn().mockResolvedValue(1),
      inventoryReservation: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const ok = await service.consumeCommittedReservationsForFulfillment(txOk as never, ['res_1']);
    expect(ok.consumedCount).toBe(1);
    expect(txOk.$executeRaw).toHaveBeenCalledTimes(1);

    const txBad = {
      $queryRaw: jest.fn().mockResolvedValueOnce([
        { id: 'res_2', productOfferId: 'offer_1', quantity: 2, status: 'ACTIVE' },
      ]),
    };

    await expect(
      service.consumeCommittedReservationsForFulfillment(txBad as never, ['res_2']),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
