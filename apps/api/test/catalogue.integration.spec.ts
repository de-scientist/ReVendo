import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  BrandStatus,
  CategoryStatus,
  ProductStatus,
  SellerStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import {
  AdminBrandListResponseSchema,
  AdminCategoryListResponseSchema,
  AdminProductListResponseSchema,
  BrandResponseSchema,
  CategoryDetailSchema,
  CategorySummarySchema,
  CategoryTreeResponseSchema,
  ProductResponseSchema,
} from '@revendo/contracts';
import { AppModule } from '../src/app.module';
import { configureHttpApp } from '../src/app.setup';
import { SessionService } from '../src/auth/session.service';
import { APP_ENV } from '../src/config/app-config.module';
import { AppEnv } from '../src/config/env';
import { PrismaService } from '../src/database/prisma.service';
import { PasswordHasherService } from '../src/identity/password-hasher.service';

interface CsrfSession {
  csrfToken: string;
  csrfCookie: string;
}

describe('Phase 3.3 Categories and Canonical Product Architecture (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let passwordHasher: PasswordHasherService;
  let sessionService: SessionService;
  let env: AppEnv;

  const createdEmails: string[] = [];
  const createdProductIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdBrandIds: string[] = [];

  beforeAll(async () => {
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
    sessionService = app.get(SessionService);
  });

  afterEach(async () => {
    const users =
      createdEmails.length > 0
        ? await prisma.user.findMany({
            where: { email: { in: createdEmails } },
            select: { id: true },
          })
        : [];
    const userIds = users.map((u) => u.id);

    await prisma.auditLog.deleteMany({
      where: {
        OR: [
          ...(userIds.length > 0 ? [{ actorId: { in: userIds } }] : []),
          ...(createdProductIds.length > 0 ? [{ entityId: { in: createdProductIds } }] : []),
          ...(createdCategoryIds.length > 0 ? [{ entityId: { in: createdCategoryIds } }] : []),
          ...(createdBrandIds.length > 0 ? [{ entityId: { in: createdBrandIds } }] : []),
        ],
      },
    });

    if (createdProductIds.length > 0) {
      await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
    }
    if (createdCategoryIds.length > 0) {
      await prisma.categoryAttributeDefinition.deleteMany({
        where: { categoryId: { in: createdCategoryIds } },
      });
      // Detach parentId first to avoid RESTRICT FK ordering issues
      await prisma.category.updateMany({
        where: { id: { in: createdCategoryIds } },
        data: { parentId: null },
      });
      await prisma.category.deleteMany({ where: { id: { in: createdCategoryIds } } });
    }
    if (createdBrandIds.length > 0) {
      await prisma.brand.deleteMany({ where: { id: { in: createdBrandIds } } });
    }
    if (userIds.length > 0) {
      await prisma.sellerProfile.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }

    createdEmails.length = 0;
    createdProductIds.length = 0;
    createdCategoryIds.length = 0;
    createdBrandIds.length = 0;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  function uniqueEmail(prefix: string): string {
    const email = `${prefix}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@revendo.co.ke`.toLowerCase();
    createdEmails.push(email);
    return email;
  }

  function uniqueSlug(prefix: string): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }

  async function fetchCsrf(): Promise<CsrfSession> {
    const res = await fetch(`${baseUrl}/auth/csrf`, {
      method: 'GET',
      headers: { Origin: 'http://localhost:3000' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { csrfToken: string };
    const setCookies = res.headers.getSetCookie();
    const csrfCookieLine = setCookies.find((c) => c.startsWith(`${env.CSRF_COOKIE_NAME}=`));
    expect(csrfCookieLine).toBeDefined();
    return { csrfToken: body.csrfToken, csrfCookie: csrfCookieLine!.split(';')[0] };
  }

  async function createSessionForUser(params: {
    role: UserRole;
    makeVendor?: boolean;
  }): Promise<{ userId: string; cookie: string; csrf: CsrfSession }> {
    const email = uniqueEmail(params.role.toLowerCase());
    const passwordHash = await passwordHasher.hash('StrongPass#2026!');
    const user = await prisma.user.create({
      data: {
        email,
        displayName: `${params.role} Test`,
        passwordHash,
        role: params.role,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
      select: { id: true },
    });

    if (params.makeVendor) {
      await prisma.sellerProfile.create({
        data: {
          userId: user.id,
          shopName: 'Test Vendor Shop',
          status: SellerStatus.APPROVED,
        },
      });
    }

    const session = await prisma.$transaction((tx) =>
      sessionService.createSession(tx, {
        userId: user.id,
        ip: '127.0.0.1',
        userAgent: 'jest-integration',
      }),
    );
    const csrf = await fetchCsrf();
    return {
      userId: user.id,
      cookie: `${env.SESSION_COOKIE_NAME}=${session.rawToken}`,
      csrf,
    };
  }

  async function adminPost(
    admin: { cookie: string; csrf: CsrfSession },
    path: string,
    body?: unknown,
  ) {
    return fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        'Content-Type': 'application/json',
        Cookie: `${admin.cookie}; ${admin.csrf.csrfCookie}`,
        'X-CSRF-Token': admin.csrf.csrfToken,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  async function adminPatch(
    admin: { cookie: string; csrf: CsrfSession },
    path: string,
    body: unknown,
  ) {
    return fetch(`${baseUrl}${path}`, {
      method: 'PATCH',
      headers: {
        Origin: 'http://localhost:3000',
        'Content-Type': 'application/json',
        Cookie: `${admin.cookie}; ${admin.csrf.csrfCookie}`,
        'X-CSRF-Token': admin.csrf.csrfToken,
      },
      body: JSON.stringify(body),
    });
  }

  async function adminGet(admin: { cookie: string }, path: string) {
    return fetch(`${baseUrl}${path}`, {
      method: 'GET',
      headers: {
        Origin: 'http://localhost:3000',
        Cookie: admin.cookie,
      },
    });
  }

  it('enforces ADMIN-only authorization and CSRF protection on category, brand, and product mutations', async () => {
    const buyer = await createSessionForUser({ role: UserRole.USER });
    const vendor = await createSessionForUser({ role: UserRole.USER, makeVendor: true });
    const support = await createSessionForUser({ role: UserRole.SUPPORT });
    const admin = await createSessionForUser({ role: UserRole.ADMIN });

    // Unauthenticated
    const unauth = await fetch(`${baseUrl}/admin/categories`, {
      method: 'GET',
      headers: { Origin: 'http://localhost:3000' },
    });
    expect(unauth.status).toBe(401);

    // Missing CSRF on admin mutation
    const noCsrf = await fetch(`${baseUrl}/admin/categories`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        'Content-Type': 'application/json',
        Cookie: admin.cookie,
      },
      body: JSON.stringify({ name: 'Test Cat', slug: uniqueSlug('test-cat') }),
    });
    expect(noCsrf.status).toBe(403);

    // Buyer, Vendor, and Support are forbidden from ADMIN mutations
    for (const actor of [buyer, vendor, support]) {
      const catRes = await adminPost(actor, '/admin/categories', {
        name: 'Forbidden Cat',
        slug: uniqueSlug('forbidden'),
      });
      expect(catRes.status).toBe(403);

      const prodRes = await adminPost(actor, '/admin/products', {
        name: 'Forbidden Product',
        description: 'Should not be created by non-admin.',
        brandId: 'fake_brand',
        model: 'X1',
        categoryId: 'fake_cat',
      });
      expect(prodRes.status).toBe(403);
    }
  });

  it('manages category hierarchy, reparenting, cycle prevention, archival guards, and public active tree', async () => {
    const admin = await createSessionForUser({ role: UserRole.ADMIN });

    const rootSlug = uniqueSlug('computers');
    const rootRes = await adminPost(admin, '/admin/categories', {
      name: 'Computers',
      slug: rootSlug,
      sortOrder: 10,
      status: 'ACTIVE',
    });
    expect(rootRes.status).toBe(201);
    const root = CategorySummarySchema.parse(await rootRes.json());
    createdCategoryIds.push(root.id);

    const childSlug = uniqueSlug('laptops');
    const childRes = await adminPost(admin, '/admin/categories', {
      name: 'Laptops',
      slug: childSlug,
      parentId: root.id,
      sortOrder: 20,
      status: 'ACTIVE',
    });
    expect(childRes.status).toBe(201);
    const child = CategorySummarySchema.parse(await childRes.json());
    createdCategoryIds.push(child.id);

    const draftChildSlug = uniqueSlug('draft-tablets');
    const draftChildRes = await adminPost(admin, '/admin/categories', {
      name: 'Tablets',
      slug: draftChildSlug,
      parentId: root.id,
      sortOrder: 30,
    });
    expect(draftChildRes.status).toBe(201);
    const draftChild = CategorySummarySchema.parse(await draftChildRes.json());
    createdCategoryIds.push(draftChild.id);
    expect(draftChild.status).toBe(CategoryStatus.DRAFT);

    // Reject self-parenting
    const selfParent = await adminPatch(admin, `/admin/categories/${root.id}`, {
      parentId: root.id,
    });
    expect(selfParent.status).toBe(400);

    // Reject circular hierarchy (root -> child -> root)
    const circular = await adminPatch(admin, `/admin/categories/${root.id}`, {
      parentId: child.id,
    });
    expect(circular.status).toBe(400);

    // Reject invalid parentId
    const invalidParent = await adminPatch(admin, `/admin/categories/${child.id}`, {
      parentId: 'nonexistent_cat_id',
    });
    expect(invalidParent.status).toBe(400);

    // Reorder & update child
    const reorder = await adminPatch(admin, `/admin/categories/${child.id}`, {
      sortOrder: 5,
      description: 'Business and consumer laptops',
    });
    expect(reorder.status).toBe(200);
    expect((await reorder.json()).sortOrder).toBe(5);

    // Cannot archive parent while it has non-archived children
    const archiveRootBlocked = await adminPost(admin, `/admin/categories/${root.id}/archive`);
    expect(archiveRootBlocked.status).toBe(409);

    // Archive child and draftChild, then archive root
    expect((await adminPost(admin, `/admin/categories/${child.id}/archive`)).status).toBe(200);
    expect((await adminPost(admin, `/admin/categories/${draftChild.id}/archive`)).status).toBe(200);
    const archiveRootOk = await adminPost(admin, `/admin/categories/${root.id}/archive`);
    expect(archiveRootOk.status).toBe(200);
    expect((await archiveRootOk.json()).status).toBe(CategoryStatus.ARCHIVED);

    // Cannot reactivate child while parent is archived
    const reactivateChildBlocked = await adminPost(
      admin,
      `/admin/categories/${child.id}/reactivate`,
    );
    expect(reactivateChildBlocked.status).toBe(409);

    // Reactivate root then child
    expect((await adminPost(admin, `/admin/categories/${root.id}/reactivate`)).status).toBe(200);
    const reactivateChildOk = await adminPost(admin, `/admin/categories/${child.id}/reactivate`);
    expect(reactivateChildOk.status).toBe(200);
    expect((await reactivateChildOk.json()).status).toBe(CategoryStatus.ACTIVE);

    // Admin list & tree
    const listRes = await adminGet(admin, `/admin/categories?search=${encodeURIComponent(rootSlug)}`);
    expect(listRes.status).toBe(200);
    const listParsed = AdminCategoryListResponseSchema.parse(await listRes.json());
    expect(listParsed.total).toBe(1);

    const detailRes = await adminGet(admin, `/admin/categories/${root.id}`);
    expect(detailRes.status).toBe(200);
    const detailParsed = CategoryDetailSchema.parse(await detailRes.json());
    expect(detailParsed.childrenCount).toBe(2);

    // Public active tree excludes ARCHIVED (draftChild)
    const publicTreeRes = await fetch(`${baseUrl}/categories`);
    expect(publicTreeRes.status).toBe(200);
    const publicTree = CategoryTreeResponseSchema.parse(await publicTreeRes.json());
    const foundRoot = publicTree.categories.find((c) => c.id === root.id);
    expect(foundRoot).toBeDefined();
    expect(foundRoot!.children.some((c) => c.id === child.id)).toBe(true);
    expect(foundRoot!.children.some((c) => c.id === draftChild.id)).toBe(false);
  });

  it('enforces canonical product lifecycle, identity uniqueness, typed specifications, and architectural separation', async () => {
    const admin = await createSessionForUser({ role: UserRole.ADMIN });

    // Setup Brand
    const brandRes = await adminPost(admin, '/admin/brands', {
      name: `Lenovo-${Date.now()}`,
      slug: uniqueSlug('lenovo'),
    });
    expect(brandRes.status).toBe(201);
    const brand = BrandResponseSchema.parse(await brandRes.json());
    createdBrandIds.push(brand.id);

    // Setup Parent + Leaf Category
    const parentCatRes = await adminPost(admin, '/admin/categories', {
      name: 'Computers',
      slug: uniqueSlug('computers'),
      status: 'ACTIVE',
    });
    const parentCat = CategorySummarySchema.parse(await parentCatRes.json());
    createdCategoryIds.push(parentCat.id);

    const leafCatRes = await adminPost(admin, '/admin/categories', {
      name: 'Laptops',
      slug: uniqueSlug('laptops'),
      parentId: parentCat.id,
      status: 'ACTIVE',
    });
    const leafCat = CategorySummarySchema.parse(await leafCatRes.json());
    createdCategoryIds.push(leafCat.id);

    const archivedCatRes = await adminPost(admin, '/admin/categories', {
      name: 'Legacy',
      slug: uniqueSlug('legacy'),
      status: 'DRAFT',
    });
    const archivedCat = CategorySummarySchema.parse(await archivedCatRes.json());
    createdCategoryIds.push(archivedCat.id);
    await adminPost(admin, `/admin/categories/${archivedCat.id}/archive`);

    // Add typed attribute definitions on leaf category
    const attrRam = await adminPost(admin, `/admin/categories/${leafCat.id}/attributes`, {
      key: 'ram_gb',
      label: 'RAM Capacity',
      dataType: 'NUMBER',
      unit: 'GB',
      isRequired: true,
    });
    expect(attrRam.status).toBe(201);

    const attrCpu = await adminPost(admin, `/admin/categories/${leafCat.id}/attributes`, {
      key: 'processor',
      label: 'Processor',
      dataType: 'STRING',
      isRequired: false,
    });
    expect(attrCpu.status).toBe(201);

    // Reject commercial attribute key
    const forbiddenAttr = await adminPost(admin, `/admin/categories/${leafCat.id}/attributes`, {
      key: 'price',
      label: 'Price',
      dataType: 'NUMBER',
    });
    expect(forbiddenAttr.status).toBe(400);

    // Reject assigning product to non-leaf parent category
    const nonLeafAttempt = await adminPost(admin, '/admin/products', {
      name: 'ThinkPad T14 Gen 5',
      description: 'Enterprise 14-inch business laptop.',
      brandId: brand.id,
      model: 'ThinkPad T14 Gen 5',
      categoryId: parentCat.id,
    });
    expect(nonLeafAttempt.status).toBe(400);

    // Reject assigning product to ARCHIVED category
    const archivedCatAttempt = await adminPost(admin, '/admin/products', {
      name: 'ThinkPad T14 Gen 5',
      description: 'Enterprise 14-inch business laptop.',
      brandId: brand.id,
      model: 'ThinkPad T14 Gen 5',
      categoryId: archivedCat.id,
    });
    expect(archivedCatAttempt.status).toBe(409);

    // Create canonical product in DRAFT (without required ram_gb yet)
    const gtin = `0197532${Math.floor(100000 + Math.random() * 899999)}`;
    const createRes = await adminPost(admin, '/admin/products', {
      name: 'Lenovo ThinkPad T14 Gen 5 (Ultra 5)',
      slug: uniqueSlug('thinkpad-t14-gen-5'),
      description: 'Enterprise 14-inch business laptop with Intel Core Ultra 5.',
      brandId: brand.id,
      model: 'ThinkPad T14 Gen 5',
      manufacturerPartNumber: '21ML0012US',
      gtin,
      categoryId: leafCat.id,
      specifications: [{ key: 'processor', value: 'Intel Core Ultra 5 125U' }],
    });
    expect(createRes.status).toBe(201);
    const product = ProductResponseSchema.parse(await createRes.json());
    createdProductIds.push(product.id);
    expect(product.status).toBe(ProductStatus.DRAFT);

    // Architectural separation: ensure no vendor/commercial fields exist on product
    const rawProduct = product as Record<string, unknown>;
    expect(rawProduct.sellerId).toBeUndefined();
    expect(rawProduct.shopId).toBeUndefined();
    expect(rawProduct.priceMinor).toBeUndefined();
    expect(rawProduct.stock).toBeUndefined();
    expect(rawProduct.condition).toBeUndefined();
    expect(rawProduct.warranty).toBeUndefined();
    expect(rawProduct.returnPolicy).toBeUndefined();

    // Duplicate GTIN protection
    const dupGtin = await adminPost(admin, '/admin/products', {
      name: 'Duplicate GTIN Product',
      slug: uniqueSlug('dup-gtin'),
      description: 'Another description for duplicate GTIN test.',
      brandId: brand.id,
      model: 'ThinkPad T14 Gen 5 Alt',
      manufacturerPartNumber: '21ML0099US',
      gtin,
      categoryId: leafCat.id,
    });
    expect(dupGtin.status).toBe(409);

    // Duplicate Brand + MPN protection (case/space insensitive)
    const dupMpn = await adminPost(admin, '/admin/products', {
      name: 'Duplicate MPN Product',
      slug: uniqueSlug('dup-mpn'),
      description: 'Another description for duplicate MPN test.',
      brandId: brand.id,
      model: 'ThinkPad T14 Gen 5',
      manufacturerPartNumber: '21ml0012us',
      categoryId: leafCat.id,
    });
    expect(dupMpn.status).toBe(409);

    // Different configuration of same model WITH distinct MPN is allowed
    const secondConfigRes = await adminPost(admin, '/admin/products', {
      name: 'Lenovo ThinkPad T14 Gen 5 (Ultra 7)',
      slug: uniqueSlug('thinkpad-t14-gen-5-ultra7'),
      description: 'Enterprise 14-inch business laptop with Intel Core Ultra 7.',
      brandId: brand.id,
      model: 'ThinkPad T14 Gen 5',
      manufacturerPartNumber: '21ML0056US',
      categoryId: leafCat.id,
    });
    expect(secondConfigRes.status).toBe(201);
    const secondConfig = ProductResponseSchema.parse(await secondConfigRes.json());
    createdProductIds.push(secondConfig.id);

    // Publish fails if required specification (ram_gb) is missing
    const publishMissingSpec = await adminPost(
      admin,
      `/admin/products/${product.id}/publish`,
    );
    expect(publishMissingSpec.status).toBe(400);

    // Update product with required ram_gb specification
    const updateSpecRes = await adminPatch(admin, `/admin/products/${product.id}`, {
      specifications: [
        { key: 'processor', value: 'Intel Core Ultra 5 125U' },
        { key: 'ram_gb', value: 16 },
      ],
    });
    expect(updateSpecRes.status).toBe(200);
    const updatedProduct = ProductResponseSchema.parse(await updateSpecRes.json());
    expect(updatedProduct.specifications).toHaveLength(2);

    // Publish succeeds now
    const publishRes = await adminPost(admin, `/admin/products/${product.id}/publish`);
    expect(publishRes.status).toBe(200);
    const published = ProductResponseSchema.parse(await publishRes.json());
    expect(published.status).toBe(ProductStatus.ACTIVE);
    expect(published.publishedAt).not.toBeNull();

    // Search & filter products
    const searchRes = await adminGet(
      admin,
      `/admin/products?categoryId=${leafCat.id}&search=${encodeURIComponent('21ML0012US')}`,
    );
    expect(searchRes.status).toBe(200);
    const searchParsed = AdminProductListResponseSchema.parse(await searchRes.json());
    expect(searchParsed.total).toBe(1);
    expect(searchParsed.data[0].id).toBe(product.id);

    // Archive product
    const archiveRes = await adminPost(admin, `/admin/products/${product.id}/archive`);
    expect(archiveRes.status).toBe(200);
    const archived = ProductResponseSchema.parse(await archiveRes.json());
    expect(archived.status).toBe(ProductStatus.ARCHIVED);

    // Archived product cannot be published or updated
    expect(
      (await adminPost(admin, `/admin/products/${product.id}/publish`)).status,
    ).toBe(409);
    expect(
      (await adminPatch(admin, `/admin/products/${product.id}`, { name: 'Edited' })).status,
    ).toBe(409);

    // Verify audit logs were recorded
    const logs = await prisma.auditLog.findMany({
      where: { entityId: product.id },
      select: { action: true },
    });
    const actions = logs.map((l) => l.action);
    expect(actions).toContain('PRODUCT_CREATED');
    expect(actions).toContain('PRODUCT_UPDATED');
    expect(actions).toContain('PRODUCT_PUBLISHED');
    expect(actions).toContain('PRODUCT_ARCHIVED');

    // Verify brand list endpoint
    const brandListRes = await adminGet(admin, '/admin/brands');
    expect(brandListRes.status).toBe(200);
    AdminBrandListResponseSchema.parse(await brandListRes.json());
  });
});
