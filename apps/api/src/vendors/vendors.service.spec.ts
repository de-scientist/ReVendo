import { ConflictException, ForbiddenException } from '@nestjs/common';
import { SellerStatus, UserStatus, VendorApplicationStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { VendorsService } from './vendors.service';

describe('VendorsService (unit)', () => {
  it('blocks duplicate active applications', async () => {
    const mockTx = {
      user: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'user_1',
          sellerProfile: null,
          vendorApplication: { id: 'app_1', status: VendorApplicationStatus.PENDING_REVIEW },
        }),
      },
    };
    const mockPrisma = {
      $transaction: jest.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
    } as unknown as PrismaService;

    const service = new VendorsService(mockPrisma);

    await expect(
      service.createApplication('user_1', {
        businessName: 'Savannah Tech',
        businessDescription: 'Refurbished business laptops and accessories.',
        businessLocation: 'Moi Avenue',
        county: 'Nairobi',
        town: 'Nairobi',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('blocks administrator self-approval', async () => {
    const mockTx = {
      vendorApplication: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'app_1',
          userId: 'admin_1',
          status: VendorApplicationStatus.PENDING_REVIEW,
          businessName: 'Admin Shop',
          businessDescription: 'Should not self-approve.',
        }),
      },
    };
    const mockPrisma = {
      $transaction: jest.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
    } as unknown as PrismaService;

    const service = new VendorsService(mockPrisma);

    await expect(service.approveApplicationAdmin('admin_1', 'app_1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('rejects concurrent approval when application is no longer PENDING_REVIEW', async () => {
    const mockTx = {
      vendorApplication: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'app_1',
          userId: 'user_1',
          status: VendorApplicationStatus.PENDING_REVIEW,
          businessName: 'Savannah Tech',
          businessDescription: 'Enterprise networking and servers.',
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const mockPrisma = {
      $transaction: jest.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
    } as unknown as PrismaService;

    const service = new VendorsService(mockPrisma);

    await expect(service.approveApplicationAdmin('admin_1', 'app_1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('blocks suspending an already suspended vendor', async () => {
    const mockTx = {
      sellerProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'seller_1',
          userId: 'user_1',
          status: SellerStatus.SUSPENDED,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const mockPrisma = {
      $transaction: jest.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
    } as unknown as PrismaService;

    const service = new VendorsService(mockPrisma);

    await expect(
      service.suspendVendorAdmin('admin_1', 'seller_1', { reason: 'Repeated policy breach' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects invalid Kenyan phone numbers', async () => {
    const mockPrisma = {
      $transaction: jest.fn(),
    } as unknown as PrismaService;

    const service = new VendorsService(mockPrisma);
    await expect(
      service.createApplication('user_1', {
        businessName: 'Savannah Tech',
        businessDescription: 'Enterprise laptops and networking equipment.',
        businessLocation: 'Moi Avenue',
        county: 'Nairobi',
        town: 'Nairobi',
        businessPhone: '+12025550123',
      }),
    ).rejects.toThrow('Use a Kenyan number in +254 format');
    expect(UserStatus.ACTIVE).toBe('ACTIVE');
  });
});
