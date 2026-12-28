import 'reflect-metadata';
import fs from 'node:fs';
import path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  AttributeDataType,
  BrandStatus,
  CategoryStatus,
  MediaLifecycleStatus,
  MediaModerationStatus,
  MediaPurpose,
  MediaStorageProvider,
  ProductOfferCondition,
  ProductOfferStatus,
  ProductStatus,
  ReturnPolicyType,
  SellerStatus,
  ShopStatus,
  UserRole,
  UserStatus,
  WarrantyType,
} from '@prisma/client';
import {
  CategoryTreeResponseSchema,
  PublicBrandListResponseSchema,
  PublicProductDetailSchema,
  PublicProductListResponseSchema,
  PublicProductOffersResponseSchema,
  PublicShopProductsResponseSchema,
} from '@revendo/contracts';
import { AppModule } from '../src/app.module';
import { configureHttpApp } from '../src/app.setup';
import { APP_ENV } from '../src/config/app-config.module';
import { AppEnv } from '../src/config/env';
import { PrismaService } from '../src/database/prisma.service';
import { PasswordHasherService } from '../src/identity/password-hasher.service';

describe('Phase 3.6 Public Catalogue Discovery (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let passwordHasher: PasswordHasherService;
  let env: AppEnv;

  const createdUserIds: string[] = [];
  const createdProductIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdBrandIds: string[] = [];
  const createdOfferIds: string[] = [];
  const createdMediaIds: string[] = [];

  const suffix = Date.now().toString(36);

  beforeAll(async () => {
    const envPath = path.resolve(__dirname, '../../../.env');
    if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
      const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        const match = /^DATABASE_URL=(.+)$/.exec(line.trim());
        if (match) {
          process.env.DATABASE_URL = match[1].replace(/^["']|["']$/g, '');
          break;
        }
      }
    }
    process.env.NODE_ENV = 'test';
    process.env.EMAIL_PROVIDER = 'test';
    process.env.WEB_ORIGIN = 'http://localhost:3000';
    process.env.CORS_ORIGINS = 'http://localhost:3000,https://revendo.co.ke';
    process.env.SESSION_SECRET =
      process.env.SESSION_SECRET ?? 'test-session-secret-at-least-32-chars!!';

    app = await NestFactory.create(AppModule, { logger: false });
    env = app.get<AppEnv>(APP_ENV);
    configureHttpApp(app, env);
    await app.listen(0, '127.0.0.1');

    const address = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}/api/v1`;
    prisma = app.get(PrismaService);
    passwordHasher = app.get(PasswordHasherService);
  });

  afterAll(async () => {
    if (createdOfferIds.length > 0) {
      await prisma.productOfferMedia.deleteMany({
        where: { offerId: { in: createdOfferIds } },
      });
      await prisma.productOffer.deleteMany({
        where: { id: { in: createdOfferIds } },
      });
    }
    if (createdProductIds.length > 0) {
      await prisma.productMedia.deleteMany({
        where: { productId: { in: createdProductIds } },
      });
      await prisma.productSpecificationValue.deleteMany({
        where: { productId: { in: createdProductIds } },
      });
      await prisma.product.deleteMany({
        where: { id: { in: createdProductIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.shop.deleteMany({
        where: { sellerProfile: { userId: { in: createdUserIds } } },
      });
    }
    if (createdMediaIds.length > 0) {
      await prisma.mediaAsset.deleteMany({
        where: { id: { in: createdMediaIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.sellerProfile.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    if (createdCategoryIds.length > 0) {
      await prisma.categoryAttributeDefinition.deleteMany({
        where: { categoryId: { in: createdCategoryIds } },
      });
      await prisma.category.updateMany({
        where: { id: { in: createdCategoryIds } },
        data: { parentId: null },
      });
      await prisma.category.deleteMany({
        where: { id: { in: createdCategoryIds } },
      });
    }
    if (createdBrandIds.length > 0) {
      await prisma.brand.deleteMany({
        where: { id: { in: createdBrandIds } },
      });
    }
    await app.close();
  });

  async function seedFixture() {
    const pwHash = await passwordHasher.hash('TestPassword123!');

    // Users, SellerProfiles, Shops
    const makeVendor = async (
      tag: string,
      opts: {
        userStatus?: UserStatus;
        sellerStatus?: SellerStatus;
        shopStatus?: ShopStatus;
      } = {},
    ) => {
      const user = await prisma.user.create({
        data: {
          email: `p36-${tag}-${suffix}@revendo.test`,
          passwordHash: pwHash,
          displayName: `Vendor ${tag}`,
          role: UserRole.USER,
          status: opts.userStatus ?? UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      });
      createdUserIds.push(user.id);

      const seller = await prisma.sellerProfile.create({
        data: {
          userId: user.id,
          shopName: `Shop ${tag} ${suffix}`,
          status: opts.sellerStatus ?? SellerStatus.APPROVED,
        },
      });

      const shop = await prisma.shop.create({
        data: {
          sellerProfileId: seller.id,
          name: `Shop ${tag} ${suffix}`,
          slug: `shop-${tag}-${suffix}`,
          shortDescription: `Trusted ${tag} shop in Nairobi`,
          description: `Full description for ${tag} shop in Nairobi Kenya.`,
          county: 'Nairobi',
          town: 'Westlands',
          publicEmail: `shop-${tag}-${suffix}@revendo.test`,
          status: opts.shopStatus ?? ShopStatus.ACTIVE,
          publishedAt: new Date(),
        },
      });

      return { user, seller, shop };
    };

    const vendorA = await makeVendor('alpha');
    const vendorB = await makeVendor('beta');
    const suspendedShopVendor = await makeVendor('suspended-shop', {
      shopStatus: ShopStatus.SUSPENDED,
    });
    const suspendedSellerVendor = await makeVendor('suspended-seller', {
      sellerStatus: SellerStatus.SUSPENDED,
    });
    const inactiveUserVendor = await makeVendor('inactive-user', {
      userStatus: UserStatus.SUSPENDED,
    });

    // Categories: root -> child + archived
    const rootCat = await prisma.category.create({
      data: {
        name: `P36 Computers ${suffix}`,
        slug: `p36-computers-${suffix}`,
        status: CategoryStatus.ACTIVE,
        sortOrder: 1,
      },
    });
    createdCategoryIds.push(rootCat.id);

    const laptopCat = await prisma.category.create({
      data: {
        name: `P36 Laptops ${suffix}`,
        slug: `p36-laptops-${suffix}`,
        parentId: rootCat.id,
        status: CategoryStatus.ACTIVE,
        sortOrder: 1,
      },
    });
    createdCategoryIds.push(laptopCat.id);

    const archivedCat = await prisma.category.create({
      data: {
        name: `P36 Archived ${suffix}`,
        slug: `p36-archived-${suffix}`,
        status: CategoryStatus.ARCHIVED,
        sortOrder: 99,
      },
    });
    createdCategoryIds.push(archivedCat.id);

    const ramAttr = await prisma.categoryAttributeDefinition.create({
      data: {
        categoryId: laptopCat.id,
        key: 'ram_gb',
        label: 'RAM',
        dataType: AttributeDataType.NUMBER,
        unit: 'GB',
        sortOrder: 1,
      },
    });

    // Brands: active + inactive
    const brandLenovo = await prisma.brand.create({
      data: {
        name: `P36Lenovo ${suffix}`,
        normalizedName: `p36lenovo ${suffix}`,
        slug: `p36-lenovo-${suffix}`,
        status: BrandStatus.ACTIVE,
      },
    });
    createdBrandIds.push(brandLenovo.id);

    const brandDell = await prisma.brand.create({
      data: {
        name: `P36Dell ${suffix}`,
        normalizedName: `p36dell ${suffix}`,
        slug: `p36-dell-${suffix}`,
        status: BrandStatus.ACTIVE,
      },
    });
    createdBrandIds.push(brandDell.id);

    const brandInactive = await prisma.brand.create({
      data: {
        name: `P36Inactive ${suffix}`,
        normalizedName: `p36inactive ${suffix}`,
        slug: `p36-inactive-${suffix}`,
        status: BrandStatus.INACTIVE,
      },
    });
    createdBrandIds.push(brandInactive.id);

    // Canonical Products
    const prodThinkpad = await prisma.product.create({
      data: {
        name: `ThinkPad T14 Gen 5 ${suffix}`,
        slug: `p36-thinkpad-t14-${suffix}`,
        description: 'Enterprise 14-inch business laptop with high durability.',
        brandId: brandLenovo.id,
        model: 'ThinkPad T14 Gen 5',
        normalizedModel: 'thinkpad t14 gen 5',
        manufacturerPartNumber: `21ML-${suffix.toUpperCase()}`,
        normalizedMpn: `21ML-${suffix.toUpperCase()}`,
        gtin: `999${Date.now().toString().slice(-10)}`,
        categoryId: laptopCat.id,
        status: ProductStatus.ACTIVE,
        publishedAt: new Date(Date.now() - 10_000),
        specifications: {
          create: [{ attributeDefinitionId: ramAttr.id, valueNumber: 16 }],
        },
      },
    });
    createdProductIds.push(prodThinkpad.id);

    const prodLatitude = await prisma.product.create({
      data: {
        name: `Latitude 7440 ${suffix}`,
        slug: `p36-latitude-7440-${suffix}`,
        description: 'Ultralight corporate notebook for professionals.',
        brandId: brandDell.id,
        model: 'Latitude 7440',
        normalizedModel: 'latitude 7440',
        manufacturerPartNumber: `LAT7440-${suffix.toUpperCase()}`,
        normalizedMpn: `LAT7440-${suffix.toUpperCase()}`,
        categoryId: laptopCat.id,
        status: ProductStatus.ACTIVE,
        publishedAt: new Date(),
      },
    });
    createdProductIds.push(prodLatitude.id);

    const prodNoOffer = await prisma.product.create({
      data: {
        name: `Zero Offer Laptop ${suffix}`,
        slug: `p36-zero-offer-${suffix}`,
        description: 'Active canonical product with no eligible offers.',
        brandId: brandLenovo.id,
        model: 'ZeroOffer 1',
        normalizedModel: 'zerooffer 1',
        categoryId: laptopCat.id,
        status: ProductStatus.ACTIVE,
        publishedAt: new Date(),
      },
    });
    createdProductIds.push(prodNoOffer.id);

    const prodArchived = await prisma.product.create({
      data: {
        name: `Archived Laptop ${suffix}`,
        slug: `p36-archived-prod-${suffix}`,
        description: 'Archived canonical product.',
        brandId: brandLenovo.id,
        model: 'Archived 1',
        normalizedModel: 'archived 1',
        categoryId: laptopCat.id,
        status: ProductStatus.ARCHIVED,
      },
    });
    createdProductIds.push(prodArchived.id);

    // Media assets: 1 approved, 1 rejected, 1 pending
    const makeAsset = async (
      tag: string,
      purpose: MediaPurpose,
      moderationStatus: MediaModerationStatus,
      ownerUserId: string,
      sellerProfileId?: string,
    ) => {
      const asset = await prisma.mediaAsset.create({
        data: {
          ownerUserId,
          sellerProfileId: sellerProfileId ?? null,
          purpose,
          storageProvider: MediaStorageProvider.LOCAL,
          providerAssetId: `local/p36-${tag}-${suffix}.png`,
          mimeType: 'image/png',
          fileExtension: 'png',
          fileSizeBytes: 1024,
          width: 400,
          height: 300,
          originalFilename: `${tag}.png`,
          lifecycleStatus: MediaLifecycleStatus.READY,
          moderationStatus,
          altText: `${tag} alt`,
        },
      });
      createdMediaIds.push(asset.id);
      return asset;
    };

    const approvedProdMedia = await makeAsset(
      'prod-approved',
      MediaPurpose.PRODUCT_IMAGE,
      MediaModerationStatus.APPROVED,
      vendorA.user.id,
    );
    const rejectedProdMedia = await makeAsset(
      'prod-rejected',
      MediaPurpose.PRODUCT_IMAGE,
      MediaModerationStatus.REJECTED,
      vendorA.user.id,
    );
    const pendingProdMedia = await makeAsset(
      'prod-pending',
      MediaPurpose.PRODUCT_IMAGE,
      MediaModerationStatus.PENDING_REVIEW,
      vendorA.user.id,
    );
    const approvedShopLogo = await makeAsset(
      'shop-logo',
      MediaPurpose.SHOP_LOGO,
      MediaModerationStatus.APPROVED,
      vendorA.user.id,
      vendorA.seller.id,
    );
    const approvedOfferMedia = await makeAsset(
      'offer-img',
      MediaPurpose.OFFER_IMAGE,
      MediaModerationStatus.APPROVED,
      vendorA.user.id,
      vendorA.seller.id,
    );

    await prisma.shop.update({
      where: { id: vendorA.shop.id },
      data: { logoAssetId: approvedShopLogo.id },
    });

    await prisma.productMedia.createMany({
      data: [
        {
          productId: prodThinkpad.id,
          mediaAssetId: approvedProdMedia.id,
          sortOrder: 0,
          isPrimary: true,
        },
        {
          productId: prodThinkpad.id,
          mediaAssetId: rejectedProdMedia.id,
          sortOrder: 1,
          isPrimary: false,
        },
        {
          productId: prodThinkpad.id,
          mediaAssetId: pendingProdMedia.id,
          sortOrder: 2,
          isPrimary: false,
        },
      ],
    });

    // Offers
    const makeOffer = async (
      tag: string,
      opts: {
        sellerProfileId: string;
        shopId: string;
        productId: string;
        priceMinor: bigint;
        stockQuantity: number;
        condition: ProductOfferCondition;
        status: ProductOfferStatus;
      },
    ) => {
      const offer = await prisma.productOffer.create({
        data: {
          sellerProfileId: opts.sellerProfileId,
          shopId: opts.shopId,
          productId: opts.productId,
          vendorSku: `SKU-${tag.toUpperCase()}-${suffix}`,
          priceMinor: opts.priceMinor,
          currency: 'KES',
          stockQuantity: opts.stockQuantity,
          condition: opts.condition,
          status: opts.status,
          warrantyType: WarrantyType.SELLER,
          warrantyDurationMonths: 6,
          returnPolicyType: ReturnPolicyType.ACCEPTED,
          returnWindowDays: 7,
          publishedAt: new Date(),
        },
      });
      createdOfferIds.push(offer.id);
      return offer;
    };

    // Eligible offers for ThinkPad: 12,000,000 (REFURBISHED, vendorA) and 15,000,000 (NEW, vendorB)
    const offerThinkpadA = await makeOffer('tp-a', {
      sellerProfileId: vendorA.seller.id,
      shopId: vendorA.shop.id,
      productId: prodThinkpad.id,
      priceMinor: 12_000_000n,
      stockQuantity: 4,
      condition: ProductOfferCondition.REFURBISHED,
      status: ProductOfferStatus.ACTIVE,
    });
    await prisma.productOfferMedia.create({
      data: {
        offerId: offerThinkpadA.id,
        mediaAssetId: approvedOfferMedia.id,
        sortOrder: 0,
        isPrimary: true,
      },
    });

    await makeOffer('tp-b', {
      sellerProfileId: vendorB.seller.id,
      shopId: vendorB.shop.id,
      productId: prodThinkpad.id,
      priceMinor: 15_000_000n,
      stockQuantity: 2,
      condition: ProductOfferCondition.NEW,
      status: ProductOfferStatus.ACTIVE,
    });

    // Ineligible offers for ThinkPad (must NOT be counted or returned)
    await makeOffer('tp-zero', {
      sellerProfileId: vendorA.seller.id,
      shopId: vendorA.shop.id,
      productId: prodThinkpad.id,
      priceMinor: 5_000_000n,
      stockQuantity: 0,
      condition: ProductOfferCondition.USED,
      status: ProductOfferStatus.ACTIVE,
    });
    await makeOffer('tp-suspended', {
      sellerProfileId: vendorB.seller.id,
      shopId: vendorB.shop.id,
      productId: prodThinkpad.id,
      priceMinor: 4_000_000n,
      stockQuantity: 3,
      condition: ProductOfferCondition.USED,
      status: ProductOfferStatus.SUSPENDED,
    });
    await makeOffer('tp-bad-shop', {
      sellerProfileId: suspendedShopVendor.seller.id,
      shopId: suspendedShopVendor.shop.id,
      productId: prodThinkpad.id,
      priceMinor: 3_000_000n,
      stockQuantity: 5,
      condition: ProductOfferCondition.NEW,
      status: ProductOfferStatus.ACTIVE,
    });
    await makeOffer('tp-bad-seller', {
      sellerProfileId: suspendedSellerVendor.seller.id,
      shopId: suspendedSellerVendor.shop.id,
      productId: prodThinkpad.id,
      priceMinor: 3_500_000n,
      stockQuantity: 5,
      condition: ProductOfferCondition.NEW,
      status: ProductOfferStatus.ACTIVE,
    });
    await makeOffer('tp-bad-user', {
      sellerProfileId: inactiveUserVendor.seller.id,
      shopId: inactiveUserVendor.shop.id,
      productId: prodThinkpad.id,
      priceMinor: 3_800_000n,
      stockQuantity: 5,
      condition: ProductOfferCondition.NEW,
      status: ProductOfferStatus.ACTIVE,
    });

    // Eligible offer for Latitude: 9,000,000 (OPEN_BOX, vendorB)
    await makeOffer('lat-b', {
      sellerProfileId: vendorB.seller.id,
      shopId: vendorB.shop.id,
      productId: prodLatitude.id,
      priceMinor: 9_000_000n,
      stockQuantity: 3,
      condition: ProductOfferCondition.OPEN_BOX,
      status: ProductOfferStatus.ACTIVE,
    });

    // Zero-stock offer on ZeroOffer product -> must remain excluded!
    await makeOffer('zero-prod-offer', {
      sellerProfileId: vendorA.seller.id,
      shopId: vendorA.shop.id,
      productId: prodNoOffer.id,
      priceMinor: 8_000_000n,
      stockQuantity: 0,
      condition: ProductOfferCondition.NEW,
      status: ProductOfferStatus.ACTIVE,
    });

    // Active offer on Archived product -> must remain excluded!
    await makeOffer('arch-prod-offer', {
      sellerProfileId: vendorA.seller.id,
      shopId: vendorA.shop.id,
      productId: prodArchived.id,
      priceMinor: 8_000_000n,
      stockQuantity: 5,
      condition: ProductOfferCondition.NEW,
      status: ProductOfferStatus.ACTIVE,
    });

    return {
      vendorA,
      vendorB,
      rootCat,
      laptopCat,
      archivedCat,
      brandLenovo,
      brandDell,
      brandInactive,
      prodThinkpad,
      prodLatitude,
      prodNoOffer,
      prodArchived,
      approvedProdMedia,
      rejectedProdMedia,
      pendingProdMedia,
    };
  }

  it('covers visibility, search, filtering, sorting, pagination, media, categories, brands, and shop catalogue', async () => {
    const fx = await seedFixture();

    // 1. Product listing scoped to our root category (includes child laptopCat)
    const listRes = await fetch(
      `${baseUrl}/products?categorySlug=${fx.rootCat.slug}`,
    );
    expect(listRes.status).toBe(200);
    const listBody = PublicProductListResponseSchema.parse(await listRes.json());
    expect(listBody.total).toBe(2);
    const slugs = listBody.data.map((p) => p.slug);
    expect(slugs).toContain(fx.prodThinkpad.slug);
    expect(slugs).toContain(fx.prodLatitude.slug);
    expect(slugs).not.toContain(fx.prodNoOffer.slug);
    expect(slugs).not.toContain(fx.prodArchived.slug);

    // Verify multi-offer aggregation excludes ineligible offers
    const tpItem = listBody.data.find((p) => p.slug === fx.prodThinkpad.slug)!;
    expect(tpItem.offerSummary.offerCount).toBe(2);
    expect(tpItem.offerSummary.lowestPriceMinor).toBe('12000000');
    expect(tpItem.offerSummary.highestPriceMinor).toBe('15000000');
    expect(tpItem.primaryMedia?.id).toBe(fx.approvedProdMedia.id);

    // 2. Product detail & 404 for zero-offer / archived products
    const detailRes = await fetch(`${baseUrl}/products/${fx.prodThinkpad.slug}`);
    expect(detailRes.status).toBe(200);
    const detailBody = PublicProductDetailSchema.parse(await detailRes.json());
    expect(detailBody.categoryPath.map((c) => c.slug)).toEqual([
      fx.rootCat.slug,
      fx.laptopCat.slug,
    ]);
    expect(detailBody.specifications).toEqual([
      { key: 'ram_gb', label: 'RAM', dataType: 'NUMBER', unit: 'GB', value: 16 },
    ]);
    // Only approved media is exposed
    expect(detailBody.media.map((m) => m.id)).toEqual([fx.approvedProdMedia.id]);

    expect((await fetch(`${baseUrl}/products/${fx.prodNoOffer.slug}`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/products/${fx.prodArchived.slug}`)).status).toBe(404);

    // 3. Product offers endpoint includes approved shop logo and offer media
    const offersRes = await fetch(`${baseUrl}/products/${fx.prodThinkpad.slug}/offers`);
    expect(offersRes.status).toBe(200);
    const offersBody = PublicProductOffersResponseSchema.parse(await offersRes.json());
    expect(offersBody.total).toBe(2);
    expect(offersBody.data[0].shop.logoMedia).toBeTruthy();
    expect(offersBody.data[0].media?.length).toBe(1);

    // 4. Search (name, brand, MPN, empty, injection/special chars, oversized)
    const mpnRes = await fetch(
      `${baseUrl}/products?search=${encodeURIComponent(`21ML-${suffix.toUpperCase()}`)}`,
    );
    expect(mpnRes.status).toBe(200);
    const mpnBody = PublicProductListResponseSchema.parse(await mpnRes.json());
    expect(mpnBody.data.map((p) => p.slug)).toContain(fx.prodThinkpad.slug);

    const brandSearchRes = await fetch(
      `${baseUrl}/products?search=${encodeURIComponent(fx.brandDell.name)}`,
    );
    expect(brandSearchRes.status).toBe(200);
    const brandSearchBody = PublicProductListResponseSchema.parse(await brandSearchRes.json());
    expect(brandSearchBody.data.map((p) => p.slug)).toContain(fx.prodLatitude.slug);

    const emptySearchRes = await fetch(
      `${baseUrl}/products?categorySlug=${fx.rootCat.slug}&search=%20%20%20`,
    );
    expect(emptySearchRes.status).toBe(200);

    const sqliRes = await fetch(
      `${baseUrl}/products?search=${encodeURIComponent(`'; DROP TABLE "Product"; -- %_\\`)}`,
    );
    expect(sqliRes.status).toBe(200);
    const sqliBody = PublicProductListResponseSchema.parse(await sqliRes.json());
    expect(sqliBody.total).toBe(0);

    const longSearchRes = await fetch(
      `${baseUrl}/products?search=${'a'.repeat(101)}`,
    );
    expect(longSearchRes.status).toBe(400);

    // 5. Filtering: price range, condition, shop, invalid range
    const priceFilterRes = await fetch(
      `${baseUrl}/products?categorySlug=${fx.rootCat.slug}&minPriceMinor=10000000&maxPriceMinor=13000000`,
    );
    expect(priceFilterRes.status).toBe(200);
    const priceFilterBody = PublicProductListResponseSchema.parse(await priceFilterRes.json());
    expect(priceFilterBody.data.map((p) => p.slug)).toEqual([fx.prodThinkpad.slug]);

    const condFilterRes = await fetch(
      `${baseUrl}/products?categorySlug=${fx.rootCat.slug}&condition=OPEN_BOX`,
    );
    expect(condFilterRes.status).toBe(200);
    const condFilterBody = PublicProductListResponseSchema.parse(await condFilterRes.json());
    expect(condFilterBody.data.map((p) => p.slug)).toEqual([fx.prodLatitude.slug]);

    const badPriceRes = await fetch(
      `${baseUrl}/products?minPriceMinor=50000&maxPriceMinor=10000`,
    );
    expect(badPriceRes.status).toBe(400);

    const inStockFalseRes = await fetch(
      `${baseUrl}/products?categorySlug=${fx.rootCat.slug}&inStock=false`,
    );
    expect(inStockFalseRes.status).toBe(200);
    expect((await inStockFalseRes.json()).total).toBe(0);

    // 6. Sorting & Pagination
    const ascRes = await fetch(
      `${baseUrl}/products?categorySlug=${fx.rootCat.slug}&sort=price_asc`,
    );
    const ascBody = PublicProductListResponseSchema.parse(await ascRes.json());
    expect(ascBody.data.map((p) => p.slug)).toEqual([
      fx.prodLatitude.slug, // 9,000,000
      fx.prodThinkpad.slug, // 12,000,000
    ]);

    const descRes = await fetch(
      `${baseUrl}/products?categorySlug=${fx.rootCat.slug}&sort=price_desc`,
    );
    const descBody = PublicProductListResponseSchema.parse(await descRes.json());
    expect(descBody.data.map((p) => p.slug)).toEqual([
      fx.prodThinkpad.slug,
      fx.prodLatitude.slug,
    ]);

    const page1Res = await fetch(
      `${baseUrl}/products?categorySlug=${fx.rootCat.slug}&sort=name_asc&page=1&pageSize=1`,
    );
    const page2Res = await fetch(
      `${baseUrl}/products?categorySlug=${fx.rootCat.slug}&sort=name_asc&page=2&pageSize=1`,
    );
    const page1Body = PublicProductListResponseSchema.parse(await page1Res.json());
    const page2Body = PublicProductListResponseSchema.parse(await page2Res.json());
    expect(page1Body.hasNextPage).toBe(true);
    expect(page2Body.hasPreviousPage).toBe(true);
    expect(page1Body.data[0].id).not.toBe(page2Body.data[0].id);

    expect((await fetch(`${baseUrl}/products?page=0`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/products?pageSize=100`)).status).toBe(400);

    // 7. Categories & Brands endpoints
    const catTreeRes = await fetch(`${baseUrl}/categories`);
    expect(catTreeRes.status).toBe(200);
    const catTreeBody = CategoryTreeResponseSchema.parse(await catTreeRes.json());
    const foundRoot = catTreeBody.categories.find((c) => c.slug === fx.rootCat.slug);
    expect(foundRoot).toBeDefined();
    expect(foundRoot?.productCount).toBe(2);
    expect(
      catTreeBody.categories.some((c) => c.slug === fx.archivedCat.slug),
    ).toBe(false);

    const brandsRes = await fetch(`${baseUrl}/brands?categorySlug=${fx.rootCat.slug}`);
    expect(brandsRes.status).toBe(200);
    const brandsBody = PublicBrandListResponseSchema.parse(await brandsRes.json());
    expect(brandsBody.data.some((b) => b.slug === fx.brandInactive.slug)).toBe(false);
    const lenovoItem = brandsBody.data.find((b) => b.slug === fx.brandLenovo.slug);
    expect(lenovoItem?.productCount).toBe(1);

    // 8. Shop catalogue filtering & sorting
    const shopProdRes = await fetch(
      `${baseUrl}/shops/${fx.vendorB.shop.slug}/products?sort=price_asc&condition=OPEN_BOX`,
    );
    expect(shopProdRes.status).toBe(200);
    const shopProdBody = PublicShopProductsResponseSchema.parse(await shopProdRes.json());
    expect(shopProdBody.total).toBe(1);
    expect(shopProdBody.data[0].product.slug).toBe(fx.prodLatitude.slug);
  });
});
