import type {
  AdminReconciliationRecord,
  PaymentAllocationSummary,
  PaymentAttemptSummary,
  PaymentEventSummary,
  PaymentIntentSummary,
} from '@revendo/contracts';
import { bigIntToMinorUnits } from '@revendo/contracts';
import type {
  PaymentAllocation,
  PaymentAttempt,
  PaymentEvent,
  PaymentIntent,
  PaymentReconciliationRecord,
} from '@prisma/client';

export function mapPaymentIntent(row: PaymentIntent): PaymentIntentSummary {
  return {
    id: row.id,
    intentNumber: row.intentNumber,
    checkoutGroupId: row.checkoutGroupId,
    buyerUserId: row.buyerUserId,
    environment: row.environment,
    amountMinor: bigIntToMinorUnits(row.amountMinor) as PaymentIntentSummary['amountMinor'],
    capturedAmountMinor: bigIntToMinorUnits(row.capturedAmountMinor),
    currency: row.currency as 'KES',
    status: row.status,
    selectedMethod: row.selectedMethod,
    referenceCode: row.referenceCode,
    expiresAt: row.expiresAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapPaymentAttempt(row: PaymentAttempt): PaymentAttemptSummary {
  return {
    id: row.id,
    attemptNumber: row.attemptNumber,
    paymentIntentId: row.paymentIntentId,
    environment: row.environment,
    provider: row.provider,
    paymentMethod: row.paymentMethod,
    merchantReference: row.merchantReference,
    providerRequestId: row.providerRequestId,
    providerTransactionRef: row.providerTransactionRef,
    amountMinor: bigIntToMinorUnits(row.amountMinor) as PaymentAttemptSummary['amountMinor'],
    currency: row.currency as 'KES',
    status: row.status,
    maskedPayerRef: row.maskedPayerRef,
    initiatedAt: row.initiatedAt ? row.initiatedAt.toISOString() : null,
    lastProviderUpdateAt: row.lastProviderUpdateAt
      ? row.lastProviderUpdateAt.toISOString()
      : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    failureCode: row.failureCode,
    failureDescription: row.failureDescription,
    createdAt: row.createdAt.toISOString(),
  };
}

export function mapPaymentAllocation(row: PaymentAllocation): PaymentAllocationSummary {
  return {
    id: row.id,
    paymentIntentId: row.paymentIntentId,
    paymentAttemptId: row.paymentAttemptId,
    checkoutGroupId: row.checkoutGroupId,
    vendorOrderId: row.vendorOrderId,
    allocatedAmountMinor: bigIntToMinorUnits(
      row.allocatedAmountMinor,
    ) as PaymentAllocationSummary['allocatedAmountMinor'],
    currency: row.currency as 'KES',
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    reversedAt: row.reversedAt ? row.reversedAt.toISOString() : null,
  };
}

export function mapPaymentEvent(row: PaymentEvent): PaymentEventSummary {
  return {
    id: row.id,
    environment: row.environment,
    provider: row.provider,
    providerEventId: row.providerEventId,
    providerTransactionRef: row.providerTransactionRef,
    providerRequestId: row.providerRequestId,
    merchantReference: row.merchantReference,
    eventType: row.eventType,
    verificationStatus: row.verificationStatus,
    processingStatus: row.processingStatus,
    processingResult: row.processingResult,
    amountMinor: row.amountMinor !== null ? bigIntToMinorUnits(row.amountMinor) : null,
    currency: (row.currency as 'KES' | null) ?? null,
    payloadDigest: row.payloadDigest,
    providerTimestamp: row.providerTimestamp ? row.providerTimestamp.toISOString() : null,
    receivedAt: row.receivedAt.toISOString(),
    processedAt: row.processedAt ? row.processedAt.toISOString() : null,
  };
}

export function mapReconciliationRecord(
  row: PaymentReconciliationRecord,
): AdminReconciliationRecord {
  return {
    id: row.id,
    environment: row.environment,
    issueType: row.issueType,
    status: row.status,
    provider: row.provider,
    paymentIntentId: row.paymentIntentId,
    paymentAttemptId: row.paymentAttemptId,
    paymentEventId: row.paymentEventId,
    checkoutGroupId: row.checkoutGroupId,
    providerTransactionRef: row.providerTransactionRef,
    expectedAmountMinor:
      row.expectedAmountMinor !== null ? bigIntToMinorUnits(row.expectedAmountMinor) : null,
    observedAmountMinor:
      row.observedAmountMinor !== null ? bigIntToMinorUnits(row.observedAmountMinor) : null,
    currency: row.currency as 'KES',
    summary: row.summary,
    resolvedByUserId: row.resolvedByUserId,
    resolutionNote: row.resolutionNote,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
