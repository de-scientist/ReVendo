import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BrandStatus, CategoryStatus, Prisma, ProductStatus } from '@prisma/client';
import {
  AdminCategoryListResponse,
  AdminListCategoriesQuerySchema,
  CategoryAttributeDefinitionResponse,
  CategoryDetail,
  CategorySummary,
  CategoryTreeNode,
  CategoryTreeResponse,
  CreateCategoryAttributeDefinitionRequestSchema,
  CreateCategoryRequestSchema,
  UpdateCategoryRequestSchema,
  normalizeCatalogueSlug,
} from '@revendo/contracts';
import type { RequestMetadata } from '../auth/auth.service';
import { PrismaService } from '../database/prisma.service';
import { ACTIVE_PUBLIC_OFFER_WHERE } from '../offers/offers.visibility';

const CATEGORY_SELECT = {
  id: true,
  name: true,
  slug: true,
  description: true,
  parentId: true,
  status: true,
  sortOrder: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CategorySelect;

const ATTRIBUTE_DEF_SELECT = {
  id: true,
  categoryId: true,
  key: true,
  label: true,
  dataType: true,
  unit: true,
  isRequired: true,
  allowedValues: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CategoryAttributeDefinitionSelect;

type CategoryRecord = Prisma.CategoryGetPayload<{ select: typeof CATEGORY_SELECT }>;
type AttributeDefRecord = Prisma.CategoryAttributeDefinitionGetPayload<{
  select: typeof ATTRIBUTE_DEF_SELECT;
}>;

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  async createCategory(
    actorId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<CategorySummary> {
    const parsed = CreateCategoryRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid category payload',
      );
    }

    const data = parsed.data;
    const requestedStatus = data.status ?? 'DRAFT';
    const slug = data.slug ?? normalizeCatalogueSlug(data.name);
    if (slug.length < 2) {
      throw new BadRequestException('Category slug must be at least 2 characters');
    }

    return this.prisma.$transaction(async (tx) => {
      if (data.parentId) {
        await this.assertValidParent(tx, null, data.parentId, requestedStatus);
      }

      const existingSlug = await tx.category.findUnique({
        where: { slug },
        select: { id: true },
      });
      if (existingSlug) {
        throw new ConflictException('A category with this slug already exists');
      }

      let created: CategoryRecord;
      try {
        created = await tx.category.create({
          data: {
            name: data.name,
            slug,
            description: data.description ?? null,
            parentId: data.parentId ?? null,
            sortOrder: data.sortOrder ?? 0,
            status: requestedStatus,
          },
          select: CATEGORY_SELECT,
        });
      } catch (error) {
        this.handleUniqueError(error);
      }

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'CATEGORY_CREATED',
          entityType: 'Category',
          entityId: created.id,
          before: Prisma.JsonNull,
          after: {
            name: created.name,
            slug: created.slug,
            parentId: created.parentId,
            status: created.status,
            sortOrder: created.sortOrder,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toSummary(created);
    });
  }

  async listCategoriesAdmin(queryInput: unknown): Promise<AdminCategoryListResponse> {
    const parsed = AdminListCategoriesQuerySchema.safeParse(queryInput);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid category query parameters',
      );
    }

    const { page, pageSize, parentId, rootOnly, status, search, sort } = parsed.data;
    const where: Prisma.CategoryWhereInput = {};

    if (rootOnly) {
      where.parentId = null;
    } else if (parentId !== undefined) {
      where.parentId = parentId;
    }
    if (status !== undefined) {
      where.status = status;
    }
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { slug: { contains: search, mode: 'insensitive' } },
      ];
    }

    const orderBy: Prisma.CategoryOrderByWithRelationInput[] =
      sort === 'name_asc'
        ? [{ name: 'asc' }, { id: 'asc' }]
        : sort === 'name_desc'
          ? [{ name: 'desc' }, { id: 'asc' }]
          : sort === 'newest'
            ? [{ createdAt: 'desc' }, { id: 'asc' }]
            : [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }];

    const [total, items] = await Promise.all([
      this.prisma.category.count({ where }),
      this.prisma.category.findMany({
        where,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: CATEGORY_SELECT,
      }),
    ]);

    return {
      data: items.map((c) => this.toSummary(c)),
      page,
      pageSize,
      total,
    };
  }

  async getCategoryTreeAdmin(status?: CategoryStatus): Promise<CategoryTreeResponse> {
    const where: Prisma.CategoryWhereInput = status ? { status } : {};
    const rows = await this.prisma.category.findMany({
      where,
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      select: CATEGORY_SELECT,
    });

    return { categories: this.buildTree(rows) };
  }

  async getCategoryTreePublic(): Promise<CategoryTreeResponse> {
    const [rows, counts] = await Promise.all([
      this.prisma.category.findMany({
        where: { status: CategoryStatus.ACTIVE },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        select: CATEGORY_SELECT,
      }),
      this.prisma.product.groupBy({
        by: ['categoryId'],
        where: {
          status: ProductStatus.ACTIVE,
          brand: { status: BrandStatus.ACTIVE },
          category: { status: CategoryStatus.ACTIVE },
          offers: { some: ACTIVE_PUBLIC_OFFER_WHERE },
        },
        _count: { _all: true },
      }),
    ]);

    const directCounts = new Map<string, number>();
    for (const row of counts) {
      directCounts.set(row.categoryId, row._count._all);
    }

    return { categories: this.buildTree(rows, directCounts) };
  }

  /**
   * Resolves an ACTIVE category by id or slug and returns all ACTIVE category IDs
   * in its subtree (itself + active descendants). Returns null if the requested
   * category does not exist or is not ACTIVE.
   */
  async resolveActiveCategorySubtreeIds(filter: {
    categoryId?: string;
    categorySlug?: string;
  }): Promise<string[] | null> {
    const rows = await this.prisma.category.findMany({
      where: { status: CategoryStatus.ACTIVE },
      select: { id: true, slug: true, parentId: true },
    });

    const target = rows.find((r) =>
      filter.categoryId ? r.id === filter.categoryId : r.slug === filter.categorySlug,
    );
    if (!target) {
      return null;
    }

    const childrenByParent = new Map<string, string[]>();
    for (const row of rows) {
      if (row.parentId) {
        const list = childrenByParent.get(row.parentId) ?? [];
        list.push(row.id);
        childrenByParent.set(row.parentId, list);
      }
    }

    const result: string[] = [];
    const queue = [target.id];
    const visited = new Set<string>();
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (visited.has(current)) continue;
      visited.add(current);
      result.push(current);
      const children = childrenByParent.get(current);
      if (children) {
        for (const childId of children) {
          queue.push(childId);
        }
      }
    }

    return result;
  }

  async getCategoryAdmin(categoryId: string): Promise<CategoryDetail> {
    const category = await this.prisma.category.findUnique({
      where: { id: categoryId },
      select: {
        ...CATEGORY_SELECT,
        _count: { select: { children: true, products: true } },
        attributeDefinitions: {
          orderBy: [{ sortOrder: 'asc' }, { key: 'asc' }],
          select: ATTRIBUTE_DEF_SELECT,
        },
      },
    });

    if (!category) {
      throw new NotFoundException('Category not found');
    }

    return {
      ...this.toSummary(category),
      childrenCount: category._count.children,
      productsCount: category._count.products,
      attributeDefinitions: category.attributeDefinitions.map((d) =>
        this.toAttributeDefResponse(d),
      ),
    };
  }

  async updateCategory(
    actorId: string,
    categoryId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<CategorySummary> {
    const parsed = UpdateCategoryRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid category update payload',
      );
    }

    const data = parsed.data;

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.category.findUnique({
        where: { id: categoryId },
        select: CATEGORY_SELECT,
      });
      if (!existing) {
        throw new NotFoundException('Category not found');
      }
      if (existing.status === CategoryStatus.ARCHIVED) {
        throw new ConflictException('Archived categories cannot be edited; reactivate first');
      }

      const reparented =
        data.parentId !== undefined && data.parentId !== existing.parentId;

      if (reparented && data.parentId) {
        await this.assertValidParent(tx, categoryId, data.parentId, existing.status);
      }

      if (data.slug !== undefined && data.slug !== existing.slug) {
        const slugCollision = await tx.category.findUnique({
          where: { slug: data.slug },
          select: { id: true },
        });
        if (slugCollision) {
          throw new ConflictException('A category with this slug already exists');
        }
      }

      let updated: CategoryRecord;
      try {
        updated = await tx.category.update({
          where: { id: categoryId },
          data: {
            ...(data.name !== undefined ? { name: data.name } : {}),
            ...(data.slug !== undefined ? { slug: data.slug } : {}),
            ...(data.description !== undefined ? { description: data.description } : {}),
            ...(data.parentId !== undefined ? { parentId: data.parentId } : {}),
            ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
          },
          select: CATEGORY_SELECT,
        });
      } catch (error) {
        this.handleUniqueError(error);
      }

      if (reparented) {
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'CATEGORY_REPARENTED',
            entityType: 'Category',
            entityId: updated.id,
            before: { parentId: existing.parentId },
            after: { parentId: updated.parentId },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });
      }

      const nonParentChanged =
        data.name !== undefined ||
        data.slug !== undefined ||
        data.description !== undefined ||
        data.sortOrder !== undefined;

      if (nonParentChanged || !reparented) {
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'CATEGORY_UPDATED',
            entityType: 'Category',
            entityId: updated.id,
            before: {
              name: existing.name,
              slug: existing.slug,
              description: existing.description,
              sortOrder: existing.sortOrder,
            },
            after: {
              name: updated.name,
              slug: updated.slug,
              description: updated.description,
              sortOrder: updated.sortOrder,
            },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });
      }

      return this.toSummary(updated);
    });
  }

  async activateCategory(
    actorId: string,
    categoryId: string,
    meta: RequestMetadata = {},
  ): Promise<CategorySummary> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.category.findUnique({
        where: { id: categoryId },
        select: CATEGORY_SELECT,
      });
      if (!existing) {
        throw new NotFoundException('Category not found');
      }
      if (existing.status === CategoryStatus.ARCHIVED) {
        throw new ConflictException('Archived categories must be reactivated, not activated');
      }
      if (existing.status === CategoryStatus.ACTIVE) {
        return this.toSummary(existing);
      }

      if (existing.parentId) {
        const parent = await tx.category.findUnique({
          where: { id: existing.parentId },
          select: { status: true },
        });
        if (!parent || parent.status !== CategoryStatus.ACTIVE) {
          throw new ConflictException('Parent category must be ACTIVE before activating a child');
        }
      }

      const updated = await tx.category.update({
        where: { id: categoryId },
        data: { status: CategoryStatus.ACTIVE },
        select: CATEGORY_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'CATEGORY_UPDATED',
          entityType: 'Category',
          entityId: updated.id,
          before: { status: existing.status },
          after: { status: updated.status },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toSummary(updated);
    });
  }

  async archiveCategory(
    actorId: string,
    categoryId: string,
    meta: RequestMetadata = {},
  ): Promise<CategorySummary> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.category.findUnique({
        where: { id: categoryId },
        select: CATEGORY_SELECT,
      });
      if (!existing) {
        throw new NotFoundException('Category not found');
      }
      if (existing.status === CategoryStatus.ARCHIVED) {
        throw new ConflictException('Category is already archived');
      }

      const [activeChildrenCount, activeProductsCount] = await Promise.all([
        tx.category.count({
          where: {
            parentId: categoryId,
            status: { not: CategoryStatus.ARCHIVED },
          },
        }),
        tx.product.count({
          where: {
            categoryId,
            status: { not: 'ARCHIVED' },
          },
        }),
      ]);

      if (activeChildrenCount > 0) {
        throw new ConflictException(
          'Cannot archive a category that has non-archived child categories',
        );
      }
      if (activeProductsCount > 0) {
        throw new ConflictException(
          'Cannot archive a category that has non-archived products',
        );
      }

      const updated = await tx.category.update({
        where: { id: categoryId },
        data: {
          status: CategoryStatus.ARCHIVED,
          archivedAt: new Date(),
        },
        select: CATEGORY_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'CATEGORY_ARCHIVED',
          entityType: 'Category',
          entityId: updated.id,
          before: { status: existing.status },
          after: { status: updated.status, archivedAt: updated.archivedAt?.toISOString() ?? null },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toSummary(updated);
    });
  }

  async reactivateCategory(
    actorId: string,
    categoryId: string,
    meta: RequestMetadata = {},
  ): Promise<CategorySummary> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.category.findUnique({
        where: { id: categoryId },
        select: CATEGORY_SELECT,
      });
      if (!existing) {
        throw new NotFoundException('Category not found');
      }
      if (existing.status !== CategoryStatus.ARCHIVED) {
        throw new ConflictException('Only archived categories can be reactivated');
      }

      let targetStatus: CategoryStatus = CategoryStatus.ACTIVE;
      if (existing.parentId) {
        const parent = await tx.category.findUnique({
          where: { id: existing.parentId },
          select: { status: true },
        });
        if (!parent || parent.status === CategoryStatus.ARCHIVED) {
          throw new ConflictException(
            'Cannot reactivate a category while its parent category is archived',
          );
        }
        if (parent.status === CategoryStatus.DRAFT) {
          targetStatus = CategoryStatus.DRAFT;
        }
      }

      const updated = await tx.category.update({
        where: { id: categoryId },
        data: {
          status: targetStatus,
          archivedAt: null,
        },
        select: CATEGORY_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'CATEGORY_REACTIVATED',
          entityType: 'Category',
          entityId: updated.id,
          before: { status: existing.status },
          after: { status: updated.status },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toSummary(updated);
    });
  }

  async addAttributeDefinition(
    actorId: string,
    categoryId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<CategoryAttributeDefinitionResponse> {
    const parsed = CreateCategoryAttributeDefinitionRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid attribute definition payload',
      );
    }

    const data = parsed.data;

    return this.prisma.$transaction(async (tx) => {
      const category = await tx.category.findUnique({
        where: { id: categoryId },
        select: { id: true, status: true },
      });
      if (!category) {
        throw new NotFoundException('Category not found');
      }
      if (category.status === CategoryStatus.ARCHIVED) {
        throw new ConflictException('Cannot add attribute definitions to an archived category');
      }

      const existingKey = await tx.categoryAttributeDefinition.findUnique({
        where: { categoryId_key: { categoryId, key: data.key } },
        select: { id: true },
      });
      if (existingKey) {
        throw new ConflictException(
          `Attribute key "${data.key}" already exists on this category`,
        );
      }

      const created = await tx.categoryAttributeDefinition.create({
        data: {
          categoryId,
          key: data.key,
          label: data.label,
          dataType: data.dataType,
          unit: data.unit ?? null,
          isRequired: data.isRequired ?? false,
          allowedValues: data.allowedValues ?? Prisma.JsonNull,
          sortOrder: data.sortOrder ?? 0,
        },
        select: ATTRIBUTE_DEF_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'CATEGORY_UPDATED',
          entityType: 'Category',
          entityId: categoryId,
          before: Prisma.JsonNull,
          after: {
            addedAttributeKey: created.key,
            dataType: created.dataType,
            isRequired: created.isRequired,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toAttributeDefResponse(created);
    });
  }

  async listAttributeDefinitions(
    categoryId: string,
  ): Promise<CategoryAttributeDefinitionResponse[]> {
    const category = await this.prisma.category.findUnique({
      where: { id: categoryId },
      select: { id: true },
    });
    if (!category) {
      throw new NotFoundException('Category not found');
    }

    const rows = await this.prisma.categoryAttributeDefinition.findMany({
      where: { categoryId },
      orderBy: [{ sortOrder: 'asc' }, { key: 'asc' }],
      select: ATTRIBUTE_DEF_SELECT,
    });
    return rows.map((r) => this.toAttributeDefResponse(r));
  }

  private async assertValidParent(
    tx: Prisma.TransactionClient,
    categoryId: string | null,
    parentId: string,
    childStatus: CategoryStatus | 'DRAFT' | 'ACTIVE',
  ): Promise<void> {
    if (categoryId && parentId === categoryId) {
      throw new BadRequestException('A category cannot be its own parent');
    }

    const parent = await tx.category.findUnique({
      where: { id: parentId },
      select: {
        id: true,
        parentId: true,
        status: true,
        _count: { select: { products: true } },
      },
    });
    if (!parent) {
      throw new BadRequestException('Parent category does not exist');
    }
    if (parent.status === CategoryStatus.ARCHIVED) {
      throw new ConflictException('Cannot assign an archived category as parent');
    }
    if (childStatus === CategoryStatus.ACTIVE && parent.status !== CategoryStatus.ACTIVE) {
      throw new ConflictException('An ACTIVE category cannot have a non-ACTIVE parent');
    }
    if (parent._count.products > 0) {
      throw new ConflictException(
        'Cannot attach child categories to a category that already contains products',
      );
    }

    if (categoryId) {
      const visited = new Set<string>([categoryId]);
      let cursor: string | null = parent.parentId;
      while (cursor) {
        if (visited.has(cursor)) {
          throw new BadRequestException('Circular category hierarchy is not allowed');
        }
        visited.add(cursor);
        const ancestor = await tx.category.findUnique({
          where: { id: cursor },
          select: { parentId: true },
        });
        cursor = ancestor?.parentId ?? null;
      }
    }
  }

  private buildTree(
    rows: CategoryRecord[],
    directCounts?: Map<string, number>,
  ): CategoryTreeNode[] {
    const map = new Map<string, CategoryTreeNode>();
    const roots: CategoryTreeNode[] = [];

    for (const row of rows) {
      map.set(row.id, {
        id: row.id,
        name: row.name,
        slug: row.slug,
        description: row.description,
        parentId: row.parentId,
        status: row.status,
        sortOrder: row.sortOrder,
        ...(directCounts ? { productCount: directCounts.get(row.id) ?? 0 } : {}),
        children: [],
      });
    }

    for (const row of rows) {
      const node = map.get(row.id)!;
      if (row.parentId && map.has(row.parentId)) {
        map.get(row.parentId)!.children.push(node);
      } else {
        roots.push(node);
      }
    }

    if (directCounts) {
      const sumSubtree = (node: CategoryTreeNode): number => {
        let total = node.productCount ?? 0;
        for (const child of node.children) {
          total += sumSubtree(child);
        }
        node.productCount = total;
        return total;
      };
      for (const root of roots) {
        sumSubtree(root);
      }
    }

    return roots;
  }

  private toSummary(c: CategoryRecord): CategorySummary {
    return {
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description,
      parentId: c.parentId,
      status: c.status,
      sortOrder: c.sortOrder,
      archivedAt: c.archivedAt ? c.archivedAt.toISOString() : null,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    };
  }

  private toAttributeDefResponse(
    d: AttributeDefRecord,
  ): CategoryAttributeDefinitionResponse {
    return {
      id: d.id,
      categoryId: d.categoryId,
      key: d.key,
      label: d.label,
      dataType: d.dataType,
      unit: d.unit,
      isRequired: d.isRequired,
      allowedValues: Array.isArray(d.allowedValues)
        ? (d.allowedValues as string[])
        : null,
      sortOrder: d.sortOrder,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    };
  }

  private handleUniqueError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('A category with this slug already exists');
    }
    throw error;
  }
}
