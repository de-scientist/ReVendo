import type {
  CreateReturnRequestInput,
  DisputeDetail,
  DisputeEvidenceSummary,
  DisputeListResponse,
  InventoryAdjustmentSummary,
  RefundDetail,
  RefundListResponse,
  ReturnEligibilityResponse,
  ReturnEvidenceSummary,
  ReturnRequestDetail,
  ReturnRequestListResponse,
  SubmitReturnEvidenceInput,
} from '@revendo/contracts';
import { browserApi } from './browser-api';

// =========================================================================
// Buyer Returns, Refunds & Disputes
// =========================================================================

export function fetchBuyerReturnEligibilityClient(
  orderId: string,
): Promise<ReturnEligibilityResponse> {
  return browserApi<ReturnEligibilityResponse>(
    `/orders/${encodeURIComponent(orderId)}/returns/eligibility`,
  );
}

export function fetchBuyerOrderReturnsClient(
  orderId: string,
): Promise<ReturnRequestDetail[]> {
  return browserApi<ReturnRequestDetail[]>(
    `/orders/${encodeURIComponent(orderId)}/returns`,
  );
}

export function createBuyerReturnClient(
  orderId: string,
  input: CreateReturnRequestInput,
): Promise<ReturnRequestDetail> {
  return browserApi<ReturnRequestDetail>(
    `/orders/${encodeURIComponent(orderId)}/returns`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function withdrawBuyerReturnClient(
  returnId: string,
  note?: string,
): Promise<ReturnRequestDetail> {
  return browserApi<ReturnRequestDetail>(
    `/returns/${encodeURIComponent(returnId)}/withdraw`,
    { method: 'POST', body: JSON.stringify({ note }) },
  );
}

export function dispatchBuyerReturnClient(
  returnId: string,
  input: { carrierName?: string; trackingReference: string; note?: string },
): Promise<ReturnRequestDetail> {
  return browserApi<ReturnRequestDetail>(
    `/returns/${encodeURIComponent(returnId)}/dispatch`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function submitBuyerReturnEvidenceClient(
  returnId: string,
  input: SubmitReturnEvidenceInput,
): Promise<ReturnEvidenceSummary> {
  return browserApi<ReturnEvidenceSummary>(
    `/returns/${encodeURIComponent(returnId)}/evidence`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function fetchBuyerOrderRefundsClient(orderId: string): Promise<RefundDetail[]> {
  return browserApi<RefundDetail[]>(
    `/orders/${encodeURIComponent(orderId)}/refunds`,
  );
}

export function fetchBuyerOrderDisputesClient(orderId: string): Promise<DisputeDetail[]> {
  return browserApi<DisputeDetail[]>(
    `/orders/${encodeURIComponent(orderId)}/disputes`,
  );
}

export function openBuyerDisputeClient(
  orderId: string,
  input: {
    category: string;
    title: string;
    description: string;
    returnRequestId?: string;
    refundId?: string;
  },
): Promise<DisputeDetail> {
  return browserApi<DisputeDetail>(
    `/orders/${encodeURIComponent(orderId)}/disputes`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

// =========================================================================
// Vendor Returns & Disputes
// =========================================================================

export function fetchVendorReturnsClient(
  page = 1,
  pageSize = 20,
): Promise<ReturnRequestListResponse> {
  return browserApi<ReturnRequestListResponse>(
    `/vendors/me/returns?page=${page}&pageSize=${pageSize}`,
  );
}

export function approveVendorReturnClient(
  returnId: string,
  input: { note?: string; items?: Array<{ returnItemId: string; authorizedQuantity: number }> },
): Promise<ReturnRequestDetail> {
  return browserApi<ReturnRequestDetail>(
    `/vendors/me/returns/${encodeURIComponent(returnId)}/approve`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function rejectVendorReturnClient(
  returnId: string,
  reason: string,
): Promise<ReturnRequestDetail> {
  return browserApi<ReturnRequestDetail>(
    `/vendors/me/returns/${encodeURIComponent(returnId)}/reject`,
    { method: 'POST', body: JSON.stringify({ reason }) },
  );
}

export function requestVendorReturnInfoClient(
  returnId: string,
  note: string,
): Promise<ReturnRequestDetail> {
  return browserApi<ReturnRequestDetail>(
    `/vendors/me/returns/${encodeURIComponent(returnId)}/request-information`,
    { method: 'POST', body: JSON.stringify({ note }) },
  );
}

export function receiveVendorReturnClient(
  returnId: string,
  items: Array<{ returnItemId: string; receivedQuantity: number }>,
  note?: string,
): Promise<ReturnRequestDetail> {
  return browserApi<ReturnRequestDetail>(
    `/vendors/me/returns/${encodeURIComponent(returnId)}/receive`,
    { method: 'POST', body: JSON.stringify({ items, note }) },
  );
}

export function inspectVendorReturnClient(
  returnId: string,
  items: Array<{
    returnItemId: string;
    inspectedQuantity: number;
    acceptedQuantity: number;
    rejectedQuantity: number;
    inspectionOutcome: string;
    inspectionNote: string;
  }>,
  note?: string,
): Promise<ReturnRequestDetail> {
  return browserApi<ReturnRequestDetail>(
    `/vendors/me/returns/${encodeURIComponent(returnId)}/inspect`,
    { method: 'POST', body: JSON.stringify({ items, note }) },
  );
}

export function fetchVendorDisputesClient(
  page = 1,
  pageSize = 20,
): Promise<DisputeListResponse> {
  return browserApi<DisputeListResponse>(
    `/vendors/me/disputes?page=${page}&pageSize=${pageSize}`,
  );
}

export function submitVendorDisputeEvidenceClient(
  disputeId: string,
  input: {
    evidenceType: string;
    fileReference: string;
    description?: string;
    visibility?: string;
  },
): Promise<DisputeEvidenceSummary> {
  return browserApi<DisputeEvidenceSummary>(
    `/vendors/me/disputes/${encodeURIComponent(disputeId)}/evidence`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

// =========================================================================
// Admin Oversight (Returns, Refunds, Disputes, Restock)
// =========================================================================

export function fetchAdminReturnsClient(
  page = 1,
  pageSize = 20,
): Promise<ReturnRequestListResponse> {
  return browserApi<ReturnRequestListResponse>(
    `/admin/returns?page=${page}&pageSize=${pageSize}`,
  );
}

export function resolveAdminReturnClient(
  returnId: string,
  input: { decision: 'APPROVE' | 'REJECT' | 'CLOSE'; explanation: string },
): Promise<ReturnRequestDetail> {
  return browserApi<ReturnRequestDetail>(
    `/admin/returns/${encodeURIComponent(returnId)}/resolve`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function authorizeAdminRestockClient(
  returnItemId: string,
  input: { quantity: number; authorizationNote: string; idempotencyKey: string },
): Promise<InventoryAdjustmentSummary> {
  return browserApi<InventoryAdjustmentSummary>(
    `/admin/returns/items/${encodeURIComponent(returnItemId)}/restock`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function fetchAdminRefundsClient(
  page = 1,
  pageSize = 20,
): Promise<RefundListResponse> {
  return browserApi<RefundListResponse>(
    `/admin/refunds?page=${page}&pageSize=${pageSize}`,
  );
}

export function approveAdminRefundClient(
  refundId: string,
  note?: string,
): Promise<RefundDetail> {
  return browserApi<RefundDetail>(
    `/admin/refunds/${encodeURIComponent(refundId)}/approve`,
    { method: 'POST', body: JSON.stringify({ note }) },
  );
}

export function authorizeAdminRefundClient(
  refundId: string,
  input: { authorizationReason: string; idempotencyKey: string },
): Promise<RefundDetail> {
  return browserApi<RefundDetail>(
    `/admin/refunds/${encodeURIComponent(refundId)}/authorize`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function simulateAdminRefundExecutionClient(
  refundId: string,
  simulationMode: 'SUCCEED' | 'FAIL' | 'DELAYED_PENDING' | 'UNKNOWN_STATUS' = 'SUCCEED',
): Promise<RefundDetail> {
  return browserApi<RefundDetail>(
    `/admin/refunds/${encodeURIComponent(refundId)}/simulate-execution`,
    { method: 'POST', body: JSON.stringify({ provider: 'SIMULATION', simulationMode }) },
  );
}

export function fetchAdminDisputesClient(
  page = 1,
  pageSize = 20,
): Promise<DisputeListResponse> {
  return browserApi<DisputeListResponse>(
    `/admin/disputes?page=${page}&pageSize=${pageSize}`,
  );
}

export function escalateAdminDisputeClient(
  disputeId: string,
  reason: string,
): Promise<DisputeDetail> {
  return browserApi<DisputeDetail>(
    `/admin/disputes/${encodeURIComponent(disputeId)}/escalate`,
    { method: 'POST', body: JSON.stringify({ reason }) },
  );
}

export function resolveAdminDisputeClient(
  disputeId: string,
  input: {
    outcome: string;
    rationale: string;
    financialConsequence: string;
    returnConsequence: string;
    inventoryConsequence: string;
  },
): Promise<DisputeDetail> {
  return browserApi<DisputeDetail>(
    `/admin/disputes/${encodeURIComponent(disputeId)}/resolve`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}
