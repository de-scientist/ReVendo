import { z } from 'zod';
import { PaginationInputSchema, paginatedResponse } from './primitives';

// ---------------------------------------------------------------- Outbox & Jobs
export const OutboxEventStatusSchema = z.enum([
  'PENDING',
  'PROCESSING',
  'PUBLISHED',
  'FAILED',
  'DEAD_LETTER',
]);
export type OutboxEventStatus = z.infer<typeof OutboxEventStatusSchema>;

export const JobExecutionStatusSchema = z.enum([
  'PENDING',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
  'DEAD_LETTER',
]);
export type JobExecutionStatus = z.infer<typeof JobExecutionStatusSchema>;

export const QUEUE_NAMES = [
  'outbox-dispatch',
  'notifications',
  'payment-reconciliation',
  'refund-reconciliation',
  'settlement-reconciliation',
  'fulfillment-monitoring',
  'return-monitoring',
  'dispute-monitoring',
  'operational-alerts',
] as const;

export const QueueNameSchema = z.enum(QUEUE_NAMES);
export type QueueName = z.infer<typeof QueueNameSchema>;

// ---------------------------------------------------------------- Notifications
export const NotificationRecipientRoleSchema = z.enum(['BUYER', 'VENDOR', 'ADMIN']);
export type NotificationRecipientRole = z.infer<typeof NotificationRecipientRoleSchema>;

export const NotificationExternalStatusSchema = z.enum([
  'NOT_APPLICABLE',
  'PENDING',
  'SENT',
  'FAILED',
  'SKIPPED',
]);
export type NotificationExternalStatus = z.infer<typeof NotificationExternalStatusSchema>;

export const NotificationTypeSchema = z.enum([
  // Buyer notifications
  'ORDER_CREATED',
  'PAYMENT_CONFIRMED',
  'FULFILLMENT_PREPARING',
  'FULFILLMENT_DISPATCHED',
  'FULFILLMENT_READY_FOR_COLLECTION',
  'FULFILLMENT_COMPLETED',
  'RETURN_STATUS_UPDATED',
  'REFUND_STATUS_UPDATED',
  'DISPUTE_STATUS_UPDATED',
  // Vendor notifications
  'VENDOR_NEW_ORDER',
  'VENDOR_PAYMENT_CONFIRMED',
  'VENDOR_PREPARATION_REMINDER',
  'VENDOR_FULFILLMENT_EXCEPTION',
  'VENDOR_RETURN_RECEIVED',
  'VENDOR_DISPUTE_RAISED',
  'VENDOR_SETTLEMENT_CREATED',
  'VENDOR_SETTLEMENT_STATUS_UPDATED',
  'VENDOR_OPERATIONAL_ALERT',
  // Admin notifications
  'ADMIN_PAYMENT_RECONCILIATION_DISCREPANCY',
  'ADMIN_REFUND_RECONCILIATION_DISCREPANCY',
  'ADMIN_SETTLEMENT_RECONCILIATION_DISCREPANCY',
  'ADMIN_OUTBOX_DEAD_LETTER',
  'ADMIN_QUEUE_WORKER_UNAVAILABLE',
  'ADMIN_REPEATED_JOB_FAILURE',
  'ADMIN_FULFILLMENT_EXCEPTION',
  'ADMIN_SLA_ALERT',
  'ADMIN_FINANCIAL_INTEGRITY_ALERT',
]);
export type NotificationType = z.infer<typeof NotificationTypeSchema>;

export const NotificationItemSchema = z.object({
  id: z.string().min(1),
  recipientUserId: z.string().min(1),
  recipientRole: NotificationRecipientRoleSchema,
  type: z.string().min(1),
  title: z.string().min(1),
  body: z.string().min(1),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  isRead: z.boolean(),
  readAt: z.string().datetime({ offset: true }).nullable(),
  emailStatus: NotificationExternalStatusSchema,
  createdAt: z.string().datetime({ offset: true }),
});
export type NotificationItem = z.infer<typeof NotificationItemSchema>;

export const NotificationListQuerySchema = PaginationInputSchema.extend({
  unreadOnly: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((v) => v === true || v === 'true')
    .optional(),
  role: NotificationRecipientRoleSchema.optional(),
}).strict();
export type NotificationListQuery = z.infer<typeof NotificationListQuerySchema>;

export const NotificationListResponseSchema = paginatedResponse(NotificationItemSchema);
export type NotificationListResponse = z.infer<typeof NotificationListResponseSchema>;

export const UnreadCountResponseSchema = z.object({
  unreadCount: z.number().int().min(0),
});
export type UnreadCountResponse = z.infer<typeof UnreadCountResponseSchema>;

export const MarkNotificationsReadRequestSchema = z
  .object({
    ids: z.array(z.string().min(1)).max(100).optional(),
    all: z.boolean().optional(),
  })
  .strict();
export type MarkNotificationsReadRequest = z.infer<typeof MarkNotificationsReadRequestSchema>;

// ---------------------------------------------------------------- Operational Alerts & SLA
export const OperationalAlertSeveritySchema = z.enum(['INFO', 'WARNING', 'CRITICAL']);
export type OperationalAlertSeverity = z.infer<typeof OperationalAlertSeveritySchema>;

export const OperationalAlertStatusSchema = z.enum(['OPEN', 'ACKNOWLEDGED', 'RESOLVED']);
export type OperationalAlertStatus = z.infer<typeof OperationalAlertStatusSchema>;

export const SlaPolicyStateSchema = z.enum(['UNCONFIGURED', 'CONFIGURED']);
export type SlaPolicyState = z.infer<typeof SlaPolicyStateSchema>;

export const SlaPolicySummarySchema = z.object({
  key: z.string().min(1),
  domain: z.enum(['FULFILLMENT', 'RETURN', 'DISPUTE']),
  meaning: z.string().min(1),
  owner: z.string().min(1),
  state: SlaPolicyStateSchema,
  thresholdHours: z.number().int().positive().nullable(),
  requiresOwnerDecision: z.boolean(),
});
export type SlaPolicySummary = z.infer<typeof SlaPolicySummarySchema>;

export const QueueMetricsItemSchema = z.object({
  queueName: z.string().min(1),
  status: z.enum(['READY', 'UNAVAILABLE', 'NOT_INITIALIZED']),
  waiting: z.number().int().min(0),
  active: z.number().int().min(0),
  completed: z.number().int().min(0),
  failed: z.number().int().min(0),
  delayed: z.number().int().min(0),
  workerActive: z.boolean(),
});
export type QueueMetricsItem = z.infer<typeof QueueMetricsItemSchema>;

export const OutboxMetricsSummarySchema = z.object({
  pendingCount: z.number().int().min(0),
  processingCount: z.number().int().min(0),
  publishedCount: z.number().int().min(0),
  failedCount: z.number().int().min(0),
  deadLetterCount: z.number().int().min(0),
  oldestPendingAgeSeconds: z.number().int().min(0).nullable(),
  expiredLeaseCount: z.number().int().min(0),
});
export type OutboxMetricsSummary = z.infer<typeof OutboxMetricsSummarySchema>;

export const ReconciliationRunSummarySchema = z.object({
  id: z.string().min(1),
  runType: z.string().min(1),
  status: z.string().min(1),
  triggeredBy: z.string().min(1),
  processedCount: z.number().int().min(0),
  discrepancyCount: z.number().int().min(0),
  alertCount: z.number().int().min(0),
  errorMessage: z.string().nullable(),
  startedAt: z.string().datetime({ offset: true }),
  completedAt: z.string().datetime({ offset: true }).nullable(),
});
export type ReconciliationRunSummary = z.infer<typeof ReconciliationRunSummarySchema>;

export const AdminOutboxEventItemSchema = z.object({
  id: z.string().min(1),
  eventType: z.string().min(1),
  aggregateType: z.string().min(1),
  aggregateId: z.string().min(1),
  queueName: z.string().min(1),
  correlationId: z.string().nullable(),
  status: OutboxEventStatusSchema,
  attemptCount: z.number().int().min(0),
  maxAttempts: z.number().int().min(1),
  availableAt: z.string().datetime({ offset: true }),
  leaseExpiresAt: z.string().datetime({ offset: true }).nullable(),
  publishedAt: z.string().datetime({ offset: true }).nullable(),
  lastAttemptAt: z.string().datetime({ offset: true }).nullable(),
  lastError: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type AdminOutboxEventItem = z.infer<typeof AdminOutboxEventItemSchema>;

export const AdminOutboxListResponseSchema = paginatedResponse(AdminOutboxEventItemSchema);
export type AdminOutboxListResponse = z.infer<typeof AdminOutboxListResponseSchema>;

export const AdminJobExecutionItemSchema = z.object({
  id: z.string().min(1),
  jobKey: z.string().min(1),
  queueName: z.string().min(1),
  jobName: z.string().min(1),
  outboxEventId: z.string().nullable(),
  correlationId: z.string().nullable(),
  status: JobExecutionStatusSchema,
  attemptCount: z.number().int().min(0),
  startedAt: z.string().datetime({ offset: true }).nullable(),
  completedAt: z.string().datetime({ offset: true }).nullable(),
  failedAt: z.string().datetime({ offset: true }).nullable(),
  lastError: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type AdminJobExecutionItem = z.infer<typeof AdminJobExecutionItemSchema>;

export const AdminJobExecutionListResponseSchema = paginatedResponse(AdminJobExecutionItemSchema);
export type AdminJobExecutionListResponse = z.infer<typeof AdminJobExecutionListResponseSchema>;

export const AdminOperationalAlertItemSchema = z.object({
  id: z.string().min(1),
  alertKey: z.string().min(1),
  category: z.string().min(1),
  severity: OperationalAlertSeveritySchema,
  status: OperationalAlertStatusSchema,
  title: z.string().min(1),
  summary: z.string().min(1),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  acknowledgedByUserId: z.string().nullable(),
  acknowledgedAt: z.string().datetime({ offset: true }).nullable(),
  resolvedAt: z.string().datetime({ offset: true }).nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type AdminOperationalAlertItem = z.infer<typeof AdminOperationalAlertItemSchema>;

export const AdminOperationalAlertListResponseSchema = paginatedResponse(
  AdminOperationalAlertItemSchema,
);
export type AdminOperationalAlertListResponse = z.infer<
  typeof AdminOperationalAlertListResponseSchema
>;

export const OperationalHealthResponseSchema = z.object({
  timestamp: z.string().datetime({ offset: true }),
  dependencies: z.object({
    postgres: z.enum(['ok', 'error']),
    redis: z.enum(['ok', 'error', 'unconfigured']),
    workers: z.enum(['active', 'inactive', 'degraded']),
  }),
  queues: z.array(QueueMetricsItemSchema),
  outbox: OutboxMetricsSummarySchema,
  recentReconciliations: z.array(ReconciliationRunSummarySchema),
  openAlertsCount: z.number().int().min(0),
  slaPolicies: z.array(SlaPolicySummarySchema),
});
export type OperationalHealthResponse = z.infer<typeof OperationalHealthResponseSchema>;
