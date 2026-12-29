import { z } from 'zod';
import { PublicMediaItemSchema } from './media';

/**
 * Shared ReVendo contracts (Phase 1).
 *
 * Single source of truth for cross-boundary validation:
 * - Next.js validates input / renders errors with these schemas.
 * - NestJS mirrors them in DTOs (class-validator) and re-validates server-side.
 *
 * Money convention (normative):
 * - All financial values are integer minor units (KES cents).
 *   KSh 1,250.00 === 125000 minor units.
 * - Never use floating-point arithmetic for commission, earnings, refunds or payouts.
 * - JSON boundary: serialize 64-bit integers as decimal strings (MinorUnitsSchema).
 * - PostgreSQL: persist as BIGINT / Prisma BigInt. Rounding policy is defined
 *   before commission math lands (Phase 5); until then only representation is fixed.
 */

// ---------------------------------------------------------------- currency
export const CurrencySchema = z.literal('KES');
export type Currency = z.infer<typeof CurrencySchema>;
export const DEFAULT_CURRENCY: Currency = 'KES';

// ---------------------------------------------------------------- money
const MAX_MINOR_UNITS = 9_000_000_000_000_000n; // 9e15 — well within BIGINT + safe-string range

/** Decimal-string encoding of a non-negative integer in minor units. */
export const MinorUnitsSchema = z
  .string()
  .regex(/^(0|[1-9]\d*)$/, 'Expected a non-negative integer in minor units')
  .refine((v) => {
    try {
      return BigInt(v) <= MAX_MINOR_UNITS;
    } catch {
      return false;
    }
  }, 'Amount exceeds maximum supported value');
export type MinorUnits = z.infer<typeof MinorUnitsSchema>;

/** Positive (strictly > 0) minor-unit amount, for prices / charges. */
export const PositiveMinorUnitsSchema = MinorUnitsSchema.refine((v) => {
  try {
    return BigInt(v) > 0n;
  } catch {
    return false;
  }
}, {
  message: 'Amount must be greater than zero',
});
export type PositiveMinorUnits = z.infer<typeof PositiveMinorUnitsSchema>;

export function minorUnitsToBigInt(v: MinorUnits): bigint {
  return BigInt(v);
}

export function bigIntToMinorUnits(v: bigint): MinorUnits {
  if (v < 0n || v > MAX_MINOR_UNITS) throw new RangeError('Minor-unit value out of range');
  return v.toString() as MinorUnits;
}

/** Format minor units for display only (never for computation). */
export function formatKes(minor: string | bigint): string {
  const cents = typeof minor === 'bigint' ? minor : BigInt(minor);
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const shillings = abs / 100n;
  const remainder = (abs % 100n).toString().padStart(2, '0');
  const grouped = shillings.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}KSh ${grouped}.${remainder}`;
}

// ---------------------------------------------------------------- phones (Kenya, E.164)
const KENYA_E164 = /^\+254[1-9]\d{8}$/;

export const KenyaPhoneSchema = z.string().regex(KENYA_E164, 'Use a Kenyan number in +254 format');
export type KenyaPhone = z.infer<typeof KenyaPhoneSchema>;

/**
 * Normalize Kenyan phone input to E.164 (+254...).
 * Accepts: +2547XXXXXXXX, 07XXXXXXXX, 7XXXXXXXX, 2547XXXXXXXX (with spaces/dashes).
 * Returns null when the input cannot be normalized to a valid Kenyan mobile number.
 */
export function normalizeKenyaPhone(input: string): KenyaPhone | null {
  const digits = input.replace(/[^\d+]/g, '');
  let normalized: string | null = null;
  if (KENYA_E164.test(digits)) {
    normalized = digits;
  } else if (/^0[17]\d{8}$/.test(digits)) {
    normalized = `+254${digits.slice(1)}`;
  } else if (/^[17]\d{8}$/.test(digits)) {
    normalized = `+254${digits}`;
  } else if (/^254[17]\d{8}$/.test(digits)) {
    normalized = `+${digits}`;
  }
  if (normalized && KENYA_E164.test(normalized)) return normalized as KenyaPhone;
  return null;
}

// ---------------------------------------------------------------- pagination
export const PaginationInputSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationInput = z.infer<typeof PaginationInputSchema>;

export function paginatedResponse<T extends z.ZodTypeAny>(item: T) {
  return z.object({
    data: z.array(item),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    total: z.number().int().min(0),
  });
}

// ---------------------------------------------------------------- api envelope
export const ApiErrorSchema = z.object({
  statusCode: z.number().int(),
  message: z.union([z.string(), z.array(z.string())]),
  error: z.string().optional(),
  correlationId: z.string().optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.literal('revendo-api'),
  version: z.string().min(1),
  timestamp: z.string().datetime({ offset: true }),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ReadinessCheckStatusSchema = z.enum(['ok', 'error']);
export type ReadinessCheckStatus = z.infer<typeof ReadinessCheckStatusSchema>;

export const ReadinessResponseSchema = z.object({
  status: ReadinessCheckStatusSchema,
  service: z.literal('revendo-api'),
  version: z.string().min(1),
  timestamp: z.string().datetime({ offset: true }),
  checks: z.object({
    application: z.literal('ok'),
    database: ReadinessCheckStatusSchema,
  }),
});
export type ReadinessResponse = z.infer<typeof ReadinessResponseSchema>;

// ---------------------------------------------------------------- identity (Phase 2.1)
export const UserRoleSchema = z.enum(['USER', 'SUPPORT', 'ADMIN']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const UserStatusSchema = z.enum([
  'PENDING_VERIFICATION',
  'ACTIVE',
  'SUSPENDED',
  'DEACTIVATED',
]);
export type UserStatus = z.infer<typeof UserStatusSchema>;

export const SellerStatusSchema = z.enum(['PENDING', 'APPROVED', 'SUSPENDED']);
export type SellerStatus = z.infer<typeof SellerStatusSchema>;

export const AccountCapabilitySchema = z.enum(['BUYER', 'VENDOR', 'SUPPORT', 'ADMIN']);
export type AccountCapability = z.infer<typeof AccountCapabilitySchema>;

export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Enter a valid email address')
  .max(255, 'Email must be at most 255 characters');
export type EmailAddress = z.infer<typeof EmailSchema>;

/** Normalize an email address for canonical storage and lookup. */
export function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

export const DisplayNameSchema = z
  .string()
  .trim()
  .min(2, 'Display name must be at least 2 characters')
  .max(100, 'Display name must be at most 100 characters');
export type DisplayName = z.infer<typeof DisplayNameSchema>;

/**
 * Password policy for future registration and password reset (Phase 2.2+).
 * Bounded at 128 chars to prevent hashing DoS; min 10 chars per NIST SP 800-63B.
 */
export const PasswordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be at most 128 characters');

/**
 * Public/safe user representation.
 * Explicitly excludes passwordHash and internal security/token fields.
 */
export const PublicUserSchema = z.object({
  id: z.string().min(1),
  email: EmailSchema,
  phone: KenyaPhoneSchema.nullable(),
  displayName: DisplayNameSchema,
  role: UserRoleSchema,
  status: UserStatusSchema,
  capabilities: z.array(AccountCapabilitySchema),
  emailVerifiedAt: z.string().datetime({ offset: true }).nullable(),
  phoneVerifiedAt: z.string().datetime({ offset: true }).nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type PublicUser = z.infer<typeof PublicUserSchema>;

// ---------------------------------------------------------------- auth (Phase 2.2)
export const RegisterRequestSchema = z
  .object({
    email: EmailSchema,
    password: PasswordSchema,
    displayName: DisplayNameSchema,
    phone: z.string().trim().min(1).max(30).optional(),
  })
  .strict();
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const VerifyEmailRequestSchema = z
  .object({
    token: z.string().trim().min(16, 'Verification token is required').max(256),
  })
  .strict();
export type VerifyEmailRequest = z.infer<typeof VerifyEmailRequestSchema>;

export const LoginRequestSchema = z
  .object({
    email: EmailSchema,
    password: z.string().min(1, 'Password is required').max(128),
  })
  .strict();
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthMessageResponseSchema = z.object({
  message: z.string().min(1),
});
export type AuthMessageResponse = z.infer<typeof AuthMessageResponseSchema>;

export const CsrfTokenResponseSchema = z.object({
  csrfToken: z.string().min(1),
});
export type CsrfTokenResponse = z.infer<typeof CsrfTokenResponseSchema>;

// ---------------------------------------------------------------- account recovery (Phase 2.4)
export const PasswordResetRequestSchema = z
  .object({
    email: EmailSchema,
  })
  .strict();
export type PasswordResetRequest = z.infer<typeof PasswordResetRequestSchema>;

export const PasswordResetCompleteRequestSchema = z
  .object({
    token: z.string().trim().min(16, 'Reset token is required').max(256),
    password: PasswordSchema,
  })
  .strict();
export type PasswordResetCompleteRequest = z.infer<typeof PasswordResetCompleteRequestSchema>;

export const VerificationEmailResendRequestSchema = z
  .object({
    email: EmailSchema,
  })
  .strict();
export type VerificationEmailResendRequest = z.infer<typeof VerificationEmailResendRequestSchema>;

export const RecoveryMessageResponseSchema = AuthMessageResponseSchema;
export type RecoveryMessageResponse = AuthMessageResponse;

// ---------------------------------------------------------------- account (Phase 2.3)
export const UpdateAccountProfileRequestSchema = z
  .object({
    displayName: DisplayNameSchema,
  })
  .strict();
export type UpdateAccountProfileRequest = z.infer<typeof UpdateAccountProfileRequestSchema>;

export const AccountSessionSummarySchema = z.object({
  id: z.string().min(1),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  expiresAt: z.string().datetime({ offset: true }),
  lastUsedAt: z.string().datetime({ offset: true }).nullable(),
  createdAt: z.string().datetime({ offset: true }),
  isCurrent: z.boolean(),
});
export type AccountSessionSummary = z.infer<typeof AccountSessionSummarySchema>;

export const AccountSessionsResponseSchema = z.object({
  sessions: z.array(AccountSessionSummarySchema),
});
export type AccountSessionsResponse = z.infer<typeof AccountSessionsResponseSchema>;

// ---------------------------------------------------------------- vendor onboarding (Phase 3.1)
export const VendorApplicationStatusSchema = z.enum([
  'DRAFT',
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
  'WITHDRAWN',
]);
export type VendorApplicationStatus = z.infer<typeof VendorApplicationStatusSchema>;

export const SupportingDocumentSchema = z
  .object({
    label: z
      .string()
      .trim()
      .min(1, 'Document label is required')
      .max(100, 'Document label must be at most 100 characters'),
    reference: z
      .string()
      .trim()
      .min(1, 'Document reference is required')
      .max(500, 'Document reference must be at most 500 characters'),
  })
  .strict();
export type SupportingDocument = z.infer<typeof SupportingDocumentSchema>;

const VendorApplicationFields = {
  businessName: z
    .string()
    .trim()
    .min(2, 'Business name must be at least 2 characters')
    .max(120, 'Business name must be at most 120 characters'),
  businessDescription: z
    .string()
    .trim()
    .min(10, 'Business description must be at least 10 characters')
    .max(2000, 'Business description must be at most 2000 characters'),
  businessLocation: z
    .string()
    .trim()
    .min(2, 'Business location must be at least 2 characters')
    .max(160, 'Business location must be at most 160 characters'),
  county: z
    .string()
    .trim()
    .min(2, 'County must be at least 2 characters')
    .max(80, 'County must be at most 80 characters'),
  town: z
    .string()
    .trim()
    .min(2, 'Town must be at least 2 characters')
    .max(80, 'Town must be at most 80 characters'),
  businessEmail: EmailSchema.nullable().optional(),
  businessPhone: z.string().trim().min(1).max(30).nullable().optional(),
  businessRegistrationNumber: z
    .string()
    .trim()
    .min(2, 'Business registration number must be at least 2 characters')
    .max(100, 'Business registration number must be at most 100 characters')
    .nullable()
    .optional(),
  supportingDocuments: z.array(SupportingDocumentSchema).max(10).nullable().optional(),
};

export const CreateVendorApplicationRequestSchema = z.object(VendorApplicationFields).strict();
export type CreateVendorApplicationRequest = z.infer<typeof CreateVendorApplicationRequestSchema>;

export const UpdateVendorApplicationRequestSchema = z
  .object(VendorApplicationFields)
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update the application',
  });
export type UpdateVendorApplicationRequest = z.infer<typeof UpdateVendorApplicationRequestSchema>;

export const RejectVendorApplicationRequestSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, 'Rejection reason must be at least 5 characters')
      .max(500, 'Rejection reason must be at most 500 characters'),
  })
  .strict();
export type RejectVendorApplicationRequest = z.infer<typeof RejectVendorApplicationRequestSchema>;

export const SuspendVendorRequestSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, 'Suspension reason must be at least 5 characters')
      .max(500, 'Suspension reason must be at most 500 characters'),
  })
  .strict();
export type SuspendVendorRequest = z.infer<typeof SuspendVendorRequestSchema>;

export const WithdrawVendorApplicationRequestSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'Withdrawal reason must be at least 3 characters')
      .max(500, 'Withdrawal reason must be at most 500 characters')
      .optional(),
  })
  .strict();
export type WithdrawVendorApplicationRequest = z.infer<typeof WithdrawVendorApplicationRequestSchema>;

export const AdminListVendorApplicationsQuerySchema = PaginationInputSchema.extend({
  status: VendorApplicationStatusSchema.optional(),
}).strict();
export type AdminListVendorApplicationsQuery = z.infer<
  typeof AdminListVendorApplicationsQuerySchema
>;

export const VendorApplicantSummarySchema = z.object({
  id: z.string().min(1),
  displayName: DisplayNameSchema,
  email: EmailSchema,
  phone: KenyaPhoneSchema.nullable(),
});
export type VendorApplicantSummary = z.infer<typeof VendorApplicantSummarySchema>;

export const VendorApplicationResponseSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  applicant: VendorApplicantSummarySchema,
  businessName: z.string().min(1),
  businessDescription: z.string().min(1),
  businessLocation: z.string().min(1),
  county: z.string().min(1),
  town: z.string().min(1),
  businessEmail: EmailSchema.nullable(),
  businessPhone: KenyaPhoneSchema.nullable(),
  businessRegistrationNumber: z.string().nullable(),
  supportingDocuments: z.array(SupportingDocumentSchema).nullable(),
  status: VendorApplicationStatusSchema,
  submittedAt: z.string().datetime({ offset: true }).nullable(),
  reviewedAt: z.string().datetime({ offset: true }).nullable(),
  reviewedByUserId: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  suspensionReason: z.string().nullable(),
  withdrawalReason: z.string().nullable(),
  withdrawnAt: z.string().datetime({ offset: true }).nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type VendorApplicationResponse = z.infer<typeof VendorApplicationResponseSchema>;

export const AdminVendorApplicationListResponseSchema = paginatedResponse(
  VendorApplicationResponseSchema,
);
export type AdminVendorApplicationListResponse = z.infer<
  typeof AdminVendorApplicationListResponseSchema
>;

export const SellerProfileSummarySchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  shopName: z.string().min(1),
  bio: z.string().nullable(),
  status: SellerStatusSchema,
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type SellerProfileSummary = z.infer<typeof SellerProfileSummarySchema>;

export const ReinstateVendorRequestSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, 'Reinstatement reason must be at least 5 characters')
      .max(500, 'Reinstatement reason must be at most 500 characters'),
  })
  .strict();
export type ReinstateVendorRequest = z.infer<typeof ReinstateVendorRequestSchema>;

// ---------------------------------------------------------------- vendor shops (Phase 3.2)
export const ShopStatusSchema = z.enum(['DRAFT', 'ACTIVE', 'SUSPENDED', 'CLOSED']);
export type ShopStatus = z.infer<typeof ShopStatusSchema>;

/**
 * Reserved shop slugs that collide with ReVendo web routes, API namespaces,
 * or platform-owned identities.
 */
export const RESERVED_SHOP_SLUGS = [
  'admin',
  'api',
  'auth',
  'account',
  'accounts',
  'vendors',
  'vendor',
  'shops',
  'shop',
  'products',
  'product',
  'categories',
  'category',
  'checkout',
  'cart',
  'orders',
  'order',
  'payments',
  'payment',
  'support',
  'help',
  'health',
  'status',
  'login',
  'register',
  'logout',
  'verify',
  'reset-password',
  'settings',
  'dashboard',
  'me',
  'search',
  'about',
  'contact',
  'terms',
  'privacy',
  'legal',
  'static',
  'assets',
  'public',
  'media',
  'uploads',
  'www',
  'app',
  'revendo',
  'jb-mercantile',
  '_next',
  'favicon',
  'robots',
  'sitemap',
] as const;

const RESERVED_SHOP_SLUG_SET = new Set<string>(RESERVED_SHOP_SLUGS);

export function normalizeShopSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function isReservedShopSlug(slug: string): boolean {
  return RESERVED_SHOP_SLUG_SET.has(normalizeShopSlug(slug));
}

export const ShopSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Shop slug must be at least 3 characters')
  .max(80, 'Shop slug must be at most 80 characters')
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Shop slug may only contain lowercase letters, numbers, and single hyphens',
  )
  .refine((slug) => !isReservedShopSlug(slug), 'This shop slug is reserved');
export type ShopSlug = z.infer<typeof ShopSlugSchema>;

export const ShopNameSchema = z
  .string()
  .trim()
  .min(2, 'Shop name must be at least 2 characters')
  .max(120, 'Shop name must be at most 120 characters');

export const ShopShortDescriptionSchema = z
  .string()
  .trim()
  .min(5, 'Short description must be at least 5 characters')
  .max(280, 'Short description must be at most 280 characters');

export const ShopDescriptionSchema = z
  .string()
  .trim()
  .min(10, 'Description must be at least 10 characters')
  .max(5000, 'Description must be at most 5000 characters');

export const ShopLocationFieldSchema = z
  .string()
  .trim()
  .min(2, 'Location field must be at least 2 characters')
  .max(80, 'Location field must be at most 80 characters');

/**
 * Provider-agnostic opaque media asset reference.
 * Rejects arbitrary URLs, schemes, and path traversal; compatible with future Cloudinary public IDs.
 */
export const MediaReferenceIdSchema = z
  .string()
  .trim()
  .min(3, 'Media reference must be at least 3 characters')
  .max(120, 'Media reference must be at most 120 characters')
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9/_-]*[a-zA-Z0-9]$/,
    'Media reference must be an opaque asset identifier, not a URL',
  )
  .refine(
    (val) => !val.includes('..') && !val.includes('//'),
    'Media reference must not contain path traversal or empty segments',
  );

const ShopEditableFields = {
  name: ShopNameSchema,
  slug: ShopSlugSchema,
  shortDescription: ShopShortDescriptionSchema.nullable(),
  description: ShopDescriptionSchema.nullable(),
  logoMediaId: MediaReferenceIdSchema.nullable(),
  bannerMediaId: MediaReferenceIdSchema.nullable(),
  county: ShopLocationFieldSchema.nullable(),
  town: ShopLocationFieldSchema.nullable(),
  publicEmail: EmailSchema.nullable(),
  publicPhone: z.string().trim().min(1).max(30).nullable(),
};

export const CreateShopRequestSchema = z.object(ShopEditableFields).partial().strict();
export type CreateShopRequest = z.infer<typeof CreateShopRequestSchema>;

export const UpdateShopRequestSchema = z
  .object(ShopEditableFields)
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update the shop',
  });
export type UpdateShopRequest = z.infer<typeof UpdateShopRequestSchema>;

export const CloseShopRequestSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'Close reason must be at least 3 characters')
      .max(500, 'Close reason must be at most 500 characters')
      .optional(),
  })
  .strict();
export type CloseShopRequest = z.infer<typeof CloseShopRequestSchema>;

export const SuspendShopRequestSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, 'Suspension reason must be at least 5 characters')
      .max(500, 'Suspension reason must be at most 500 characters'),
  })
  .strict();
export type SuspendShopRequest = z.infer<typeof SuspendShopRequestSchema>;

export const ReactivateShopRequestSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'Reactivation reason must be at least 3 characters')
      .max(500, 'Reactivation reason must be at most 500 characters')
      .optional(),
  })
  .strict();
export type ReactivateShopRequest = z.infer<typeof ReactivateShopRequestSchema>;

export const ShopSortSchema = z.enum(['newest', 'name_asc', 'name_desc']).default('newest');
export type ShopSort = z.infer<typeof ShopSortSchema>;

export const PublicListShopsQuerySchema = PaginationInputSchema.extend({
  county: z.string().trim().min(1).max(80).optional(),
  town: z.string().trim().min(1).max(80).optional(),
  search: z.string().trim().min(1).max(100).optional(),
  sort: ShopSortSchema,
}).strict();
export type PublicListShopsQuery = z.infer<typeof PublicListShopsQuerySchema>;

export const AdminListShopsQuerySchema = PaginationInputSchema.extend({
  status: ShopStatusSchema.optional(),
}).strict();
export type AdminListShopsQuery = z.infer<typeof AdminListShopsQuerySchema>;

export const VendorShopResponseSchema = z.object({
  id: z.string().min(1),
  sellerProfileId: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  shortDescription: z.string().nullable(),
  description: z.string().nullable(),
  logoMediaId: z.string().nullable(),
  bannerMediaId: z.string().nullable(),
  logoMedia: PublicMediaItemSchema.nullable().optional(),
  bannerMedia: PublicMediaItemSchema.nullable().optional(),
  county: z.string().nullable(),
  town: z.string().nullable(),
  publicEmail: EmailSchema.nullable(),
  publicPhone: KenyaPhoneSchema.nullable(),
  status: ShopStatusSchema,
  publishedAt: z.string().datetime({ offset: true }).nullable(),
  suspendedAt: z.string().datetime({ offset: true }).nullable(),
  suspensionReason: z.string().nullable(),
  closedAt: z.string().datetime({ offset: true }).nullable(),
  closedReason: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type VendorShopResponse = z.infer<typeof VendorShopResponseSchema>;

export const PublicShopVendorSummarySchema = z.object({
  displayName: DisplayNameSchema,
});

export const PublicShopSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  shortDescription: z.string().nullable(),
  logoMediaId: z.string().nullable(),
  logoMedia: PublicMediaItemSchema.nullable().optional(),
  county: z.string().nullable(),
  town: z.string().nullable(),
  publishedAt: z.string().datetime({ offset: true }).nullable(),
  vendor: PublicShopVendorSummarySchema,
});
export type PublicShopSummary = z.infer<typeof PublicShopSummarySchema>;

export const PublicShopDetailSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  shortDescription: z.string().nullable(),
  description: z.string().nullable(),
  logoMediaId: z.string().nullable(),
  bannerMediaId: z.string().nullable(),
  logoMedia: PublicMediaItemSchema.nullable().optional(),
  bannerMedia: PublicMediaItemSchema.nullable().optional(),
  county: z.string().nullable(),
  town: z.string().nullable(),
  publicEmail: EmailSchema.nullable(),
  publicPhone: KenyaPhoneSchema.nullable(),
  publishedAt: z.string().datetime({ offset: true }).nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  vendor: PublicShopVendorSummarySchema,
});
export type PublicShopDetail = z.infer<typeof PublicShopDetailSchema>;

export const PublicShopListResponseSchema = paginatedResponse(PublicShopSummarySchema);
export type PublicShopListResponse = z.infer<typeof PublicShopListResponseSchema>;

export const AdminShopListResponseSchema = paginatedResponse(VendorShopResponseSchema);
export type AdminShopListResponse = z.infer<typeof AdminShopListResponseSchema>;

import { PublicShopOfferItemSchema } from './offers';

export const PublicShopProductsResponseSchema = paginatedResponse(PublicShopOfferItemSchema);
export type PublicShopProductsResponse = z.infer<typeof PublicShopProductsResponseSchema>;

// ---------------------------------------------------------------- admin vendors & audit (Phase 4)
export const AdminListVendorsQuerySchema = PaginationInputSchema.extend({
  status: SellerStatusSchema.optional(),
  search: z.string().trim().min(1).max(100).optional(),
}).strict();
export type AdminListVendorsQuery = z.infer<typeof AdminListVendorsQuerySchema>;

export const AdminVendorShopPreviewSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  status: ShopStatusSchema,
});
export type AdminVendorShopPreview = z.infer<typeof AdminVendorShopPreviewSchema>;

export const AdminVendorUserPreviewSchema = z.object({
  id: z.string().min(1),
  email: EmailSchema,
  displayName: z.string().min(1),
});
export type AdminVendorUserPreview = z.infer<typeof AdminVendorUserPreviewSchema>;

export const AdminVendorItemSchema = SellerProfileSummarySchema.extend({
  user: AdminVendorUserPreviewSchema,
  shop: AdminVendorShopPreviewSchema.nullable(),
  offerCount: z.number().int().min(0),
});
export type AdminVendorItem = z.infer<typeof AdminVendorItemSchema>;

export const AdminVendorListResponseSchema = paginatedResponse(AdminVendorItemSchema);
export type AdminVendorListResponse = z.infer<typeof AdminVendorListResponseSchema>;

export const AdminVendorDetailResponseSchema = AdminVendorItemSchema.extend({
  application: VendorApplicationResponseSchema.nullable(),
});
export type AdminVendorDetailResponse = z.infer<typeof AdminVendorDetailResponseSchema>;

export const AdminListAuditLogsQuerySchema = PaginationInputSchema.extend({
  entityType: z.string().trim().min(1).max(100).optional(),
  action: z.string().trim().min(1).max(100).optional(),
  actorId: z.string().trim().min(1).max(30).optional(),
}).strict();
export type AdminListAuditLogsQuery = z.infer<typeof AdminListAuditLogsQuerySchema>;

export const AdminAuditLogItemSchema = z.object({
  id: z.string().min(1),
  actorId: z.string().nullable(),
  actorEmail: z.string().nullable(),
  actorName: z.string().nullable(),
  action: z.string().min(1),
  entityType: z.string().min(1),
  entityId: z.string().min(1),
  summary: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type AdminAuditLogItem = z.infer<typeof AdminAuditLogItemSchema>;

export const AdminAuditLogListResponseSchema = paginatedResponse(AdminAuditLogItemSchema);
export type AdminAuditLogListResponse = z.infer<typeof AdminAuditLogListResponseSchema>;

export * from './catalogue';
export * from './offers';
export * from './media';
