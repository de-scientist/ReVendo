import { z } from 'zod';
import {
  CurrencySchema,
  MinorUnitsSchema,
  PaginationInputSchema,
  paginatedResponse,
} from './primitives';

export const ADMIN_PERMISSIONS = [
  'ADMIN_PLATFORM_READ',
  'ADMIN_PLATFORM_MANAGE',
  'ADMIN_VENDOR_READ',
  'ADMIN_VENDOR_REVIEW',
  'ADMIN_VENDOR_APPROVE',
  'ADMIN_VENDOR_SUSPEND',
  'ADMIN_CATALOGUE_READ',
  'ADMIN_CATALOGUE_MODERATE',
  'ADMIN_ACCOUNT_READ',
  'ADMIN_ACCOUNT_MANAGE',
  'ADMIN_ORDER_READ',
  'ADMIN_ORDER_INTERVENE',
  'ADMIN_FULFILLMENT_READ',
  'ADMIN_FULFILLMENT_MANAGE',
  'ADMIN_RETURN_READ',
  'ADMIN_RETURN_REVIEW',
  'ADMIN_DISPUTE_READ',
  'ADMIN_DISPUTE_RESOLVE',
  'ADMIN_FINANCE_READ',
  'ADMIN_FINANCE_PREPARE',
  'ADMIN_FINANCE_APPROVE',
  'ADMIN_FINANCE_RECONCILE',
  'ADMIN_OPERATIONS_READ',
  'ADMIN_OPERATIONS_MANAGE',
  'ADMIN_AUDIT_READ',
  'ADMIN_PERMISSION_MANAGE',
] as const;

export const AdminPermissionSchema = z.enum(ADMIN_PERMISSIONS);
export type AdminPermission = z.infer<typeof AdminPermissionSchema>;

export const AdminPermissionScopeSchema = z.enum(['UNSCOPED_LEGACY', 'SCOPED']);
export type AdminPermissionScope = z.infer<typeof AdminPermissionScopeSchema>;

// ---------------------------------------------------------------- Dashboard Overview
export const AdminDashboardPlatformMetricsSchema = z.object({
  totalBuyers: z.number().int().min(0),
  approvedVendors: z.number().int().min(0),
  suspendedVendors: z.number().int().min(0),
  pendingVendorApplications: z.number().int().min(0),
  activeShops: z.number().int().min(0),
  suspendedShops: z.number().int().min(0),
  publishedOffers: z.number().int().min(0),
  pendingOffers: z.number().int().min(0),
  draftOffers: z.number().int().min(0),
  pendingMedia: z.number().int().min(0),
  activeOrders: z.number().int().min(0),
  ordersAwaitingVendorAction: z.number().int().min(0),
  openFulfillmentExceptions: z.number().int().min(0),
  openReturns: z.number().int().min(0),
  openDisputes: z.number().int().min(0),
  unreadOperationalAlerts: z.number().int().min(0),
  failedJobs: z.number().int().min(0),
  deadLetterOutboxEvents: z.number().int().min(0),
});
export type AdminDashboardPlatformMetrics = z.infer<typeof AdminDashboardPlatformMetricsSchema>;

export const AdminDashboardFinancialMetricsSchema = z.object({
  currency: CurrencySchema,
  grossMerchandiseValueMinor: MinorUnitsSchema,
  capturedPaymentsMinor: MinorUnitsSchema,
  capturedPaymentsCount: z.number().int().min(0),
  authorizedOrExecutedRefundsMinor: MinorUnitsSchema,
  refundCount: z.number().int().min(0),
  marketplaceCommissionMinor: MinorUnitsSchema,
  vendorPayableMinor: MinorUnitsSchema,
  settledAmountMinor: MinorUnitsSchema,
  outstandingPayoutInstructionsMinor: MinorUnitsSchema,
  outstandingPaymentReconciliations: z.number().int().min(0),
  outstandingRefundReconciliations: z.number().int().min(0),
  outstandingLedgerReconciliations: z.number().int().min(0),
  activeFinancialHolds: z.number().int().min(0),
  pendingSettlementBatches: z.number().int().min(0),
  liveOperationsEnabled: z.object({
    paymentsLive: z.boolean(),
    refundsLive: z.boolean(),
    payoutsLive: z.boolean(),
  }),
});
export type AdminDashboardFinancialMetrics = z.infer<typeof AdminDashboardFinancialMetricsSchema>;

export const AdminActionCenterItemSchema = z.object({
  key: z.string(),
  label: z.string(),
  count: z.number().int().min(0),
  href: z.string(),
  severity: z.enum(['info', 'warning', 'danger']),
});
export type AdminActionCenterItem = z.infer<typeof AdminActionCenterItemSchema>;

export const AdminDashboardSummarySchema = z.object({
  platform: AdminDashboardPlatformMetricsSchema,
  finance: AdminDashboardFinancialMetricsSchema.nullable(),
  actionCenter: z.array(AdminActionCenterItemSchema),
  generatedAt: z.string().datetime({ offset: true }),
});
export type AdminDashboardSummary = z.infer<typeof AdminDashboardSummarySchema>;

// ---------------------------------------------------------------- Account Administration
export const AdminAccountListQuerySchema = PaginationInputSchema.extend({
  role: z.enum(['USER', 'SUPPORT', 'ADMIN']).optional(),
  status: z.enum(['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED']).optional(),
  q: z.string().trim().max(120).optional(),
}).strict();
export type AdminAccountListQuery = z.infer<typeof AdminAccountListQuerySchema>;

export const AdminAccountSummarySchema = z.object({
  id: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  displayName: z.string(),
  role: z.enum(['USER', 'SUPPORT', 'ADMIN']),
  status: z.enum(['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED']),
  adminPermissionScope: AdminPermissionScopeSchema,
  adminPermissions: z.array(AdminPermissionSchema),
  emailVerifiedAt: z.string().datetime({ offset: true }).nullable(),
  lastLoginAt: z.string().datetime({ offset: true }).nullable(),
  suspendedAt: z.string().datetime({ offset: true }).nullable(),
  deactivatedAt: z.string().datetime({ offset: true }).nullable(),
  activeSessionCount: z.number().int().min(0),
  vendorProfile: z
    .object({
      id: z.string(),
      shopName: z.string(),
      status: z.enum(['PENDING', 'APPROVED', 'SUSPENDED']),
    })
    .nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type AdminAccountSummary = z.infer<typeof AdminAccountSummarySchema>;

export const AdminAccountSessionSummarySchema = z.object({
  id: z.string(),
  createdAt: z.string().datetime({ offset: true }),
  expiresAt: z.string().datetime({ offset: true }),
  revokedAt: z.string().datetime({ offset: true }).nullable(),
  userAgent: z.string().nullable(),
  ipAddress: z.string().nullable(),
});
export type AdminAccountSessionSummary = z.infer<typeof AdminAccountSessionSummarySchema>;

export const AdminAccountDetailSchema = AdminAccountSummarySchema.extend({
  sessions: z.array(AdminAccountSessionSummarySchema),
  recentAuditCount: z.number().int().min(0),
});
export type AdminAccountDetail = z.infer<typeof AdminAccountDetailSchema>;

export const AdminAccountListResponseSchema = paginatedResponse(AdminAccountSummarySchema);
export type AdminAccountListResponse = z.infer<typeof AdminAccountListResponseSchema>;

export const AdminUpdateAccountStatusSchema = z
  .object({
    reason: z.string().trim().min(5).max(500),
  })
  .strict();
export type AdminUpdateAccountStatus = z.infer<typeof AdminUpdateAccountStatusSchema>;

export const AdminUpdatePermissionsSchema = z
  .object({
    adminPermissionScope: AdminPermissionScopeSchema,
    permissions: z.array(AdminPermissionSchema),
    note: z.string().trim().min(5).max(500),
  })
  .strict();
export type AdminUpdatePermissions = z.infer<typeof AdminUpdatePermissionsSchema>;

// ---------------------------------------------------------------- Order Oversight
export const AdminOrderListQuerySchema = PaginationInputSchema.extend({
  status: z.string().trim().max(60).optional(),
  q: z.string().trim().max(120).optional(),
}).strict();
export type AdminOrderListQuery = z.infer<typeof AdminOrderListQuerySchema>;

export const AdminVendorOrderSummarySchema = z.object({
  id: z.string(),
  orderNumber: z.string(),
  status: z.string(),
  sellerProfileId: z.string(),
  shopName: z.string(),
  currency: CurrencySchema,
  subtotalMinor: MinorUnitsSchema,
  commissionMinor: MinorUnitsSchema,
  netVendorPayableMinor: MinorUnitsSchema,
  totalMinor: MinorUnitsSchema,
  itemCount: z.number().int().min(0),
  fulfillmentStatus: z.string().nullable(),
  fulfillmentId: z.string().nullable(),
  openExceptionCount: z.number().int().min(0),
  returnCount: z.number().int().min(0),
  disputeCount: z.number().int().min(0),
  createdAt: z.string().datetime({ offset: true }),
});
export type AdminVendorOrderSummary = z.infer<typeof AdminVendorOrderSummarySchema>;

export const AdminCheckoutGroupSummarySchema = z.object({
  id: z.string(),
  groupNumber: z.string(),
  status: z.string(),
  buyerId: z.string(),
  buyerEmail: z.string(),
  buyerName: z.string(),
  currency: CurrencySchema,
  grandTotalMinor: MinorUnitsSchema,
  paymentIntentStatus: z.string().nullable(),
  vendorOrderCount: z.number().int().min(0),
  vendorOrders: z.array(AdminVendorOrderSummarySchema),
  createdAt: z.string().datetime({ offset: true }),
});
export type AdminCheckoutGroupSummary = z.infer<typeof AdminCheckoutGroupSummarySchema>;

export const AdminCheckoutGroupListResponseSchema = paginatedResponse(AdminCheckoutGroupSummarySchema);
export type AdminCheckoutGroupListResponse = z.infer<typeof AdminCheckoutGroupListResponseSchema>;

export const AdminCheckoutGroupDetailSchema = AdminCheckoutGroupSummarySchema.extend({
  items: z.array(
    z.object({
      id: z.string(),
      vendorOrderId: z.string(),
      productTitle: z.string(),
      quantity: z.number().int().min(1),
      unitPriceMinor: MinorUnitsSchema,
      lineTotalMinor: MinorUnitsSchema,
      commissionRateBps: z.number().int().min(0).nullable(),
      commissionAmountMinor: MinorUnitsSchema.nullable(),
    }),
  ),
  reservations: z.array(
    z.object({
      id: z.string(),
      productOfferId: z.string(),
      quantity: z.number().int().min(1),
      status: z.string(),
      expiresAt: z.string().datetime({ offset: true }),
    }),
  ),
  statusHistory: z.array(
    z.object({
      id: z.string(),
      fromStatus: z.string().nullable(),
      toStatus: z.string(),
      reason: z.string().nullable(),
      createdAt: z.string().datetime({ offset: true }),
    }),
  ),
});
export type AdminCheckoutGroupDetail = z.infer<typeof AdminCheckoutGroupDetailSchema>;
