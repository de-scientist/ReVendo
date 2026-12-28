import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AttributeDataType,
  BrandStatus,
  CategoryStatus,
  MediaLifecycleStatus,
  MediaModerationStatus,
  Prisma,
  ProductStatus,
} from '@prisma/client';
import {
  PublicCategoryBreadcrumb,
  PublicListProductsQuerySchema,
  PublicMediaItem,
  PublicProductDetail,
  PublicProductListItem,
  PublicProductListResponse,
  PublicProductSort,
  PublicProductSpecification,
} from '@revendo/contracts';
import { PrismaService } from '../database/prisma.service';
import { ENTITY_MEDIA_ASSET_SELECT, EntityMediaService } from '../media/entity-media.service';
import { ACTIVE_PUBLIC_OFFER_WHERE } from '../offers/offers.visibility';
import { CategoriesService } from './categories.service';

interface AggregatedProductRow {
  id: string;
  offerCount: number;
  lowestPriceMinor: bigint;
  highestPriceMinor: bigint;
  totalCount: bigint;
}

@Injectable()
export class PublicProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly categoriesService: CategoriesService,
    @Optional() private readonly entityMediaService?: EntityMediaService,
  ) {}

  async listPublicProducts(queryInput: unknown): Promise<PublicProductListResponse> {
    const parsed = PublicListProductsQuerySchema.safeParse(queryInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid product query parameters',
      );
    }

    const {
      page,
      pageSize,
      search,
      categoryId,
      categorySlug,
      brandId,
      brandSlug,
      minPriceMinor,
      maxPriceMinor,
      condition,
      inStock,
      shopId,
      shopSlug,
      sort,
    } = parsed.data;

    if (inStock === false) {
      return {
        data: [],
        page,
        pageSize,
        total: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: page > 1,
      };
    }

    let categoryIds: string[] | undefined;
    if (categoryId !== undefined || categorySlug !== undefined) {
      const resolved = await this.categoriesService.resolveActiveCategorySubtreeIds({
        categoryId,
        categorySlug,
      });
      if (!resolved || resolved.length === 0) {
        return {
          data: [],
          page,
          pageSize,
          total: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPreviousPage: page > 1,
        };
      }
      categoryIds = resolved;
    }

    const conditions: Prisma.Sql[] = [
      Prisma.sql`p."status" = 'ACTIVE'`,
      Prisma.sql`b."status" = 'ACTIVE'`,
      Prisma.sql`c."status" = 'ACTIVE'`,
      Prisma.sql`o."status" = 'ACTIVE'`,
      Prisma.sql`o."stockQuantity" > 0`,
      Prisma.sql`s."status" = 'ACTIVE'`,
      Prisma.sql`sp."status" = 'APPROVED'`,
      Prisma.sql`u."status" = 'ACTIVE'`,
    ];

    if (categoryIds) {
      conditions.push(Prisma.sql`p."categoryId" IN (${Prisma.join(categoryIds)})`);
    }
    if (brandId !== undefined) {
      conditions.push(Prisma.sql`b."id" = ${brandId}`);
    }
    if (brandSlug !== undefined) {
      conditions.push(Prisma.sql`b."slug" = ${brandSlug}`);
    }
    if (minPriceMinor !== undefined) {
      const minVal = BigInt(minPriceMinor);
      conditions.push(Prisma.sql`o."priceMinor" >= ${minVal}`);
    }
    if (maxPriceMinor !== undefined) {
      const maxVal = BigInt(maxPriceMinor);
      conditions.push(Prisma.sql`o."priceMinor" <= ${maxVal}`);
    }
    if (condition !== undefined) {
      conditions.push(Prisma.sql`o."condition" = ${condition}::"ProductOfferCondition"`);
    }
    if (shopId !== undefined) {
      conditions.push(Prisma.sql`s."id" = ${shopId}`);
    }
    if (shopSlug !== undefined) {
      conditions.push(Prisma.sql`s."slug" = ${shopSlug}`);
    }

    let likePattern: string | null = null;
    if (search !== undefined) {
      const escaped = search.replace(/[\\%_]/g, '\\$&');
      likePattern = `%${escaped}%`;
      conditions.push(
        Prisma.sql`(
          to_tsvector(
            'english',
            coalesce(p."name", '') || ' ' ||
            coalesce(p."model", '') || ' ' ||
            coalesce(p."manufacturerPartNumber", '') || ' ' ||
            coalesce(p."gtin", '') || ' ' ||
            coalesce(p."description", '')
          ) @@ websearch_to_tsquery('english', ${search})
          OR p."name" ILIKE ${likePattern} ESCAPE '\\'
          OR p."model" ILIKE ${likePattern} ESCAPE '\\'
          OR p."manufacturerPartNumber" ILIKE ${likePattern} ESCAPE '\\'
          OR p."gtin" ILIKE ${likePattern} ESCAPE '\\'
          OR b."name" ILIKE ${likePattern} ESCAPE '\\'
          OR c."name" ILIKE ${likePattern} ESCAPE '\\'
        )`,
      );
    }

    const effectiveSort: PublicProductSort =
      sort ?? (search !== undefined ? 'relevance' : 'newest');

    const relevanceExpr =
      search !== undefined && likePattern !== null
        ? Prisma.sql`(
            ts_rank_cd(
              to_tsvector(
                'english',
                coalesce(p."name", '') || ' ' ||
                coalesce(p."model", '') || ' ' ||
                coalesce(p."manufacturerPartNumber", '') || ' ' ||
                coalesce(p."gtin", '') || ' ' ||
                coalesce(p."description", '')
              ),
              websearch_to_tsquery('english', ${search})
            )
            + CASE WHEN p."name" ILIKE ${likePattern} ESCAPE '\\' THEN 1.0 ELSE 0.0 END
            + CASE WHEN p."model" ILIKE ${likePattern} ESCAPE '\\' OR b."name" ILIKE ${likePattern} ESCAPE '\\' THEN 0.5 ELSE 0.0 END
          )`
        : Prisma.sql`0.0`;

    let orderBySql: Prisma.Sql;
    switch (effectiveSort) {
      case 'price_asc':
        orderBySql = Prisma.sql`"lowestPriceMinor" ASC, p."id" ASC`;
        break;
      case 'price_desc':
        orderBySql = Prisma.sql`"lowestPriceMinor" DESC, p."id" ASC`;
        break;
      case 'name_asc':
        orderBySql = Prisma.sql`p."name" ASC, p."id" ASC`;
        break;
      case 'relevance':
        orderBySql =
          search !== undefined
            ? Prisma.sql`"relevanceScore" DESC, p."publishedAt" DESC NULLS LAST, p."createdAt" DESC, p."id" ASC`
            : Prisma.sql`p."publishedAt" DESC NULLS LAST, p."createdAt" DESC, p."id" ASC`;
        break;
      case 'newest':
      default:
        orderBySql = Prisma.sql`p."publishedAt" DESC NULLS LAST, p."createdAt" DESC, p."id" ASC`;
        break;
    }

    const offset = (page - 1) * pageSize;
    const whereClause = Prisma.join(conditions, ' AND ');

    const rows = await this.prisma.$queryRaw<AggregatedProductRow[]>`
      WITH filtered AS (
        SELECT
          p."id",
          p."name",
          p."publishedAt",
          p."createdAt",
          COUNT(o."id")::int AS "offerCount",
          MIN(o."priceMinor") AS "lowestPriceMinor",
          MAX(o."priceMinor") AS "highestPriceMinor",
          MAX(${relevanceExpr}) AS "relevanceScore"
        FROM "Product" p
        INNER JOIN "Brand" b ON b."id" = p."brandId"
        INNER JOIN "Category" c ON c."id" = p."categoryId"
        INNER JOIN "ProductOffer" o ON o."productId" = p."id"
        INNER JOIN "Shop" s ON s."id" = o."shopId"
        INNER JOIN "SellerProfile" sp ON sp."id" = o."sellerProfileId"
        INNER JOIN "User" u ON u."id" = sp."userId"
        WHERE ${whereClause}
        GROUP BY p."id", p."name", p."publishedAt", p."createdAt"
      )
      SELECT
        f."id",
        f."offerCount",
        f."lowestPriceMinor",
        f."highestPriceMinor",
        COUNT(*) OVER() AS "totalCount"
      FROM filtered f
      INNER JOIN "Product" p ON p."id" = f."id"
      ORDER BY ${orderBySql}
      LIMIT ${pageSize}
      OFFSET ${offset}
    `;

    if (rows.length === 0) {
      // If page > 1, we still need accurate total when possible or 0 if page == 1
      const total =
        page === 1
          ? 0
          : await this.countFilteredProducts(whereClause);
      const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
      return {
        data: [],
        page,
        pageSize,
        total,
        totalPages,
        hasNextPage: false,
        hasPreviousPage: page > 1 && total > 0,
      };
    }

    const total = Number(rows[0].totalCount);
    const totalPages = Math.ceil(total / pageSize);
    const productIds = rows.map((r) => r.id);

    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      select: {
        id: true,
        name: true,
        slug: true,
        model: true,
        manufacturerPartNumber: true,
        publishedAt: true,
        brand: {
          select: { id: true, name: true, slug: true },
        },
        category: {
          select: { id: true, name: true, slug: true },
        },
        media: {
          where: {
            mediaAsset: {
              lifecycleStatus: MediaLifecycleStatus.READY,
              moderationStatus: MediaModerationStatus.APPROVED,
            },
          },
          orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
          take: 1,
          select: {
            id: true,
            sortOrder: true,
            isPrimary: true,
            altText: true,
            mediaAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
          },
        },
      },
    });

    const productById = new Map(products.map((p) => [p.id, p]));
    const data: PublicProductListItem[] = [];

    for (const row of rows) {
      const product = productById.get(row.id);
      if (!product) continue;

      const primaryMediaRecord = product.media[0];
      const primaryMedia: PublicMediaItem | null =
        primaryMediaRecord && this.entityMediaService
          ? this.entityMediaService.toPublicMediaItem(primaryMediaRecord)
          : null;

      data.push({
        id: product.id,
        name: product.name,
        slug: product.slug,
        model: product.model,
        manufacturerPartNumber: product.manufacturerPartNumber,
        brand: product.brand,
        category: product.category,
        primaryMedia,
        offerSummary: {
          offerCount: row.offerCount,
          lowestPriceMinor: row.lowestPriceMinor.toString(),
          highestPriceMinor: row.highestPriceMinor.toString(),
          currency: 'KES',
          inStock: true,
        },
        publishedAt: product.publishedAt ? product.publishedAt.toISOString() : null,
      });
    }

    return {
      data,
      page,
      pageSize,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    };
  }

  async getPublicProductBySlug(productSlug: string): Promise<PublicProductDetail> {
    const normalizedSlug = productSlug.trim().toLowerCase();
    if (!normalizedSlug || normalizedSlug.length > 220) {
      throw new NotFoundException('Product not found');
    }

    const product = await this.prisma.product.findFirst({
      where: {
        slug: normalizedSlug,
        status: ProductStatus.ACTIVE,
        brand: { status: BrandStatus.ACTIVE },
        category: { status: CategoryStatus.ACTIVE },
      },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        model: true,
        manufacturerPartNumber: true,
        gtin: true,
        categoryId: true,
        publishedAt: true,
        brand: {
          select: { id: true, name: true, slug: true },
        },
        category: {
          select: { id: true, name: true, slug: true, parentId: true },
        },
        specifications: {
          orderBy: [
            { attributeDefinition: { sortOrder: 'asc' } },
            { attributeDefinition: { key: 'asc' } },
          ],
          select: {
            valueString: true,
            valueNumber: true,
            valueBoolean: true,
            attributeDefinition: {
              select: {
                categoryId: true,
                key: true,
                label: true,
                dataType: true,
                unit: true,
              },
            },
          },
        },
        media: {
          where: {
            mediaAsset: {
              lifecycleStatus: MediaLifecycleStatus.READY,
              moderationStatus: MediaModerationStatus.APPROVED,
            },
          },
          orderBy: { sortOrder: 'asc' },
          select: {
            id: true,
            sortOrder: true,
            isPrimary: true,
            altText: true,
            mediaAsset: { select: ENTITY_MEDIA_ASSET_SELECT },
          },
        },
      },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const [offerAggregate, categoryPath] = await Promise.all([
      this.prisma.productOffer.aggregate({
        where: {
          productId: product.id,
          ...ACTIVE_PUBLIC_OFFER_WHERE,
        },
        _count: { _all: true },
        _min: { priceMinor: true },
        _max: { priceMinor: true },
      }),
      this.buildCategoryPath(product.category),
    ]);

    if (
      offerAggregate._count._all === 0 ||
      offerAggregate._min.priceMinor === null ||
      offerAggregate._max.priceMinor === null
    ) {
      throw new NotFoundException('Product not found');
    }

    const specifications: PublicProductSpecification[] = [];
    for (const spec of product.specifications) {
      if (spec.attributeDefinition.categoryId !== product.categoryId) {
        continue;
      }
      const value = this.extractSpecValue(spec);
      if (value === null) continue;
      specifications.push({
        key: spec.attributeDefinition.key,
        label: spec.attributeDefinition.label,
        dataType: spec.attributeDefinition.dataType,
        unit: spec.attributeDefinition.unit,
        value,
      });
    }

    const media: PublicMediaItem[] = this.entityMediaService
      ? product.media
          .map((m) => this.entityMediaService!.toPublicMediaItem(m))
          .filter((m): m is PublicMediaItem => m !== null)
      : [];

    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      description: product.description,
      model: product.model,
      manufacturerPartNumber: product.manufacturerPartNumber,
      gtin: product.gtin,
      brand: product.brand,
      category: {
        id: product.category.id,
        name: product.category.name,
        slug: product.category.slug,
      },
      categoryPath,
      specifications,
      media,
      offerSummary: {
        offerCount: offerAggregate._count._all,
        lowestPriceMinor: offerAggregate._min.priceMinor.toString(),
        highestPriceMinor: offerAggregate._max.priceMinor.toString(),
        currency: 'KES',
        inStock: true,
      },
      publishedAt: product.publishedAt ? product.publishedAt.toISOString() : null,
    };
  }

  private async countFilteredProducts(whereClause: Prisma.Sql): Promise<number> {
    const result = await this.prisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(DISTINCT p."id") AS cnt
      FROM "Product" p
      INNER JOIN "Brand" b ON b."id" = p."brandId"
      INNER JOIN "Category" c ON c."id" = p."categoryId"
      INNER JOIN "ProductOffer" o ON o."productId" = p."id"
      INNER JOIN "Shop" s ON s."id" = o."shopId"
      INNER JOIN "SellerProfile" sp ON sp."id" = o."sellerProfileId"
      INNER JOIN "User" u ON u."id" = sp."userId"
      WHERE ${whereClause}
    `;
    return Number(result[0]?.cnt ?? 0);
  }

  private async buildCategoryPath(leaf: {
    id: string;
    name: string;
    slug: string;
    parentId: string | null;
  }): Promise<PublicCategoryBreadcrumb[]> {
    const path: PublicCategoryBreadcrumb[] = [
      { id: leaf.id, name: leaf.name, slug: leaf.slug },
    ];
    let cursor = leaf.parentId;
    const visited = new Set<string>([leaf.id]);

    while (cursor && !visited.has(cursor)) {
      visited.add(cursor);
      const parent = await this.prisma.category.findFirst({
        where: { id: cursor, status: CategoryStatus.ACTIVE },
        select: { id: true, name: true, slug: true, parentId: true },
      });
      if (!parent) break;
      path.unshift({ id: parent.id, name: parent.name, slug: parent.slug });
      cursor = parent.parentId;
    }

    return path;
  }

  private extractSpecValue(spec: {
    valueString: string | null;
    valueNumber: number | null;
    valueBoolean: boolean | null;
    attributeDefinition: { dataType: AttributeDataType };
  }): string | number | boolean | null {
    switch (spec.attributeDefinition.dataType) {
      case AttributeDataType.NUMBER:
        return spec.valueNumber;
      case AttributeDataType.BOOLEAN:
        return spec.valueBoolean;
      case AttributeDataType.STRING:
      case AttributeDataType.ENUM:
      default:
        return spec.valueString;
    }
  }
}
