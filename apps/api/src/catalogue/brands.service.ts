import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AdminBrandListResponse,
  AdminListBrandsQuerySchema,
  BrandResponse,
  CreateBrandRequestSchema,
  UpdateBrandRequestSchema,
  normalizeBrandName,
  normalizeCatalogueSlug,
} from '@revendo/contracts';
import type { RequestMetadata } from '../auth/auth.service';
import { PrismaService } from '../database/prisma.service';

const BRAND_SELECT = {
  id: true,
  name: true,
  slug: true,
  description: true,
  logoMediaId: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.BrandSelect;

type BrandRecord = Prisma.BrandGetPayload<{ select: typeof BRAND_SELECT }>;

@Injectable()
export class BrandsService {
  constructor(private readonly prisma: PrismaService) {}

  async createBrand(
    actorId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<BrandResponse> {
    const parsed = CreateBrandRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid brand payload',
      );
    }

    const data = parsed.data;
    const normalizedName = normalizeBrandName(data.name);
    const slug = data.slug ?? normalizeCatalogueSlug(data.name);
    if (slug.length < 2) {
      throw new BadRequestException('Brand slug must be at least 2 characters');
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.brand.findFirst({
        where: { OR: [{ normalizedName }, { slug }] },
        select: { id: true, normalizedName: true, slug: true },
      });
      if (existing) {
        if (existing.normalizedName === normalizedName) {
          throw new ConflictException('A brand with this name already exists');
        }
        throw new ConflictException('A brand with this slug already exists');
      }

      let created: BrandRecord;
      try {
        created = await tx.brand.create({
          data: {
            name: data.name,
            normalizedName,
            slug,
            description: data.description ?? null,
            logoMediaId: data.logoMediaId ?? null,
          },
          select: BRAND_SELECT,
        });
      } catch (error) {
        this.handleUniqueError(error);
      }

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'BRAND_CREATED',
          entityType: 'Brand',
          entityId: created.id,
          before: Prisma.JsonNull,
          after: {
            name: created.name,
            slug: created.slug,
            status: created.status,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toResponse(created);
    });
  }

  async listBrandsAdmin(queryInput: unknown): Promise<AdminBrandListResponse> {
    const parsed = AdminListBrandsQuerySchema.safeParse(queryInput);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid brand query parameters',
      );
    }

    const { page, pageSize, status, search } = parsed.data;
    const where: Prisma.BrandWhereInput = {};
    if (status !== undefined) {
      where.status = status;
    }
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { slug: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.brand.count({ where }),
      this.prisma.brand.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: BRAND_SELECT,
      }),
    ]);

    return {
      data: items.map((b) => this.toResponse(b)),
      page,
      pageSize,
      total,
    };
  }

  async getBrandAdmin(brandId: string): Promise<BrandResponse> {
    const brand = await this.prisma.brand.findUnique({
      where: { id: brandId },
      select: BRAND_SELECT,
    });
    if (!brand) {
      throw new NotFoundException('Brand not found');
    }
    return this.toResponse(brand);
  }

  async updateBrand(
    actorId: string,
    brandId: string,
    input: unknown,
    meta: RequestMetadata = {},
  ): Promise<BrandResponse> {
    const parsed = UpdateBrandRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid brand update payload',
      );
    }

    const data = parsed.data;

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.brand.findUnique({
        where: { id: brandId },
        select: { ...BRAND_SELECT, normalizedName: true },
      });
      if (!existing) {
        throw new NotFoundException('Brand not found');
      }

      const nextNormalizedName =
        data.name !== undefined ? normalizeBrandName(data.name) : undefined;

      if (nextNormalizedName !== undefined && nextNormalizedName !== existing.normalizedName) {
        const collision = await tx.brand.findUnique({
          where: { normalizedName: nextNormalizedName },
          select: { id: true },
        });
        if (collision) {
          throw new ConflictException('A brand with this name already exists');
        }
      }

      if (data.slug !== undefined && data.slug !== existing.slug) {
        const slugCollision = await tx.brand.findUnique({
          where: { slug: data.slug },
          select: { id: true },
        });
        if (slugCollision) {
          throw new ConflictException('A brand with this slug already exists');
        }
      }

      let updated: BrandRecord;
      try {
        updated = await tx.brand.update({
          where: { id: brandId },
          data: {
            ...(data.name !== undefined
              ? { name: data.name, normalizedName: nextNormalizedName }
              : {}),
            ...(data.slug !== undefined ? { slug: data.slug } : {}),
            ...(data.description !== undefined ? { description: data.description } : {}),
            ...(data.logoMediaId !== undefined ? { logoMediaId: data.logoMediaId } : {}),
            ...(data.status !== undefined ? { status: data.status } : {}),
          },
          select: BRAND_SELECT,
        });
      } catch (error) {
        this.handleUniqueError(error);
      }

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'BRAND_UPDATED',
          entityType: 'Brand',
          entityId: updated.id,
          before: {
            name: existing.name,
            slug: existing.slug,
            status: existing.status,
          },
          after: {
            name: updated.name,
            slug: updated.slug,
            status: updated.status,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toResponse(updated);
    });
  }

  private toResponse(b: BrandRecord): BrandResponse {
    return {
      id: b.id,
      name: b.name,
      slug: b.slug,
      description: b.description,
      logoMediaId: b.logoMediaId,
      status: b.status,
      createdAt: b.createdAt.toISOString(),
      updatedAt: b.updatedAt.toISOString(),
    };
  }

  private handleUniqueError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('A brand with this name or slug already exists');
    }
    throw error;
  }
}
