'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  FinancialAccountSummary,
  FinancialAuditLogDto,
  FinancialHoldDto,
  FinancialReconciliationRecordDto,
  JournalEntryDetail,
  JournalEntrySummary,
  VendorSettlementDetail,
  VendorSettlementSummary,
} from '@revendo/contracts';
import { AlertBanner, EmptyState, LoadingState } from '../../../src/components/ui/States';
import { Badge, type BadgeTone } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError } from '../../../src/lib/browser-api';
import {
  approveAdminSettlementClient,
  calculateAdminSettlementClient,
  getAdminJournalDetailClient,
  getAdminSettlementDetailClient,
  listAdminFinanceAccountsClient,
  listAdminFinancialAuditClient,
  listAdminFinReconciliationsClient,
  listAdminHoldsClient,
  listAdminJournalsClient,
  listAdminSettlementsClient,
  rejectAdminSettlementClient,
  releaseAdminHoldClient,
  resolveAdminFinReconciliationClient,
  scanAdminFinReconciliationsClient,
  simulateAdminPayoutClient,
} from '../../../src/lib/finance-api';
import { formatKes } from '../../../src/lib/format';

type TabKey = 'accounts' | 'journals' | 'reconciliation' | 'holds' | 'settlements' | 'audit';

const STATUS_TONE: Record<string, BadgeTone> = {
  POSTED: 'success',
  APPROVED: 'success',
  PAID: 'success',
  RESOLVED: 'success',
  MATCHED: 'success',
  RELEASED: 'success',
  CALCULATED: 'info',
  PENDING_APPROVAL: 'info',
  PENDING: 'info',
  ACTIVE: 'warning',
  MISMATCH: 'warning',
  MANUAL_REVIEW_REQUIRED: 'warning',
  BLOCKED: 'danger',
  REJECTED: 'danger',
  FAILED: 'danger',
  CANCELLED: 'neutral',
};

export default function AdminFinancePage() {
  const [tab, setTab] = useState<TabKey>('accounts');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [accounts, setAccounts] = useState<FinancialAccountSummary[]>([]);
  const [journals, setJournals] = useState<JournalEntrySummary[]>([]);
  const [selectedJournal, setSelectedJournal] = useState<JournalEntryDetail | null>(null);
  const [reconciliations, setReconciliations] = useState<FinancialReconciliationRecordDto[]>([]);
  const [holds, setHolds] = useState<FinancialHoldDto[]>([]);
  const [settlements, setSettlements] = useState<VendorSettlementSummary[]>([]);
  const [selectedSettlement, setSelectedSettlement] = useState<VendorSettlementDetail | null>(null);
  const [auditLogs, setAuditLogs] = useState<FinancialAuditLogDto[]>([]);

  const [calcSellerId, setCalcSellerId] = useState('');
  const [actionNote, setActionNote] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [accRes, jrnRes, recRes, hldRes, stlRes, audRes] = await Promise.all([
        listAdminFinanceAccountsClient(),
        listAdminJournalsClient(1, 25),
        listAdminFinReconciliationsClient(1, 25),
        listAdminHoldsClient(),
        listAdminSettlementsClient(1, 25),
        listAdminFinancialAuditClient(1, 25),
      ]);
      setAccounts(accRes);
      setJournals(jrnRes.data);
      setReconciliations(recRes.data);
      setHolds(hldRes);
      setSettlements(stlRes.data);
      setAuditLogs(audRes.data);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load financial ledger data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleScanReconciliation = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await scanAdminFinReconciliationsClient();
      setNotice(`Reconciliation scan completed: ${res.discrepanciesDetected} discrepancy record(s) created.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Scan failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveRec = async (id: string) => {
    if (!actionNote.trim() || actionNote.trim().length < 5) {
      setError('Enter a resolution note (at least 5 characters) before resolving.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await resolveAdminFinReconciliationClient(id, {
        status: 'RESOLVED',
        resolutionNote: actionNote.trim(),
      });
      setNotice('Reconciliation record marked RESOLVED.');
      setActionNote('');
      await loadAll();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Failed to resolve reconciliation.');
    } finally {
      setBusy(false);
    }
  };

  const handleReleaseHold = async (holdId: string) => {
    if (!actionNote.trim() || actionNote.trim().length < 5) {
      setError('Enter a release note (at least 5 characters) before releasing a hold.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await releaseAdminHoldClient(holdId, { releaseNote: actionNote.trim() });
      setNotice('Financial hold released.');
      setActionNote('');
      await loadAll();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Failed to release hold.');
    } finally {
      setBusy(false);
    }
  };

  const handleCalculateSettlement = async () => {
    if (!calcSellerId.trim()) {
      setError('Provide a SellerProfile ID to calculate settlement.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const detail = await calculateAdminSettlementClient({
        sellerProfileId: calcSellerId.trim(),
      });
      setSelectedSettlement(detail);
      setNotice(`Calculated settlement ${detail.settlementRef} (SIMULATED MODE).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Settlement calculation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveSettlement = async (settlementId: string) => {
    if (!actionNote.trim() || actionNote.trim().length < 5) {
      setError('Provide an approval note (at least 5 characters).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const detail = await approveAdminSettlementClient(settlementId, {
        approvalNote: actionNote.trim(),
      });
      setSelectedSettlement(detail);
      setNotice(`Settlement ${detail.settlementRef} approved (awaiting payout simulation).`);
      setActionNote('');
      await loadAll();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Approval failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRejectSettlement = async (settlementId: string) => {
    if (!actionNote.trim() || actionNote.trim().length < 5) {
      setError('Provide a rejection reason (at least 5 characters).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const detail = await rejectAdminSettlementClient(settlementId, {
        rejectionReason: actionNote.trim(),
      });
      setSelectedSettlement(detail);
      setNotice(`Settlement ${detail.settlementRef} rejected.`);
      setActionNote('');
      await loadAll();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Rejection failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSimulatePayout = async (settlementId: string) => {
    setBusy(true);
    setError(null);
    try {
      const detail = await simulateAdminPayoutClient(settlementId, {
        provider: 'SIMULATION',
        outcome: 'SUCCEED',
        idempotencyKey: `sim_${settlementId}_${Date.now()}`,
        note: 'Admin UI simulated payout execution',
      });
      setSelectedSettlement(detail);
      setNotice(`Simulated payout completed for ${detail.settlementRef}. No real funds moved.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Simulated payout failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
        <strong>Accounting &amp; Simulation Boundary:</strong> Live payments, refunds, and payouts
        are strictly disabled (<code>PAYMENTS_LIVE_ENABLED=false</code>,{' '}
        <code>REFUNDS_LIVE_ENABLED=false</code>, <code>PAYOUTS_LIVE_ENABLED=false</code>).
        Approved settlements do not move real funds; only explicitly labeled simulated payouts are
        permitted. Historical payment capture posting mappings remain subject to independent
        accounting review prior to production financial activation.
      </div>

      {error && <AlertBanner tone="danger" title="Finance Error" message={error} />}
      {notice && <AlertBanner tone="success" title="Update" message={notice} />}

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(
          [
            ['accounts', 'Chart of Accounts'],
            ['journals', 'Journal Entries'],
            ['reconciliation', 'Reconciliation'],
            ['holds', 'Financial Holds'],
            ['settlements', 'Settlements'],
            ['audit', 'Audit Trail'],
          ] as Array<[TabKey, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              tab === key
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingState label="Loading financial ledger..." />
      ) : (
        <>
          {tab === 'accounts' && (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Account</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Normal</th>
                    <th className="px-4 py-3 text-right">Debits</th>
                    <th className="px-4 py-3 text-right">Credits</th>
                    <th className="px-4 py-3 text-right">Net Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {accounts.map((acc) => (
                    <tr key={acc.id}>
                      <td className="px-4 py-3 font-mono text-xs">{acc.code}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{acc.name}</td>
                      <td className="px-4 py-3">{acc.accountType}</td>
                      <td className="px-4 py-3">{acc.normalBalance}</td>
                      <td className="px-4 py-3 text-right font-mono">
                        {formatKes(acc.debitBalanceMinor)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        {formatKes(acc.creditBalanceMinor)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">
                        {formatKes(acc.netBalanceMinor)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'journals' && (
            <div className="space-y-4">
              {journals.length === 0 ? (
                <EmptyState title="No journal entries yet" description="Posted payment, refund, and settlement journals will appear here." />
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="min-w-full divide-y divide-slate-200 text-sm">
                    <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Ref</th>
                        <th className="px-4 py-3">Domain</th>
                        <th className="px-4 py-3">Description</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Debit</th>
                        <th className="px-4 py-3 text-right">Credit</th>
                        <th className="px-4 py-3">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {journals.map((j) => (
                        <tr key={j.id}>
                          <td className="px-4 py-3 font-mono text-xs">{j.journalRef}</td>
                          <td className="px-4 py-3">{j.sourceDomain}</td>
                          <td className="px-4 py-3">{j.description}</td>
                          <td className="px-4 py-3">
                            <Badge tone={STATUS_TONE[j.status] ?? 'neutral'}>{j.status}</Badge>
                          </td>
                          <td className="px-4 py-3 text-right font-mono">
                            {formatKes(j.totalDebitMinor)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono">
                            {formatKes(j.totalCreditMinor)}
                          </td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={async () => {
                                const detail = await getAdminJournalDetailClient(j.id);
                                setSelectedJournal(detail);
                              }}
                              className="text-xs font-medium text-indigo-600 hover:underline"
                            >
                              Inspect Lines
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {selectedJournal && (
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <h3 className="font-semibold text-slate-900">
                    Journal {selectedJournal.journalRef} ({selectedJournal.sourceEventRef})
                  </h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 text-xs">
                      <thead>
                        <tr className="text-left text-slate-500">
                          <th className="py-2">#</th>
                          <th className="py-2">Account</th>
                          <th className="py-2">Description</th>
                          <th className="py-2 text-right">Debit</th>
                          <th className="py-2 text-right">Credit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedJournal.lines.map((l) => (
                          <tr key={l.id}>
                            <td className="py-2">{l.lineNumber}</td>
                            <td className="py-2 font-mono">
                              {l.accountCode} {l.accountName}
                            </td>
                            <td className="py-2">{l.description}</td>
                            <td className="py-2 text-right font-mono">
                              {formatKes(l.debitMinor)}
                            </td>
                            <td className="py-2 text-right font-mono">
                              {formatKes(l.creditMinor)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'reconciliation' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleScanReconciliation}
                  className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  Run Ledger Consistency Scan
                </button>
                <input
                  type="text"
                  value={actionNote}
                  onChange={(e) => setActionNote(e.target.value)}
                  placeholder="Resolution note (min 5 chars)"
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              {reconciliations.length === 0 ? (
                <EmptyState title="No financial reconciliation records" description="Discrepancies detected across payments, refunds, and ledger postings will appear here." />
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="min-w-full divide-y divide-slate-200 text-sm">
                    <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Ref</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Summary</th>
                        <th className="px-4 py-3">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reconciliations.map((r) => (
                        <tr key={r.id}>
                          <td className="px-4 py-3 font-mono text-xs">{r.reconciliationRef}</td>
                          <td className="px-4 py-3 text-xs">{r.reconciliationType}</td>
                          <td className="px-4 py-3">
                            <Badge tone={STATUS_TONE[r.status] ?? 'neutral'}>{r.status}</Badge>
                          </td>
                          <td className="px-4 py-3">{r.discrepancySummary}</td>
                          <td className="px-4 py-3">
                            {r.status !== 'RESOLVED' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleResolveRec(r.id)}
                                className="text-xs font-medium text-indigo-600 hover:underline"
                              >
                                Mark Resolved
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'holds' && (
            <div className="space-y-4">
              <input
                type="text"
                value={actionNote}
                onChange={(e) => setActionNote(e.target.value)}
                placeholder="Hold release note (min 5 chars)"
                className="w-full max-w-md rounded-md border border-slate-300 px-3 py-1.5 text-sm"
              />
              {holds.length === 0 ? (
                <EmptyState title="No financial holds" description="Active and released vendor or order holds appear here." />
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="min-w-full divide-y divide-slate-200 text-sm">
                    <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Ref</th>
                        <th className="px-4 py-3">Reason</th>
                        <th className="px-4 py-3">Scope</th>
                        <th className="px-4 py-3">Amount</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {holds.map((h) => (
                        <tr key={h.id}>
                          <td className="px-4 py-3 font-mono text-xs">{h.holdRef}</td>
                          <td className="px-4 py-3">{h.reason}</td>
                          <td className="px-4 py-3">{h.scope}</td>
                          <td className="px-4 py-3 font-mono">
                            {h.amountMinor ? formatKes(h.amountMinor) : 'Full Scope'}
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={STATUS_TONE[h.status] ?? 'neutral'}>{h.status}</Badge>
                          </td>
                          <td className="px-4 py-3">
                            {h.status === 'ACTIVE' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleReleaseHold(h.id)}
                                className="text-xs font-medium text-indigo-600 hover:underline"
                              >
                                Release
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'settlements' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-4">
                <input
                  type="text"
                  value={calcSellerId}
                  onChange={(e) => setCalcSellerId(e.target.value)}
                  placeholder="SellerProfile ID"
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCalculateSettlement}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
                >
                  Calculate Settlement
                </button>
                <input
                  type="text"
                  value={actionNote}
                  onChange={(e) => setActionNote(e.target.value)}
                  placeholder="Approval / rejection note"
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              {settlements.length === 0 ? (
                <EmptyState title="No settlement batches" description="Calculated vendor settlement batches will appear here." />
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
                        <th className="px-4 py-3">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {settlements.map((s) => (
                        <tr key={s.id}>
                          <td className="px-4 py-3 font-mono text-xs">{s.settlementRef}</td>
                          <td className="px-4 py-3">
                            <Badge tone={STATUS_TONE[s.status] ?? 'neutral'}>{s.status}</Badge>
                          </td>
                          <td className="px-4 py-3 text-right font-mono">
                            {formatKes(s.grossEligibleMinor)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono">
                            {formatKes(s.commissionDeductedMinor)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold">
                            {formatKes(s.netPayableMinor)}
                          </td>
                          <td className="px-4 py-3 text-xs">
                            {s.isSimulated ? 'SIMULATED' : 'LIVE'}
                          </td>
                          <td className="px-4 py-3 space-x-2">
                            <button
                              type="button"
                              onClick={async () => {
                                const detail = await getAdminSettlementDetailClient(s.id);
                                setSelectedSettlement(detail);
                              }}
                              className="text-xs font-medium text-indigo-600 hover:underline"
                            >
                              Details
                            </button>
                            {s.status === 'CALCULATED' && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleApproveSettlement(s.id)}
                                  className="text-xs font-medium text-emerald-700 hover:underline"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleRejectSettlement(s.id)}
                                  className="text-xs font-medium text-rose-700 hover:underline"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            {s.status === 'APPROVED' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleSimulatePayout(s.id)}
                                className="text-xs font-medium text-amber-700 hover:underline"
                              >
                                Simulate Payout
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {selectedSettlement && (
                <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
                  <h3 className="font-semibold text-slate-900">
                    Settlement {selectedSettlement.settlementRef} — {selectedSettlement.items.length} order(s)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Status: {selectedSettlement.status} | Simulated: {String(selectedSettlement.isSimulated)} | Live Payouts Enabled: {String(selectedSettlement.livePayoutsEnabled)}
                  </p>
                </div>
              )}
            </div>
          )}

          {tab === 'audit' && (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Entity</th>
                    <th className="px-4 py-3">Actor Role</th>
                    <th className="px-4 py-3">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-3 text-xs text-slate-500">{a.createdAt}</td>
                      <td className="px-4 py-3 font-mono text-xs">{a.action}</td>
                      <td className="px-4 py-3 text-xs">
                        {a.entityType}:{a.entityId}
                      </td>
                      <td className="px-4 py-3 text-xs">{a.actorRole}</td>
                      <td className="px-4 py-3 text-xs">{a.reason ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
