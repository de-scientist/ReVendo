'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  FinancialHoldDto,
  JournalEntrySummary,
  VendorBalanceSummary,
  VendorSettlementDetail,
  VendorSettlementSummary,
} from '@revendo/contracts';
import { AlertBanner, EmptyState, LoadingState } from '../../../src/components/ui/States';
import { Badge, type BadgeTone } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError } from '../../../src/lib/browser-api';
import {
  getVendorFinanceSummaryClient,
  getVendorSettlementDetailClient,
  listVendorFinanceLedgerClient,
  listVendorSettlementsClient,
} from '../../../src/lib/finance-api';
import { formatKes } from '../../../src/lib/format';

const STATUS_TONE: Record<string, BadgeTone> = {
  POSTED: 'success',
  PAID: 'success',
  APPROVED: 'success',
  CALCULATED: 'info',
  PENDING_APPROVAL: 'info',
  ACTIVE: 'warning',
  BLOCKED: 'danger',
  REJECTED: 'danger',
  FAILED: 'danger',
};

export default function VendorFinancePage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [balance, setBalance] = useState<VendorBalanceSummary | null>(null);
  const [holds, setHolds] = useState<FinancialHoldDto[]>([]);
  const [settlements, setSettlements] = useState<VendorSettlementSummary[]>([]);
  const [selectedSettlement, setSelectedSettlement] = useState<VendorSettlementDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [ledger, setLedger] = useState<JournalEntrySummary[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumRes, stlRes, ledRes] = await Promise.all([
        getVendorFinanceSummaryClient(),
        listVendorSettlementsClient(1, 20),
        listVendorFinanceLedgerClient(1, 20),
      ]);
      setBalance(sumRes.balance);
      setHolds(sumRes.activeHolds);
      setSettlements(stlRes.data);
      setLedger(ledRes.data);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load vendor finance data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleInspectSettlement = async (settlementId: string) => {
    if (selectedSettlement?.id === settlementId) {
      setSelectedSettlement(null);
      return;
    }
    setLoadingDetail(true);
    setError(null);
    try {
      const detail = await getVendorSettlementDetailClient(settlementId);
      setSelectedSettlement(detail);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load settlement details.');
    } finally {
      setLoadingDetail(false);
    }
  };

  if (loading) {
    return <LoadingState label="Loading your shop financial summary..." />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Finance &amp; Settlements</h1>
        <p className="text-sm text-slate-600">
          Ledger-derived vendor payables, active holds, settlement batches, and payout status.
        </p>
      </div>
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
        <strong>Settlement Notice:</strong> Balances below are derived strictly from posted double-entry
        ledger records for your shop. Live disbursements remain disabled in Phase 6.8; any settlement
        payouts shown as simulated do not represent real-money bank or M-Pesa transfers.
      </div>

      {error && <AlertBanner tone="danger" title="Finance Error" message={error} />}

      {balance && (
        <>
          {balance.outstandingDiscrepancyCount > 0 && (
            <AlertBanner
              tone="warning"
              title="Reconciliation Review Active"
              message={`${balance.outstandingDiscrepancyCount} reconciliation item(s) are under review and may affect settlement eligibility.`}
            />
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Total Earned Payable</div>
              <div className="mt-1 font-mono text-xl font-semibold text-slate-900">
                {formatKes(balance.totalEarnedPayableMinor)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Eligible for Settlement</div>
              <div className="mt-1 font-mono text-xl font-semibold text-emerald-700">
                {formatKes(balance.eligibleForSettlementMinor)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Pending Payable</div>
              <div className="mt-1 font-mono text-xl font-semibold text-slate-900">
                {formatKes(balance.pendingPayableMinor)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Held Balance</div>
              <div className="mt-1 font-mono text-xl font-semibold text-amber-700">
                {formatKes(balance.heldPayableMinor)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Commission Deducted</div>
              <div className="mt-1 font-mono text-lg font-semibold text-slate-900">
                {formatKes(balance.commissionDeductedMinor)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Refund Deductions</div>
              <div className="mt-1 font-mono text-lg font-semibold text-rose-700">
                {formatKes(balance.refundDeductionsMinor)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Settled (Simulated/Paid)</div>
              <div className="mt-1 font-mono text-lg font-semibold text-slate-900">
                {formatKes(balance.settledPaidMinor)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Active Holds</div>
              <div className="mt-1 font-mono text-lg font-semibold text-slate-900">
                {balance.activeHoldCount}
              </div>
            </div>
          </div>
        </>
      )}

      {holds.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-base font-semibold text-slate-900">Active Financial Holds</h2>
          <ul className="mt-2 space-y-2 text-sm">
            {holds.map((h) => (
              <li key={h.id} className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span>
                  <span className="font-mono text-xs">{h.holdRef}</span> — {h.reason} ({h.releaseCondition})
                </span>
                <span className="font-mono font-medium">
                  {h.amountMinor ? formatKes(h.amountMinor) : 'Full Scope'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-2">
        <h2 className="text-base font-semibold text-slate-900">Settlement History</h2>
        {settlements.length === 0 ? (
          <EmptyState title="No settlements yet" description="Your shop's settlement batches will appear here once calculated." />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3">Ref</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Gross</th>
                  <th className="px-4 py-3 text-right">Commission</th>
                  <th className="px-4 py-3 text-right">Net Payable</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {settlements.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3 font-mono text-xs">{s.settlementRef}</td>
                    <td className="px-4 py-3">
                      <Badge tone={STATUS_TONE[s.status] ?? 'neutral'}>{s.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{formatKes(s.grossEligibleMinor)}</td>
                    <td className="px-4 py-3 text-right font-mono">{formatKes(s.commissionDeductedMinor)}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">{formatKes(s.netPayableMinor)}</td>
                    <td className="px-4 py-3 text-xs">{s.isSimulated ? 'SIMULATED' : 'LIVE'}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        disabled={loadingDetail}
                        onClick={() => void handleInspectSettlement(s.id)}
                      >
                        {selectedSettlement?.id === s.id ? 'Hide' : 'Inspect'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {selectedSettlement && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Settlement Detail · <span className="font-mono">{selectedSettlement.settlementRef}</span>
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedSettlement.isSimulated
                    ? 'SIMULATED mode — approvals and payout instructions do not execute real-money transfers.'
                    : 'Live mode'}
                </p>
              </div>
              <Badge tone={STATUS_TONE[selectedSettlement.status] ?? 'neutral'}>
                {selectedSettlement.status}
              </Badge>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase text-slate-500">
                Settlement Items ({selectedSettlement.items.length})
              </h4>
              {selectedSettlement.items.length === 0 ? (
                <p className="mt-1 text-xs text-slate-500">No items in this settlement batch.</p>
              ) : (
                <div className="mt-1 space-y-1 text-xs">
                  {selectedSettlement.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap justify-between border-b border-slate-100 py-1"
                    >
                      <span className="font-mono">
                        Order {item.vendorOrderNumber ?? item.vendorOrderId}
                      </span>
                      <span>
                        Gross {formatKes(item.grossAmountMinor)} · Commission{' '}
                        {formatKes(item.commissionMinor)} · Net{' '}
                        <strong>{formatKes(item.netEligibleMinor)}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase text-slate-500">
                Payout Instructions ({selectedSettlement.payoutInstructions.length})
              </h4>
              {selectedSettlement.payoutInstructions.length === 0 ? (
                <p className="mt-1 text-xs text-slate-500">
                  No payout instruction has been created for this settlement yet.
                </p>
              ) : (
                <div className="mt-1 space-y-1 text-xs">
                  {selectedSettlement.payoutInstructions.map((pi) => (
                    <div
                      key={pi.id}
                      className="flex flex-wrap items-center justify-between border-b border-slate-100 py-1"
                    >
                      <span>
                        <span className="font-mono">{pi.instructionRef}</span> · {pi.provider} ·{' '}
                        <Badge tone={STATUS_TONE[pi.status] ?? 'neutral'}>{pi.status}</Badge>{' '}
                        {pi.isSimulated ? '(SIMULATED — not real money)' : ''}
                      </span>
                      <span className="font-mono font-semibold">{formatKes(pi.amountMinor)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <h2 className="text-base font-semibold text-slate-900">Posted Ledger Entries</h2>
        {ledger.length === 0 ? (
          <EmptyState title="No ledger entries yet" description="Posted payment, refund, and settlement entries for your shop appear here." />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3">Ref</th>
                  <th className="px-4 py-3">Domain</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ledger.map((j) => (
                  <tr key={j.id}>
                    <td className="px-4 py-3 font-mono text-xs">{j.journalRef}</td>
                    <td className="px-4 py-3">{j.sourceDomain}</td>
                    <td className="px-4 py-3">{j.description}</td>
                    <td className="px-4 py-3 text-right font-mono">{formatKes(j.totalDebitMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
