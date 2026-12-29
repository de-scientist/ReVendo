import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AttributeDataType,
  BrandStatus,
  CategoryStatus,
  Prisma,
  ProductStatus,
} from '@prisma/client';
import {
  AdminListProductsQuerySchema,
  AdminProductListResponse,
  CreateProductRequestSchema,
  ProductResponse,
  ProductSpecificationInput,
  ProductSpecificationResponse,
  UpdateProductRequestSchema,
  normalizeCatalogueSlug,
  normalizeManufacturerPartNumber,
  normalizeProductModel,
} from '@revendo/contracts';
import type { RequestMetadata } from '../auth/auth.service';
import { PrismaService } from '../database/prisma.service';
import { ENTITY_MEDIA_ASSET_SELECT, EntityMediaService } from '../media/entity-media.service';

const PRODUCT_SELECT = {
  id: true,
  name: true,
  slug: true,
  description: true,
  brandId: true,
  brand: {
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
    },
  },
  model: true,
  normalizedModel: true,
  manufacturerPartNumber: true,
  normalizedMpn: true,
  gtin: true,
  categoryId: true,
  category: {
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
    },
  },
  status: true,
  publishedAt: true,
  archivedAt: true,
  specifications: {
    orderBy: [
      { attributeDefinition: { sortOrder: 'asc' } },
      { attributeDefinition: { key: 'asc' } },
    ],
    select: {
      attributeDefinitionId: true,
      valueString: true,
      valueNumber: true,
      valueBoolean: true,
      attributeDefinition: {
        select: {
          key: true,
          label: true,
          dataType: true,
          unit: true,
        },
      },
    },
  },
  media: {
    orderBy: { sortOrder: 'asc' },
    select: {
      id: true,
      sortOrder: true,
      isPrimary: true,
      altText: true,
      mediaAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
    },
  },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ProductSelect;

type ProductRecord = Prisma.ProductGetPayload<{ select: typeof PRODUCT_SELECT }>;

interface ValidatedSpecWrite {
  attributeDefinitionId: string;
  valueString: string | null;
  valueNumber: number | null;
  valueBoolean: boolean | null;
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly entityMediaService?: EntityMediaService,
  ) {}

  async createProduct(
    actorId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<ProductResponse> {
    const parsed = CreateProductRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid canonical product payload',
      );
    }

    const data = parsed.data;
    const normalizedModel = normalizeProductModel(data.model);
    const normalizedMpn = data.manufacturerPartNumber
      ? normalizeManufacturerPartNumber(data.manufacturerPartNumber)
      : null;
    const gtin = data.gtin ?? null;

    return this.prisma.$transaction(async (tx) => {
      const [category, brand] = await Promise.all([
        this.assertActiveLeafCategory(tx, data.categoryId),
        this.assertActiveBrand(tx, data.brandId),
      ]);

      const slug =
        data.slug ?? normalizeCatalogueSlug(`${brand.name} ${data.name}`);
      if (slug.length < 2 || slug.length > 220) {
        throw new BadRequestException('Product slug must be between 2 and 220 characters');
      }

      await this.assertNoIdentityCollision(tx, {
        excludeProductId: null,
        slug,
        brandId: brand.id,
        normalizedModel,
        normalizedMpn,
        gtin,
      });

      const specWrites = await this.validateSpecifications(
        tx,
        category.id,
        data.specifications ?? [],
      );

      let created: ProductRecord;
      try {
        created = await tx.product.create({
          data: {
            name: data.name,
            slug,
            description: data.description,
            brandId: brand.id,
            model: data.model,
            normalizedModel,
            manufacturerPartNumber: data.manufacturerPartNumber ?? null,
            normalizedMpn,
            gtin,
            categoryId: category.id,
            status: ProductStatus.DRAFT,
            ...(specWrites.length > 0
              ? {
                  specifications: {
                    create: specWrites,
                  },
                }
              : {}),
          },
          select: PRODUCT_SELECT,
        });
      } catch (error) {
        this.handleUniqueError(error);
      }

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'PRODUCT_CREATED',
          entityType: 'Product',
          entityId: created.id,
          before: Prisma.JsonNull,
          after: {
            name: created.name,
            slug: created.slug,
            brandId: created.brandId,
            categoryId: created.categoryId,
            model: created.model,
            manufacturerPartNumber: created.manufacturerPartNumber,
            gtin: created.gtin,
            status: created.status,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toResponse(created);
    });
  }

  async listProductsAdmin(queryInput: unknown): Promise<AdminProductListResponse> {
    const parsed = AdminListProductsQuerySchema.safeParse(queryInput);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid product query parameters',
      );
    }

    const { page, pageSize, categoryId, brandId, status, search, sort } = parsed.data;
    const where: Prisma.ProductWhereInput = {};
    if (categoryId !== undefined) where.categoryId = categoryId;
    if (brandId !== undefined) where.brandId = brandId;
    if (status !== undefined) where.status = status;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { model: { contains: search, mode: 'insensitive' } },
        { manufacturerPartNumber: { contains: search, mode: 'insensitive' } },
        { gtin: { contains: search, mode: 'insensitive' } },
        { brand: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const orderBy: Prisma.ProductOrderByWithRelationInput[] =
      sort === 'name_asc'
        ? [{ name: 'asc' }, { id: 'asc' }]
        : sort === 'name_desc'
          ? [{ name: 'desc' }, { id: 'asc' }]
          : [{ createdAt: 'desc' }, { id: 'asc' }];

    const [total, items] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: PRODUCT_SELECT,
      }),
    ]);

    return {
      data: items.map((p) => this.toResponse(p)),
      page,
      pageSize,
      total,
    };
  }

  async listPublishedProductsForVendor(queryInput: unknown): Promise<AdminProductListResponse> {
    const parsed = AdminListProductsQuerySchema.safeParse(queryInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid product query parameters',
      );
    }

    const { page, pageSize, categoryId, brandId, search, sort } = parsed.data;
    const where: Prisma.ProductWhereInput = {
      status: ProductStatus.ACTIVE,
      brand: { status: BrandStatus.ACTIVE },
      category: { status: CategoryStatus.ACTIVE },
    };
    if (categoryId !== undefined) where.categoryId = categoryId;
    if (brandId !== undefined) where.brandId = brandId;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { model: { contains: search, mode: 'insensitive' } },
        { manufacturerPartNumber: { contains: search, mode: 'insensitive' } },
        { gtin: { contains: search, mode: 'insensitive' } },
        { brand: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const orderBy: Prisma.ProductOrderByWithRelationInput[] =
      sort === 'name_asc'
        ? [{ name: 'asc' }, { id: 'asc' }]
        : sort === 'name_desc'
          ? [{ name: 'desc' }, { id: 'asc' }]
          : [{ createdAt: 'desc' }, { id: 'asc' }];

    const [total, items] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: PRODUCT_SELECT,
      }),
    ]);

    return {
      data: items.map((p) => this.toResponse(p)),
      page,
      pageSize,
      total,
    };
  }

  async getProductAdmin(productId: string): Promise<ProductResponse> {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: PRODUCT_SELECT,
    });
    if (!product) {
      throw new NotFoundException('Canonical product not found');
    }
    return this.toResponse(product);
  }

  async updateProduct(
    actorId: string,
    productId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<ProductResponse> {
    const parsed = UpdateProductRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid canonical product update payload',
      );
    }

    const data = parsed.data;

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.product.findUnique({
        where: { id: productId },
        select: PRODUCT_SELECT,
      });
      if (!existing) {
        throw new NotFoundException('Canonical product not found');
      }
      if (existing.status === ProductStatus.ARCHIVED) {
        throw new ConflictException('Archived products cannot be edited');
      }

      const nextCategoryId = data.categoryId ?? existing.categoryId;
      const nextBrandId = data.brandId ?? existing.brandId;
      const nextModel = data.model ?? existing.model;
      const nextNormalizedModel = normalizeProductModel(nextModel);
      const nextMpn =
        data.manufacturerPartNumber !== undefined
          ? data.manufacturerPartNumber
          : existing.manufacturerPartNumber;
      const nextNormalizedMpn = nextMpn ? normalizeManufacturerPartNumber(nextMpn) : null;
      const nextGtin = data.gtin !== undefined ? data.gtin : existing.gtin;
      const nextSlug = data.slug ?? existing.slug;

      const categoryChanged = nextCategoryId !== existing.categoryId;
      const brandChanged = nextBrandId !== existing.brandId;
      const identityChanged =
        categoryChanged ||
        brandChanged ||
        nextModel !== existing.model ||
        nextMpn !== existing.manufacturerPartNumber ||
        nextGtin !== existing.gtin;

      if (categoryChanged) {
        await this.assertActiveLeafCategory(tx, nextCategoryId);
      }
      if (brandChanged) {
        await this.assertActiveBrand(tx, nextBrandId);
      }

      if (identityChanged || nextSlug !== existing.slug) {
        await this.assertNoIdentityCollision(tx, {
          excludeProductId: productId,
          slug: nextSlug,
          brandId: nextBrandId,
          normalizedModel: nextNormalizedModel,
          normalizedMpn: nextNormalizedMpn,
          gtin: nextGtin,
        });
      }

      if (categoryChanged && data.specifications === undefined) {
        await tx.productSpecificationValue.deleteMany({ where: { productId } });
      }

      let specWrites: ValidatedSpecWrite[] | undefined;
      if (data.specifications !== undefined) {
        specWrites = await this.validateSpecifications(
          tx,
          nextCategoryId,
          data.specifications,
        );
        await tx.productSpecificationValue.deleteMany({ where: { productId } });
      }

      let updated: ProductRecord;
      try {
        updated = await tx.product.update({
          where: { id: productId },
          data: {
            ...(data.name !== undefined ? { name: data.name } : {}),
            ...(data.slug !== undefined ? { slug: data.slug } : {}),
            ...(data.description !== undefined ? { description: data.description } : {}),
            ...(brandChanged ? { brandId: nextBrandId } : {}),
            ...(data.model !== undefined
              ? { model: nextModel, normalizedModel: nextNormalizedModel }
              : {}),
            ...(data.manufacturerPartNumber !== undefined
              ? {
                  manufacturerPartNumber: nextMpn,
                  normalizedMpn: nextNormalizedMpn,
                }
              : {}),
            ...(data.gtin !== undefined ? { gtin: nextGtin } : {}),
            ...(categoryChanged ? { categoryId: nextCategoryId } : {}),
            ...(specWrites && specWrites.length > 0
              ? { specifications: { create: specWrites } }
              : {}),
          },
          select: PRODUCT_SELECT,
        });
      } catch (error) {
        this.handleUniqueError(error);
      }

      if (identityChanged) {
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'PRODUCT_IDENTITY_UPDATED',
            entityType: 'Product',
            entityId: updated.id,
            before: {
              brandId: existing.brandId,
              categoryId: existing.categoryId,
              model: existing.model,
              manufacturerPartNumber: existing.manufacturerPartNumber,
              gtin: existing.gtin,
            },
            after: {
              brandId: updated.brandId,
              categoryId: updated.categoryId,
              model: updated.model,
              manufacturerPartNumber: updated.manufacturerPartNumber,
              gtin: updated.gtin,
            },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });
      }

      const nonIdentityChanged =
        data.name !== undefined ||
        data.slug !== undefined ||
        data.description !== undefined ||
        data.specifications !== undefined;

      if (nonIdentityChanged || !identityChanged) {
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'PRODUCT_UPDATED',
            entityType: 'Product',
            entityId: updated.id,
            before: {
              name: existing.name,
              slug: existing.slug,
              specificationsCount: existing.specifications.length,
            },
            after: {
              name: updated.name,
              slug: updated.slug,
              specificationsCount: updated.specifications.length,
            },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });
      }

      return this.toResponse(updated);
    });
  }

  async publishProduct(
    actorId: string,
    productId: string,
    meta: RequestMetadata = {},
  ): Promise<ProductResponse> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.product.findUnique({
        where: { id: productId },
        select: PRODUCT_SELECT,
      });
      if (!existing) {
        throw new NotFoundException('Canonical product not found');
      }
      if (existing.status === ProductStatus.ARCHIVED) {
        throw new ConflictException('Archived products cannot be published');
      }
      if (existing.status === ProductStatus.ACTIVE) {
        return this.toResponse(existing);
      }

      await Promise.all([
        this.assertActiveLeafCategory(tx, existing.categoryId),
        this.assertActiveBrand(tx, existing.brandId),
      ]);

      const requiredDefs = await tx.categoryAttributeDefinition.findMany({
        where: { categoryId: existing.categoryId, isRequired: true },
        select: { id: true, key: true },
      });
      const presentIds = new Set(
        existing.specifications.map((s) => s.attributeDefinitionId),
      );
      const missingKeys = requiredDefs
        .filter((d) => !presentIds.has(d.id))
        .map((d) => d.key);

      if (missingKeys.length > 0) {
        throw new BadRequestException(
          `Missing required category specifications: ${missingKeys.join(', ')}`,
        );
      }

      const updated = await tx.product.update({
        where: { id: productId },
        data: {
          status: ProductStatus.ACTIVE,
          publishedAt: existing.publishedAt ?? new Date(),
        },
        select: PRODUCT_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'PRODUCT_PUBLISHED',
          entityType: 'Product',
          entityId: updated.id,
          before: { status: existing.status },
          after: {
            status: updated.status,
            publishedAt: updated.publishedAt?.toISOString() ?? null,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toResponse(updated);
    });
  }

  async archiveProduct(
    actorId: string,
    productId: string,
    meta: RequestMetadata = {},
  ): Promise<ProductResponse> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.product.findUnique({
        where: { id: productId },
        select: PRODUCT_SELECT,
      });
      if (!existing) {
        throw new NotFoundException('Canonical product not found');
      }
      if (existing.status === ProductStatus.ARCHIVED) {
        throw new ConflictException('Product is already archived');
      }

      const updated = await tx.product.update({
        where: { id: productId },
        data: {
          status: ProductStatus.ARCHIVED,
          archivedAt: new Date(),
        },
        select: PRODUCT_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'PRODUCT_ARCHIVED',
          entityType: 'Product',
          entityId: updated.id,
          before: { status: existing.status },
          after: {
            status: updated.status,
            archivedAt: updated.archivedAt?.toISOString() ?? null,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toResponse(updated);
    });
  }

  private async assertActiveLeafCategory(
    tx: Prisma.TransactionClient,
    categoryId: string,
  ): Promise<{ id: string }> {
    const category = await tx.category.findUnique({
      where: { id: categoryId },
      select: {
        id: true,
        status: true,
        _count: {
          select: {
            children: {
              where: { status: { not: CategoryStatus.ARCHIVED } },
            },
          },
        },
      },
    });
    if (!category) {
      throw new BadRequestException('Referenced category does not exist');
    }
    if (category.status !== CategoryStatus.ACTIVE) {
      throw new ConflictException(
        'Canonical products can only be assigned to ACTIVE categories',
      );
    }
    if (category._count.children > 0) {
      throw new BadRequestException(
        'Canonical products must be assigned to a leaf category without active/draft child categories',
      );
    }
    return { id: category.id };
  }

  private async assertActiveBrand(
    tx: Prisma.TransactionClient,
    brandId: string,
  ): Promise<{ id: string; name: string }> {
    const brand = await tx.brand.findUnique({
      where: { id: brandId },
      select: { id: true, name: true, status: true },
    });
    if (!brand) {
      throw new BadRequestException('Referenced brand does not exist');
    }
    if (brand.status !== BrandStatus.ACTIVE) {
      throw new ConflictException(
        'Canonical products can only be assigned to ACTIVE brands',
      );
    }
    return { id: brand.id, name: brand.name };
  }

  private async assertNoIdentityCollision(
    tx: Prisma.TransactionClient,
    params: {
      excludeProductId: string | null;
      slug: string;
      brandId: string;
      normalizedModel: string;
      normalizedMpn: string | null;
      gtin: string | null;
    },
  ): Promise<void> {
    const excludeClause = params.excludeProductId
      ? { id: { not: params.excludeProductId } }
      : {};

    const slugMatch = await tx.product.findFirst({
      where: { ...excludeClause, slug: params.slug },
      select: { id: true },
    });
    if (slugMatch) {
      throw new ConflictException('A canonical product with this slug already exists');
    }

    if (params.gtin) {
      const gtinMatch = await tx.product.findFirst({
        where: { ...excludeClause, gtin: params.gtin },
        select: { id: true },
      });
      if (gtinMatch) {
        throw new ConflictException('A canonical product with this GTIN already exists');
      }
    }

    if (params.normalizedMpn) {
      const mpnMatch = await tx.product.findFirst({
        where: {
          ...excludeClause,
          brandId: params.brandId,
          normalizedMpn: params.normalizedMpn,
        },
        select: { id: true },
      });
      if (mpnMatch) {
        throw new ConflictException(
          'A canonical product with this brand and manufacturer part number already exists',
        );
      }
    }

    if (!params.gtin && !params.normalizedMpn) {
      const modelMatch = await tx.product.findFirst({
        where: {
          ...excludeClause,
          brandId: params.brandId,
          normalizedModel: params.normalizedModel,
          gtin: null,
          normalizedMpn: null,
          status: { not: ProductStatus.ARCHIVED },
        },
        select: { id: true },
      });
      if (modelMatch) {
        throw new ConflictException(
          'A canonical product with this brand and model already exists without a distinguishing MPN or GTIN',
        );
      }
    }
  }

  private async validateSpecifications(
    tx: Prisma.TransactionClient,
    categoryId: string,
    inputs: ProductSpecificationInput[],
  ): Promise<ValidatedSpecWrite[]> {
    if (inputs.length === 0) return [];

    const definitions = await tx.categoryAttributeDefinition.findMany({
      where: { categoryId },
      select: {
        id: true,
        key: true,
        dataType: true,
        allowedValues: true,
      },
    });
    const defByKey = new Map(definitions.map((d) => [d.key, d]));
    const seenKeys = new Set<string>();
    const writes: ValidatedSpecWrite[] = [];

    for (const spec of inputs) {
      if (seenKeys.has(spec.key)) {
        throw new BadRequestException(
          `Duplicate specification key "${spec.key}" in payload`,
        );
      }
      seenKeys.add(spec.key);

      const def = defByKey.get(spec.key);
      if (!def) {
        throw new BadRequestException(
          `Specification key "${spec.key}" is not defined for this category`,
        );
      }

      if (def.dataType === AttributeDataType.STRING) {
        if (typeof spec.value !== 'string') {
          throw new BadRequestException(
            `Specification "${spec.key}" must be a string`,
          );
        }
        writes.push({
          attributeDefinitionId: def.id,
          valueString: spec.value,
          valueNumber: null,
          valueBoolean: null,
        });
      } else if (def.dataType === AttributeDataType.NUMBER) {
        if (typeof spec.value !== 'number' || !Number.isFinite(spec.value)) {
          throw new BadRequestException(
            `Specification "${spec.key}" must be a finite number`,
          );
        }
        writes.push({
          attributeDefinitionId: def.id,
          valueString: null,
          valueNumber: spec.value,
          valueBoolean: null,
        });
      } else if (def.dataType === AttributeDataType.BOOLEAN) {
        if (typeof spec.value !== 'boolean') {
          throw new BadRequestException(
            `Specification "${spec.key}" must be a boolean`,
          );
        }
        writes.push({
          attributeDefinitionId: def.id,
          valueString: null,
          valueNumber: null,
          valueBoolean: spec.value,
        });
      } else if (def.dataType === AttributeDataType.ENUM) {
        const allowed = Array.isArray(def.allowedValues)
          ? (def.allowedValues as string[])
          : [];
        if (typeof spec.value !== 'string' || !allowed.includes(spec.value)) {
          throw new BadRequestException(
            `Specification "${spec.key}" must be one of: ${allowed.join(', ')}`,
          );
        }
        writes.push({
          attributeDefinitionId: def.id,
          valueString: spec.value,
          valueNumber: null,
          valueBoolean: null,
        });
      }
    }

    return writes;
  }

  private toResponse(p: ProductRecord): ProductResponse {
    const specifications: ProductSpecificationResponse[] = p.specifications.map((s) => {
      const def = s.attributeDefinition;
      let value: string | number | boolean = '';
      if (def.dataType === AttributeDataType.NUMBER) {
        value = s.valueNumber ?? 0;
      } else if (def.dataType === AttributeDataType.BOOLEAN) {
        value = s.valueBoolean ?? false;
      } else {
        value = s.valueString ?? '';
      }
      return {
        attributeDefinitionId: s.attributeDefinitionId,
        key: def.key,
        label: def.label,
        dataType: def.dataType,
        unit: def.unit,
        value,
      };
    });

    return {
      id: p.id,
      name: p.name,
      slug: p.slug,
      description: p.description,
      brandId: p.brandId,
      brand: p.brand,
      model: p.model,
      manufacturerPartNumber: p.manufacturerPartNumber,
      gtin: p.gtin,
      categoryId: p.categoryId,
      category: p.category,
      status: p.status,
      publishedAt: p.publishedAt ? p.publishedAt.toISOString() : null,
      archivedAt: p.archivedAt ? p.archivedAt.toISOString() : null,
      specifications,
      media: this.entityMediaService
        ? p.media.map((m) => this.entityMediaService!.toEntityMediaItem(m))
        : [],
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  private handleUniqueError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException(
        'A canonical product with this slug, GTIN, or brand+MPN already exists',
      );
    }
    throw error;
  }
}
