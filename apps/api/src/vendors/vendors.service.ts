import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  ProductOfferStatus,
  SellerStatus,
  ShopStatus,
  UserStatus,
  VendorApplicationStatus,
} from '@prisma/client';
import {
  AdminListVendorApplicationsQuerySchema,
  AdminListVendorsQuerySchema,
  AdminVendorApplicationListResponse,
  AdminVendorDetailResponse,
  AdminVendorListResponse,
  CreateVendorApplicationRequestSchema,
  ReinstateVendorRequestSchema,
  RejectVendorApplicationRequestSchema,
  SellerProfileSummary,
  SupportingDocument,
  SuspendVendorRequestSchema,
  UpdateVendorApplicationRequestSchema,
  VendorApplicationResponse,
  WithdrawVendorApplicationRequestSchema,
  normalizeKenyaPhone,
} from '@revendo/contracts';
import type { RequestMetadata } from '../auth/auth.service';
import { PrismaService } from '../database/prisma.service';
import {
  AdminListVendorApplicationsQueryDto,
  AdminListVendorsQueryDto,
  CreateVendorApplicationDto,
  ReinstateVendorDto,
  RejectVendorApplicationDto,
  SuspendVendorDto,
  UpdateVendorApplicationDto,
  WithdrawVendorApplicationDto,
} from './dto/vendors.dto';

const VENDOR_APPLICATION_SELECT = {
  id: true,
  userId: true,
  businessName: true,
  businessDescription: true,
  businessLocation: true,
  county: true,
  town: true,
  businessEmail: true,
  businessPhone: true,
  businessRegistrationNumber: true,
  supportingDocuments: true,
  status: true,
  submittedAt: true,
  reviewedAt: true,
  reviewedByUserId: true,
  rejectionReason: true,
  suspensionReason: true,
  withdrawalReason: true,
  withdrawnAt: true,
  createdAt: true,
  updatedAt: true,
  user: {
    select: {
      id: true,
      displayName: true,
      email: true,
      phone: true,
    },
  },
} satisfies Prisma.VendorApplicationSelect;

type VendorApplicationRecord = Prisma.VendorApplicationGetPayload<{
  select: typeof VENDOR_APPLICATION_SELECT;
}>;

const REAPPLICABLE_STATUSES = new Set<VendorApplicationStatus>([
  VendorApplicationStatus.REJECTED,
  VendorApplicationStatus.WITHDRAWN,
]);

const EDITABLE_STATUSES = new Set<VendorApplicationStatus>([
  VendorApplicationStatus.DRAFT,
  VendorApplicationStatus.REJECTED,
]);

const WITHDRAWABLE_STATUSES = new Set<VendorApplicationStatus>([
  VendorApplicationStatus.DRAFT,
  VendorApplicationStatus.PENDING_REVIEW,
  VendorApplicationStatus.APPROVED,
]);

@Injectable()
export class VendorsService {
  constructor(private readonly prisma: PrismaService) {}

  async createApplication(
    actorId: string,
    dto: CreateVendorApplicationDto,
    meta: RequestMetadata = {},
  ): Promise<VendorApplicationResponse> {
    const parsed = CreateVendorApplicationRequestSchema.safeParse({
      businessName: dto.businessName,
      businessDescription: dto.businessDescription,
      businessLocation: dto.businessLocation,
      county: dto.county,
      town: dto.town,
      businessEmail: dto.businessEmail ?? null,
      businessPhone: dto.businessPhone ?? null,
      businessRegistrationNumber: dto.businessRegistrationNumber ?? null,
      supportingDocuments: dto.supportingDocuments ?? null,
    });
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid vendor application payload',
      );
    }

    const normalizedPhone = this.normalizeOptionalPhone(parsed.data.businessPhone);
    const docsInput = this.serializeSupportingDocs(parsed.data.supportingDocuments);

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findFirst({
        where: { id: actorId, status: UserStatus.ACTIVE },
        select: {
          id: true,
          sellerProfile: { select: { id: true, status: true } },
          vendorApplication: { select: { id: true, status: true } },
        },
      });
      if (!user) {
        throw new NotFoundException('Account not found');
      }

      if (user.vendorApplication && !REAPPLICABLE_STATUSES.has(user.vendorApplication.status)) {
        throw new ConflictException('A vendor application already exists for this account');
      }

      if (
        !user.vendorApplication &&
        user.sellerProfile &&
        (user.sellerProfile.status === SellerStatus.APPROVED ||
          user.sellerProfile.status === SellerStatus.SUSPENDED)
      ) {
        throw new ConflictException('A vendor profile already exists for this account');
      }

      const data = {
        businessName: parsed.data.businessName,
        businessDescription: parsed.data.businessDescription,
        businessLocation: parsed.data.businessLocation,
        county: parsed.data.county,
        town: parsed.data.town,
        businessEmail: parsed.data.businessEmail ?? null,
        businessPhone: normalizedPhone,
        businessRegistrationNumber: parsed.data.businessRegistrationNumber ?? null,
        supportingDocuments: docsInput,
        status: VendorApplicationStatus.DRAFT,
        submittedAt: null,
        reviewedAt: null,
        reviewedByUserId: null,
        rejectionReason: null,
        suspensionReason: null,
        withdrawalReason: null,
        withdrawnAt: null,
      };

      const record = user.vendorApplication
        ? await tx.vendorApplication.update({
            where: { id: user.vendorApplication.id },
            data,
            select: VENDOR_APPLICATION_SELECT,
          })
        : await tx.vendorApplication.create({
            data: { userId: actorId, ...data },
            select: VENDOR_APPLICATION_SELECT,
          });

      await tx.auditLog.create({
        data: {
          actorId,
          action: user.vendorApplication
            ? 'VENDOR_APPLICATION_RECREATED'
            : 'VENDOR_APPLICATION_CREATED',
          entityType: 'VendorApplication',
          entityId: record.id,
          before: user.vendorApplication ? { status: user.vendorApplication.status } : Prisma.JsonNull,
          after: { status: record.status, businessName: record.businessName },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toResponse(record);
    });
  }

  async getOwnApplication(actorId: string): Promise<VendorApplicationResponse> {
    const application = await this.prisma.vendorApplication.findUnique({
      where: { userId: actorId },
      select: VENDOR_APPLICATION_SELECT,
    });
    if (!application) {
      throw new NotFoundException('Vendor application not found');
    }
    return this.toResponse(application);
  }

  async updateOwnApplication(
    actorId: string,
    dto: UpdateVendorApplicationDto,
    meta: RequestMetadata = {},
  ): Promise<VendorApplicationResponse> {
    const payload: Record<string, unknown> = {};
    if (dto.businessName !== undefined) payload.businessName = dto.businessName;
    if (dto.businessDescription !== undefined) payload.businessDescription = dto.businessDescription;
    if (dto.businessLocation !== undefined) payload.businessLocation = dto.businessLocation;
    if (dto.county !== undefined) payload.county = dto.county;
    if (dto.town !== undefined) payload.town = dto.town;
    if (dto.businessEmail !== undefined) payload.businessEmail = dto.businessEmail;
    if (dto.businessPhone !== undefined) payload.businessPhone = dto.businessPhone;
    if (dto.businessRegistrationNumber !== undefined) {
      payload.businessRegistrationNumber = dto.businessRegistrationNumber;
    }
    if (dto.supportingDocuments !== undefined) {
      payload.supportingDocuments = dto.supportingDocuments;
    }

    const parsed = UpdateVendorApplicationRequestSchema.safeParse(payload);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid vendor application update',
      );
    }

    const normalizedPhone =
      parsed.data.businessPhone !== undefined
        ? this.normalizeOptionalPhone(parsed.data.businessPhone)
        : undefined;

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.vendorApplication.findUnique({
        where: { userId: actorId },
        select: { id: true, status: true, businessName: true },
      });
      if (!existing) {
        throw new NotFoundException('Vendor application not found');
      }
      if (!EDITABLE_STATUSES.has(existing.status)) {
        throw new ConflictException(
          `Vendor application cannot be edited while in ${existing.status} state`,
        );
      }

      const updateData: Prisma.VendorApplicationUpdateInput = {};
      if (parsed.data.businessName !== undefined) updateData.businessName = parsed.data.businessName;
      if (parsed.data.businessDescription !== undefined) {
        updateData.businessDescription = parsed.data.businessDescription;
      }
      if (parsed.data.businessLocation !== undefined) {
        updateData.businessLocation = parsed.data.businessLocation;
      }
      if (parsed.data.county !== undefined) updateData.county = parsed.data.county;
      if (parsed.data.town !== undefined) updateData.town = parsed.data.town;
      if (parsed.data.businessEmail !== undefined) {
        updateData.businessEmail = parsed.data.businessEmail;
      }
      if (normalizedPhone !== undefined) updateData.businessPhone = normalizedPhone;
      if (parsed.data.businessRegistrationNumber !== undefined) {
        updateData.businessRegistrationNumber = parsed.data.businessRegistrationNumber;
      }
      if (parsed.data.supportingDocuments !== undefined) {
        updateData.supportingDocuments = this.serializeSupportingDocs(
          parsed.data.supportingDocuments,
        );
      }

      const updated = await tx.vendorApplication.update({
        where: { id: existing.id },
        data: updateData,
        select: VENDOR_APPLICATION_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'VENDOR_APPLICATION_UPDATED',
          entityType: 'VendorApplication',
          entityId: existing.id,
          before: { status: existing.status, businessName: existing.businessName },
          after: { status: updated.status, businessName: updated.businessName },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toResponse(updated);
    });
  }

  async submitOwnApplication(
    actorId: string,
    meta: RequestMetadata = {},
  ): Promise<VendorApplicationResponse> {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.vendorApplication.findUnique({
        where: { userId: actorId },
        select: { id: true, status: true },
      });
      if (!existing) {
        throw new NotFoundException('Vendor application not found');
      }

      const transitioned = await tx.vendorApplication.updateMany({
        where: {
          id: existing.id,
          userId: actorId,
          status: {
            in: [VendorApplicationStatus.DRAFT, VendorApplicationStatus.REJECTED],
          },
        },
        data: {
          status: VendorApplicationStatus.PENDING_REVIEW,
          submittedAt: now,
          rejectionReason: null,
          reviewedAt: null,
          reviewedByUserId: null,
        },
      });

      if (transitioned.count < 1) {
        throw new ConflictException(
          `Vendor application cannot be submitted from ${existing.status} state`,
        );
      }

      const updated = await tx.vendorApplication.findUniqueOrThrow({
        where: { id: existing.id },
        select: VENDOR_APPLICATION_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action:
            existing.status === VendorApplicationStatus.REJECTED
              ? 'VENDOR_APPLICATION_REAPPLIED'
              : 'VENDOR_APPLICATION_SUBMITTED',
          entityType: 'VendorApplication',
          entityId: existing.id,
          before: { status: existing.status },
          after: { status: VendorApplicationStatus.PENDING_REVIEW },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toResponse(updated);
    });
  }

  async withdrawOwnApplication(
    actorId: string,
    dto: WithdrawVendorApplicationDto,
    meta: RequestMetadata = {},
  ): Promise<VendorApplicationResponse> {
    const parsed = WithdrawVendorApplicationRequestSchema.safeParse({
      reason: dto.reason,
    });
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid withdrawal request',
      );
    }

    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.vendorApplication.findUnique({
        where: { userId: actorId },
        select: { id: true, status: true },
      });
      if (!existing) {
        throw new NotFoundException('Vendor application not found');
      }
      if (!WITHDRAWABLE_STATUSES.has(existing.status)) {
        throw new ConflictException(
          `Vendor application cannot be withdrawn from ${existing.status} state`,
        );
      }

      const transitioned = await tx.vendorApplication.updateMany({
        where: {
          id: existing.id,
          userId: actorId,
          status: { in: Array.from(WITHDRAWABLE_STATUSES) },
        },
        data: {
          status: VendorApplicationStatus.WITHDRAWN,
          withdrawalReason: parsed.data.reason ?? null,
          withdrawnAt: now,
        },
      });

      if (transitioned.count < 1) {
        throw new ConflictException('Vendor application could not be withdrawn');
      }

      // If the vendor was already approved, revoke VENDOR capability immediately
      // and suspend any active/draft shop so it is no longer publicly visible.
      const suspendedSeller = await tx.sellerProfile.findUnique({
        where: { userId: actorId },
        select: { id: true, status: true },
      });
      if (suspendedSeller && suspendedSeller.status === SellerStatus.APPROVED) {
        await tx.sellerProfile.updateMany({
          where: { id: suspendedSeller.id, status: SellerStatus.APPROVED },
          data: { status: SellerStatus.SUSPENDED },
        });
        await tx.shop.updateMany({
          where: {
            sellerProfileId: suspendedSeller.id,
            status: { in: [ShopStatus.DRAFT, ShopStatus.ACTIVE] },
          },
          data: {
            status: ShopStatus.SUSPENDED,
            suspendedAt: now,
            suspensionReason: 'Vendor withdrew application',
          },
        });
        const affectedOffers = await tx.productOffer.findMany({
          where: {
            sellerProfileId: suspendedSeller.id,
            status: { in: [ProductOfferStatus.ACTIVE, ProductOfferStatus.PENDING_REVIEW] },
          },
          select: { id: true, status: true },
        });
        if (affectedOffers.length > 0) {
          await tx.productOffer.updateMany({
            where: {
              id: { in: affectedOffers.map((o) => o.id) },
              status: { in: [ProductOfferStatus.ACTIVE, ProductOfferStatus.PENDING_REVIEW] },
            },
            data: {
              status: ProductOfferStatus.SUSPENDED,
              suspendedAt: now,
              suspensionReason: 'Vendor withdrew application',
            },
          });
          await tx.auditLog.createMany({
            data: affectedOffers.map((offer) => ({
              actorId,
              action: 'OFFER_SUSPENDED',
              entityType: 'ProductOffer',
              entityId: offer.id,
              before: { status: offer.status },
              after: {
                status: ProductOfferStatus.SUSPENDED,
                reason: 'Vendor withdrew application',
                trigger: 'VENDOR_APPLICATION_WITHDRAWN',
              },
              ip: meta.ip ?? null,
              userAgent: meta.userAgent ?? null,
            })),
          });
        }
      }

      const updated = await tx.vendorApplication.findUniqueOrThrow({
        where: { id: existing.id },
        select: VENDOR_APPLICATION_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'VENDOR_APPLICATION_WITHDRAWN',
          entityType: 'VendorApplication',
          entityId: existing.id,
          before: { status: existing.status },
          after: {
            status: VendorApplicationStatus.WITHDRAWN,
            reason: parsed.data.reason ?? null,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toResponse(updated);
    });
  }

  async listApplicationsAdmin(
    query: AdminListVendorApplicationsQueryDto,
  ): Promise<AdminVendorApplicationListResponse> {
    const parsed = AdminListVendorApplicationsQuerySchema.safeParse({
      page: query.page,
      pageSize: query.pageSize,
      status: query.status,
    });
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid query parameters');
    }

    const { page, pageSize, status } = parsed.data;
    const where: Prisma.VendorApplicationWhereInput = status ? { status } : {};

    const [total, records] = await this.prisma.$transaction([
      this.prisma.vendorApplication.count({ where }),
      this.prisma.vendorApplication.findMany({
        where,
        orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: VENDOR_APPLICATION_SELECT,
      }),
    ]);

    return {
      data: records.map((r) => this.toResponse(r)),
      page,
      pageSize,
      total,
    };
  }

  async getApplicationAdmin(applicationId: string): Promise<VendorApplicationResponse> {
    const id = this.validateId(applicationId, 'Vendor application');
    const application = await this.prisma.vendorApplication.findUnique({
      where: { id },
      select: VENDOR_APPLICATION_SELECT,
    });
    if (!application) {
      throw new NotFoundException('Vendor application not found');
    }
    return this.toResponse(application);
  }

  async listVendorsAdmin(query: AdminListVendorsQueryDto): Promise<AdminVendorListResponse> {
    const parsed = AdminListVendorsQuerySchema.safeParse({
      page: query.page,
      pageSize: query.pageSize,
      status: query.status,
      search: query.search,
    });
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid query parameters');
    }

    const { page, pageSize, status, search } = parsed.data;
    const where: Prisma.SellerProfileWhereInput = {
      ...(status ? { status } : {}),
      ...(search
        ? {
            OR: [
              { shopName: { contains: search, mode: 'insensitive' } },
              { user: { email: { contains: search, mode: 'insensitive' } } },
              { user: { displayName: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, records] = await this.prisma.$transaction([
      this.prisma.sellerProfile.count({ where }),
      this.prisma.sellerProfile.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          userId: true,
          shopName: true,
          bio: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          user: { select: { id: true, email: true, displayName: true } },
          shop: { select: { id: true, name: true, slug: true, status: true } },
          _count: { select: { offers: true } },
        },
      }),
    ]);

    return {
      data: records.map((r) => ({
        id: r.id,
        userId: r.userId,
        shopName: r.shopName,
        bio: r.bio,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        user: r.user,
        shop: r.shop,
        offerCount: r._count.offers,
      })),
      page,
      pageSize,
      total,
    };
  }

  async getVendorAdmin(vendorId: string): Promise<AdminVendorDetailResponse> {
    const id = this.validateId(vendorId, 'Vendor');
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        shopName: true,
        bio: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        user: { select: { id: true, email: true, displayName: true } },
        shop: { select: { id: true, name: true, slug: true, status: true } },
        _count: { select: { offers: true } },
      },
    });
    if (!seller) {
      throw new NotFoundException('Vendor not found');
    }

    const application = await this.prisma.vendorApplication.findUnique({
      where: { userId: seller.userId },
      select: VENDOR_APPLICATION_SELECT,
    });

    return {
      id: seller.id,
      userId: seller.userId,
      shopName: seller.shopName,
      bio: seller.bio,
      status: seller.status,
      createdAt: seller.createdAt.toISOString(),
      updatedAt: seller.updatedAt.toISOString(),
      user: seller.user,
      shop: seller.shop,
      offerCount: seller._count.offers,
      application: application ? this.toResponse(application) : null,
    };
  }

  async approveApplicationAdmin(
    actorId: string,
    applicationId: string,
    meta: RequestMetadata = {},
  ): Promise<VendorApplicationResponse> {
    const id = this.validateId(applicationId, 'Vendor application');
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.vendorApplication.findUnique({
        where: { id },
        select: {
          id: true,
          userId: true,
          status: true,
          businessName: true,
          businessDescription: true,
        },
      });
      if (!existing) {
        throw new NotFoundException('Vendor application not found');
      }
      if (existing.userId === actorId) {
        throw new ForbiddenException('Administrators cannot approve their own vendor application');
      }

      const transitioned = await tx.vendorApplication.updateMany({
        where: { id, status: VendorApplicationStatus.PENDING_REVIEW },
        data: {
          status: VendorApplicationStatus.APPROVED,
          reviewedAt: now,
          reviewedByUserId: actorId,
          rejectionReason: null,
          suspensionReason: null,
        },
      });

      if (transitioned.count < 1) {
        throw new ConflictException(
          `Vendor application cannot be approved from ${existing.status} state`,
        );
      }

      const sellerProfile = await tx.sellerProfile.upsert({
        where: { userId: existing.userId },
        create: {
          userId: existing.userId,
          shopName: existing.businessName,
          bio: existing.businessDescription,
          status: SellerStatus.APPROVED,
        },
        update: {
          shopName: existing.businessName,
          bio: existing.businessDescription,
          status: SellerStatus.APPROVED,
        },
        select: { id: true, status: true },
      });

      const updated = await tx.vendorApplication.findUniqueOrThrow({
        where: { id },
        select: VENDOR_APPLICATION_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'VENDOR_APPLICATION_APPROVED',
          entityType: 'VendorApplication',
          entityId: id,
          before: { status: existing.status },
          after: {
            status: VendorApplicationStatus.APPROVED,
            sellerProfileId: sellerProfile.id,
            sellerStatus: sellerProfile.status,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toResponse(updated);
    });
  }

  async rejectApplicationAdmin(
    actorId: string,
    applicationId: string,
    dto: RejectVendorApplicationDto,
    meta: RequestMetadata = {},
  ): Promise<VendorApplicationResponse> {
    const id = this.validateId(applicationId, 'Vendor application');
    const parsed = RejectVendorApplicationRequestSchema.safeParse({ reason: dto.reason });
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid rejection reason');
    }

    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.vendorApplication.findUnique({
        where: { id },
        select: { id: true, userId: true, status: true },
      });
      if (!existing) {
        throw new NotFoundException('Vendor application not found');
      }
      if (existing.userId === actorId) {
        throw new ForbiddenException('Administrators cannot reject their own vendor application');
      }

      const transitioned = await tx.vendorApplication.updateMany({
        where: { id, status: VendorApplicationStatus.PENDING_REVIEW },
        data: {
          status: VendorApplicationStatus.REJECTED,
          reviewedAt: now,
          reviewedByUserId: actorId,
          rejectionReason: parsed.data.reason,
        },
      });

      if (transitioned.count < 1) {
        throw new ConflictException(
          `Vendor application cannot be rejected from ${existing.status} state`,
        );
      }

      const updated = await tx.vendorApplication.findUniqueOrThrow({
        where: { id },
        select: VENDOR_APPLICATION_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'VENDOR_APPLICATION_REJECTED',
          entityType: 'VendorApplication',
          entityId: id,
          before: { status: existing.status },
          after: {
            status: VendorApplicationStatus.REJECTED,
            reason: parsed.data.reason,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return this.toResponse(updated);
    });
  }

  async suspendVendorAdmin(
    actorId: string,
    vendorId: string,
    dto: SuspendVendorDto,
    meta: RequestMetadata = {},
  ): Promise<SellerProfileSummary> {
    const id = this.validateId(vendorId, 'Vendor');
    const parsed = SuspendVendorRequestSchema.safeParse({ reason: dto.reason });
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid suspension reason',
      );
    }

    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const seller = await tx.sellerProfile.findUnique({
        where: { id },
        select: { id: true, userId: true, status: true },
      });
      if (!seller) {
        throw new NotFoundException('Vendor not found');
      }
      if (seller.userId === actorId) {
        throw new ForbiddenException('Administrators cannot suspend their own vendor account');
      }

      const transitioned = await tx.sellerProfile.updateMany({
        where: { id, status: SellerStatus.APPROVED },
        data: { status: SellerStatus.SUSPENDED },
      });
      if (transitioned.count < 1) {
        throw new ConflictException(
          `Vendor cannot be suspended from ${seller.status} state`,
        );
      }

      await tx.vendorApplication.updateMany({
        where: {
          userId: seller.userId,
          status: VendorApplicationStatus.APPROVED,
        },
        data: {
          status: VendorApplicationStatus.SUSPENDED,
          suspensionReason: parsed.data.reason,
          reviewedAt: now,
          reviewedByUserId: actorId,
        },
      });

      const affectedShop = await tx.shop.findUnique({
        where: { sellerProfileId: id },
        select: { id: true, status: true },
      });
      if (
        affectedShop &&
        (affectedShop.status === ShopStatus.DRAFT || affectedShop.status === ShopStatus.ACTIVE)
      ) {
        await tx.shop.updateMany({
          where: {
            id: affectedShop.id,
            status: { in: [ShopStatus.DRAFT, ShopStatus.ACTIVE] },
          },
          data: {
            status: ShopStatus.SUSPENDED,
            suspendedAt: now,
            suspendedByUserId: actorId,
            suspensionReason: parsed.data.reason,
          },
        });
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'SHOP_SUSPENDED',
            entityType: 'Shop',
            entityId: affectedShop.id,
            before: { status: affectedShop.status },
            after: { status: ShopStatus.SUSPENDED, reason: parsed.data.reason },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });
      }

      const affectedOffers = await tx.productOffer.findMany({
        where: {
          sellerProfileId: id,
          status: { in: [ProductOfferStatus.ACTIVE, ProductOfferStatus.PENDING_REVIEW] },
        },
        select: { id: true, status: true },
      });
      if (affectedOffers.length > 0) {
        await tx.productOffer.updateMany({
          where: {
            id: { in: affectedOffers.map((o) => o.id) },
            status: { in: [ProductOfferStatus.ACTIVE, ProductOfferStatus.PENDING_REVIEW] },
          },
          data: {
            status: ProductOfferStatus.SUSPENDED,
            suspendedAt: now,
            suspendedByUserId: actorId,
            suspensionReason: parsed.data.reason,
          },
        });
        await tx.auditLog.createMany({
          data: affectedOffers.map((offer) => ({
            actorId,
            action: 'OFFER_SUSPENDED',
            entityType: 'ProductOffer',
            entityId: offer.id,
            before: { status: offer.status },
            after: {
              status: ProductOfferStatus.SUSPENDED,
              reason: parsed.data.reason,
              trigger: 'VENDOR_SUSPENDED',
            },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          })),
        });
      }

      const updatedSeller = await tx.sellerProfile.findUniqueOrThrow({
        where: { id },
        select: {
          id: true,
          userId: true,
          shopName: true,
          bio: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'VENDOR_SUSPENDED',
          entityType: 'SellerProfile',
          entityId: id,
          before: { status: seller.status },
          after: { status: SellerStatus.SUSPENDED, reason: parsed.data.reason },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return {
        id: updatedSeller.id,
        userId: updatedSeller.userId,
        shopName: updatedSeller.shopName,
        bio: updatedSeller.bio,
        status: updatedSeller.status,
        createdAt: updatedSeller.createdAt.toISOString(),
        updatedAt: updatedSeller.updatedAt.toISOString(),
      };
    });
  }

  async reinstateVendorAdmin(
    actorId: string,
    vendorId: string,
    dto: ReinstateVendorDto,
    meta: RequestMetadata = {},
  ): Promise<SellerProfileSummary> {
    const id = this.validateId(vendorId, 'Vendor');
    const parsed = ReinstateVendorRequestSchema.safeParse({ reason: dto.reason });
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid reinstatement reason',
      );
    }

    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const seller = await tx.sellerProfile.findUnique({
        where: { id },
        select: {
          id: true,
          userId: true,
          status: true,
          user: { select: { status: true } },
        },
      });
      if (!seller) {
        throw new NotFoundException('Vendor not found');
      }
      if (seller.userId === actorId) {
        throw new ForbiddenException('Administrators cannot reinstate their own vendor account');
      }
      if (seller.user.status !== UserStatus.ACTIVE) {
        throw new ConflictException(
          'Cannot reinstate vendor while user account is not active',
        );
      }

      const transitioned = await tx.sellerProfile.updateMany({
        where: { id, status: SellerStatus.SUSPENDED },
        data: { status: SellerStatus.APPROVED },
      });
      if (transitioned.count < 1) {
        throw new ConflictException(
          `Vendor cannot be reinstated from ${seller.status} state`,
        );
      }

      await tx.vendorApplication.updateMany({
        where: {
          userId: seller.userId,
          status: VendorApplicationStatus.SUSPENDED,
        },
        data: {
          status: VendorApplicationStatus.APPROVED,
          suspensionReason: null,
          reviewedAt: now,
          reviewedByUserId: actorId,
        },
      });

      const updatedSeller = await tx.sellerProfile.findUniqueOrThrow({
        where: { id },
        select: {
          id: true,
          userId: true,
          shopName: true,
          bio: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'VENDOR_REINSTATED',
          entityType: 'SellerProfile',
          entityId: id,
          before: { status: seller.status },
          after: { status: SellerStatus.APPROVED, reason: parsed.data.reason },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return {
        id: updatedSeller.id,
        userId: updatedSeller.userId,
        shopName: updatedSeller.shopName,
        bio: updatedSeller.bio,
        status: updatedSeller.status,
        createdAt: updatedSeller.createdAt.toISOString(),
        updatedAt: updatedSeller.updatedAt.toISOString(),
      };
    });
  }

  private normalizeOptionalPhone(phone: string | null | undefined): string | null {
    if (!phone) {
      return null;
    }
    const normalized = normalizeKenyaPhone(phone);
    if (!normalized) {
      throw new BadRequestException('Use a Kenyan number in +254 format');
    }
    return normalized;
  }

  private serializeSupportingDocs(
    docs: SupportingDocument[] | null | undefined,
  ): Prisma.InputJsonValue | typeof Prisma.JsonNull {
    if (!docs || docs.length === 0) {
      return Prisma.JsonNull;
    }
    return docs.map((doc) => ({ label: doc.label, reference: doc.reference }));
  }

  private validateId(id: string, resourceName: string): string {
    const trimmed = id.trim();
    if (!trimmed || trimmed.length > 30) {
      throw new NotFoundException(`${resourceName} not found`);
    }
    return trimmed;
  }

  private toResponse(record: VendorApplicationRecord): VendorApplicationResponse {
    const docs = Array.isArray(record.supportingDocuments)
      ? (record.supportingDocuments as SupportingDocument[])
      : null;

    return {
      id: record.id,
      userId: record.userId,
      applicant: {
        id: record.user.id,
        displayName: record.user.displayName,
        email: record.user.email,
        phone: record.user.phone,
      },
      businessName: record.businessName,
      businessDescription: record.businessDescription,
      businessLocation: record.businessLocation,
      county: record.county,
      town: record.town,
      businessEmail: record.businessEmail,
      businessPhone: record.businessPhone,
      businessRegistrationNumber: record.businessRegistrationNumber,
      supportingDocuments: docs,
      status: record.status,
      submittedAt: record.submittedAt ? record.submittedAt.toISOString() : null,
      reviewedAt: record.reviewedAt ? record.reviewedAt.toISOString() : null,
      reviewedByUserId: record.reviewedByUserId,
      rejectionReason: record.rejectionReason,
      suspensionReason: record.suspensionReason,
      withdrawalReason: record.withdrawalReason,
      withdrawnAt: record.withdrawnAt ? record.withdrawnAt.toISOString() : null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }
}
