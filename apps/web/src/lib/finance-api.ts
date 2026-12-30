'use client';

import type {
  ApproveSettlement,
  CalculateSettlement,
  CreateFinancialHold,
  FinancialAccountSummary,
  FinancialAuditLogDto,
  FinancialHoldDto,
  FinancialReconciliationRecordDto,
  JournalEntryDetail,
  ListJournalsResponse,
  RejectSettlement,
  ReleaseFinancialHold,
  ResolveFinancialReconciliation,
  SimulatePayout,
  VendorBalanceSummary,
  VendorSettlementDetail,
  VendorSettlementSummary,
} from '@revendo/contracts';
import { browserApi, buildQs } from './browser-api';

export interface PaginatedResult<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
}

// ---------------------------------------------------------------- Admin Finance API
export function listAdminFinanceAccountsClient(): Promise<FinancialAccountSummary[]> {
  return browserApi<FinancialAccountSummary[]>('/admin/finance/accounts', { method: 'GET' });
}

export function listAdminJournalsClient(
  page = 1,
  pageSize = 20,
  sourceDomain?: string,
): Promise<ListJournalsResponse> {
  return browserApi<ListJournalsResponse>(
    `/admin/finance/journals${buildQs({ page, pageSize, sourceDomain })}`,
    { method: 'GET' },
  );
}

export function getAdminJournalDetailClient(journalId: string): Promise<JournalEntryDetail> {
  return browserApi<JournalEntryDetail>(
    `/admin/finance/journals/${encodeURIComponent(journalId)}`,
    { method: 'GET' },
  );
}

export function listAdminFinReconciliationsClient(
  page = 1,
  pageSize = 20,
): Promise<PaginatedResult<FinancialReconciliationRecordDto>> {
  return browserApi<PaginatedResult<FinancialReconciliationRecordDto>>(
    `/admin/finance/reconciliations${buildQs({ page, pageSize })}`,
    { method: 'GET' },
  );
}

export function scanAdminFinReconciliationsClient(): Promise<{
  discrepanciesDetected: number;
  recordIds: string[];
}> {
  return browserApi('/admin/finance/reconciliations/scan', { method: 'POST' });
}

export function resolveAdminFinReconciliationClient(
  reconciliationId: string,
  body: ResolveFinancialReconciliation,
): Promise<FinancialReconciliationRecordDto> {
  return browserApi(
    `/admin/finance/reconciliations/${encodeURIComponent(reconciliationId)}/resolve`,
    { method: 'POST', body },
  );
}

export function listAdminHoldsClient(): Promise<FinancialHoldDto[]> {
  return browserApi<FinancialHoldDto[]>('/admin/finance/holds', { method: 'GET' });
}

export function createAdminHoldClient(body: CreateFinancialHold): Promise<FinancialHoldDto> {
  return browserApi<FinancialHoldDto>('/admin/finance/holds', {
    method: 'POST',
    body,
  });
}

export function releaseAdminHoldClient(
  holdId: string,
  body: ReleaseFinancialHold,
): Promise<FinancialHoldDto> {
  return browserApi<FinancialHoldDto>(
    `/admin/finance/holds/${encodeURIComponent(holdId)}/release`,
    { method: 'POST', body },
  );
}

export function listAdminSettlementsClient(
  page = 1,
  pageSize = 20,
): Promise<PaginatedResult<VendorSettlementSummary>> {
  return browserApi<PaginatedResult<VendorSettlementSummary>>(
    `/admin/finance/settlements${buildQs({ page, pageSize })}`,
    { method: 'GET' },
  );
}

export function getAdminSettlementDetailClient(
  settlementId: string,
): Promise<VendorSettlementDetail> {
  return browserApi<VendorSettlementDetail>(
    `/admin/finance/settlements/${encodeURIComponent(settlementId)}`,
    { method: 'GET' },
  );
}

export function calculateAdminSettlementClient(
  body: CalculateSettlement,
): Promise<VendorSettlementDetail> {
  return browserApi<VendorSettlementDetail>('/admin/finance/settlements/calculate', {
    method: 'POST',
    body,
  });
}

export function approveAdminSettlementClient(
  settlementId: string,
  body: ApproveSettlement,
): Promise<VendorSettlementDetail> {
  return browserApi<VendorSettlementDetail>(
    `/admin/finance/settlements/${encodeURIComponent(settlementId)}/approve`,
    { method: 'POST', body },
  );
}

export function rejectAdminSettlementClient(
  settlementId: string,
  body: RejectSettlement,
): Promise<VendorSettlementDetail> {
  return browserApi<VendorSettlementDetail>(
    `/admin/finance/settlements/${encodeURIComponent(settlementId)}/reject`,
    { method: 'POST', body },
  );
}

export function simulateAdminPayoutClient(
  settlementId: string,
  body: SimulatePayout,
): Promise<VendorSettlementDetail> {
  return browserApi<VendorSettlementDetail>(
    `/admin/finance/settlements/${encodeURIComponent(settlementId)}/simulate-payout`,
    { method: 'POST', body },
  );
}

export function listAdminFinancialAuditClient(
  page = 1,
  pageSize = 25,
): Promise<PaginatedResult<FinancialAuditLogDto>> {
  return browserApi<PaginatedResult<FinancialAuditLogDto>>(
    `/admin/finance/audit${buildQs({ page, pageSize })}`,
    { method: 'GET' },
  );
}

// ---------------------------------------------------------------- Vendor Finance API
export function getVendorFinanceSummaryClient(): Promise<{
  balance: VendorBalanceSummary;
  activeHolds: FinancialHoldDto[];
}> {
  return browserApi('/vendors/me/finance/summary', { method: 'GET' });
}

export function listVendorFinanceLedgerClient(
  page = 1,
  pageSize = 20,
): Promise<ListJournalsResponse> {
  return browserApi<ListJournalsResponse>(
    `/vendors/me/finance/ledger${buildQs({ page, pageSize })}`,
    { method: 'GET' },
  );
}

export function listVendorSettlementsClient(
  page = 1,
  pageSize = 20,
): Promise<PaginatedResult<VendorSettlementSummary>> {
  return browserApi<PaginatedResult<VendorSettlementSummary>>(
    `/vendors/me/finance/settlements${buildQs({ page, pageSize })}`,
    { method: 'GET' },
  );
}

export function getVendorSettlementDetailClient(
  settlementId: string,
): Promise<VendorSettlementDetail> {
  return browserApi<VendorSettlementDetail>(
    `/vendors/me/finance/settlements/${encodeURIComponent(settlementId)}`,
    { method: 'GET' },
  );
}
