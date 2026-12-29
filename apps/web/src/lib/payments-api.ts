'use client';

import type {
  AdminPaymentDetailResponse,
  AdminPaymentIntentListResponse,
  AdminReconciliationListResponse,
  AdminReconciliationRecord,
  AdminResolveReconciliationRequest,
  AdminVerifyBankTransferRequest,
  BuyerPaymentHistoryResponse,
  CheckoutGroupPaymentStatusResponse,
  InitiatePaymentRequest,
  InitiatePaymentResponse,
  PaybillReconciliationIntake,
} from '@revendo/contracts';
import { browserApi, buildQs } from './browser-api';

export async function fetchCheckoutGroupPaymentClient(
  checkoutGroupId: string,
): Promise<CheckoutGroupPaymentStatusResponse> {
  return browserApi<CheckoutGroupPaymentStatusResponse>(
    `/orders/groups/${encodeURIComponent(checkoutGroupId)}/payment`,
    { method: 'GET' },
  );
}

export async function initiatePaymentClient(
  payload: InitiatePaymentRequest,
  idempotencyKey: string,
): Promise<InitiatePaymentResponse> {
  return browserApi<InitiatePaymentResponse>('/payments/intents', {
    method: 'POST',
    body: payload,
    headers: { 'Idempotency-Key': idempotencyKey },
  });
}

export async function listBuyerPaymentHistoryClient(
  page = 1,
  pageSize = 20,
): Promise<BuyerPaymentHistoryResponse> {
  return browserApi<BuyerPaymentHistoryResponse>(
    `/payments/history${buildQs({ page, pageSize })}`,
    { method: 'GET' },
  );
}

export async function listAdminPaymentsClient(
  page = 1,
  pageSize = 20,
  status?: string,
): Promise<AdminPaymentIntentListResponse> {
  return browserApi<AdminPaymentIntentListResponse>(
    `/admin/payments${buildQs({ page, pageSize, status })}`,
    { method: 'GET' },
  );
}

export async function getAdminPaymentDetailClient(
  paymentIntentId: string,
): Promise<AdminPaymentDetailResponse> {
  return browserApi<AdminPaymentDetailResponse>(
    `/admin/payments/${encodeURIComponent(paymentIntentId)}`,
    { method: 'GET' },
  );
}

export async function listAdminReconciliationsClient(
  page = 1,
  pageSize = 20,
  status?: string,
): Promise<AdminReconciliationListResponse> {
  return browserApi<AdminReconciliationListResponse>(
    `/admin/payments/reconciliations${buildQs({ page, pageSize, status })}`,
    { method: 'GET' },
  );
}

export async function resolveAdminReconciliationClient(
  recordId: string,
  payload: AdminResolveReconciliationRequest,
): Promise<AdminReconciliationRecord> {
  return browserApi<AdminReconciliationRecord>(
    `/admin/payments/reconciliations/${encodeURIComponent(recordId)}/resolve`,
    { method: 'POST', body: payload },
  );
}

export async function verifyBankTransferAdminClient(
  paymentAttemptId: string,
  payload: AdminVerifyBankTransferRequest,
): Promise<{ verified: boolean; outcome: string; reason: string }> {
  return browserApi<{ verified: boolean; outcome: string; reason: string }>(
    `/admin/payments/attempts/${encodeURIComponent(paymentAttemptId)}/verify-bank`,
    { method: 'POST', body: payload },
  );
}

export async function queryPaymentAttemptAdminClient(
  paymentAttemptId: string,
): Promise<{ status: string; summary: string }> {
  return browserApi<{ status: string; summary: string }>(
    `/admin/payments/attempts/${encodeURIComponent(paymentAttemptId)}/query`,
    { method: 'POST', body: {} },
  );
}

export async function ingestPaybillAdminClient(
  payload: PaybillReconciliationIntake,
): Promise<{ paymentEventId: string; matched: boolean; processingStatus: string; resultMessage: string }> {
  return browserApi<{
    paymentEventId: string;
    matched: boolean;
    processingStatus: string;
    resultMessage: string;
  }>('/admin/payments/paybill/intake', { method: 'POST', body: payload });
}
