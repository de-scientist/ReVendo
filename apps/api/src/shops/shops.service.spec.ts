import 'reflect-metadata';
import { BadRequestException, ConflictException, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { AppModule } from '../app.module';
import { PrismaService } from '../database/prisma.service';
import { AdminShopsController } from './admin-shops.controller';
import { PublicShopsController } from './public-shops.controller';
import { ShopsModule } from './shops.module';
import { ShopsService } from './shops.service';
import { VendorShopsController } from './vendor-shops.controller';

describe('ShopsModule & ShopsService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('initializes ShopsModule with expected controllers and service in AppModule', async () => {
    process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ?? 'postgresql://revendo:revendo@localhost:5432/revendo_test';
    process.env.SESSION_SECRET =
      process.env.SESSION_SECRET ?? 'unit-test-session-secret-32-chars!!';

    jest.spyOn(PrismaService.prototype, '$connect').mockResolvedValue(undefined);
    jest.spyOn(PrismaService.prototype, '$disconnect').mockResolvedValue(undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
    try {
      const shopsModule = app.select(ShopsModule);
      expect(shopsModule.get(ShopsService)).toBeInstanceOf(ShopsService);
      expect(shopsModule.get(VendorShopsController)).toBeInstanceOf(VendorShopsController);
      expect(shopsModule.get(AdminShopsController)).toBeInstanceOf(AdminShopsController);
      expect(shopsModule.get(PublicShopsController)).toBeInstanceOf(PublicShopsController);
    } finally {
      await app.close();
    }
  });

  it('rejects invalid media references and reserved slugs before hitting the database', async () => {
    const service = new ShopsService({} as PrismaService);

    await expect(
      service.createOwnShop('user_1', { name: 'Valid Shop', slug: 'admin' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.createOwnShop('user_1', {
        name: 'Valid Shop',
        logoMediaId: 'https://evil.example/logo.png',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(service.updateOwnShop('user_1', {})).rejects.toBeInstanceOf(BadRequestException);
  });

  it('translates Prisma P2002 unique violations into ConflictException', () => {
    const service = new ShopsService({} as PrismaService);
    const p2002Seller = new Prisma.PrismaClientKnownRequestError('Unique constraint', {
      code: 'P2002',
      clientVersion: '6.19.3',
      meta: { target: ['sellerProfileId'] },
    });
    const p2002Slug = new Prisma.PrismaClientKnownRequestError('Unique constraint', {
      code: 'P2002',
      clientVersion: '6.19.3',
      meta: { target: ['slug'] },
    });

    expect(() =>
      (service as unknown as { handleUniqueConstraintError: (e: unknown, b: boolean) => never }).handleUniqueConstraintError(
        p2002Seller,
        false,
      ),
    ).toThrow(ConflictException);

    expect(() =>
      (service as unknown as { handleUniqueConstraintError: (e: unknown, b: boolean) => never }).handleUniqueConstraintError(
        p2002Slug,
        true,
      ),
    ).toThrow(ConflictException);
  });
});
