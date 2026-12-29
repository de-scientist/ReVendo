'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  DisputeDetail,
  RefundDetail,
  ReturnRequestDetail,
} from '@revendo/contracts';
import { formatKes } from '../lib/format';
import {
  approveAdminRefundClient,
  authorizeAdminRefundClient,
  authorizeAdminRestockClient,
  escalateAdminDisputeClient,
  fetchAdminDisputesClient,
  fetchAdminRefundsClient,
  fetchAdminReturnsClient,
  resolveAdminDisputeClient,
  resolveAdminReturnClient,
  simulateAdminRefundExecutionClient,
} from '../lib/returns-api';
import { ErrorState, LoadingState } from './ui/States';
import { Badge, type BadgeTone } from './ui/StatusBadge';

function tone(status: string): BadgeTone {
  switch (status) {
    case 'APPROVED':
    case 'AUTHORIZED':
    case 'SUCCEEDED':
    case 'RESOLVED':
    case 'INSPECTED':
      return 'success';
    case 'REJECTED':
    case 'FAILED':
      return 'danger';
    case 'RECONCILIATION_REQUIRED':
    case 'ESCALATED':
      return 'warning';
    default:
      return 'info';
  }
}

export function AdminReturnsDisputesView() {
  const [tab, setTab] = useState<'returns' | 'refunds' | 'disputes'>('returns');
  const [returns, setReturns] = useState<ReturnRequestDetail[]>([]);
  const [refunds, setRefunds] = useState<RefundDetail[]>([]);
  const [disputes, setDisputes] = useState<DisputeDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [retRes, refRes, dspRes] = await Promise.all([
        fetchAdminReturnsClient(1, 50),
        fetchAdminRefundsClient(1, 50),
        fetchAdminDisputesClient(1, 50),
      ]);
      setReturns(retRes.data);
      setRefunds(refRes.data);
      setDisputes(dspRes.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load oversight data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function runAction(id: string, fn: () => Promise<unknown>) {
    setBusyId(id);
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin action failed.');
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <LoadingState label="Loading returns, refunds & disputes oversight…" />;
  if (error && returns.length === 0 && refunds.length === 0 && disputes.length === 0) {
    return <ErrorState title="Could not load oversight data" message={error} />;
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
        <strong>Financial &amp; Inventory Safety Boundary:</strong> Real-money refund execution is
        strictly disabled in Phase 6.7 (simulation mode only). Physical inventory restocking
        requires explicit admin authorization on <code>APPROVED_FOR_RESTOCK</code> items.
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="flex gap-2 border-b border-slate-200 pb-2">
        {(['returns', 'refunds', 'disputes'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize ${
              tab === t
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t} ({t === 'returns' ? returns.length : t === 'refunds' ? refunds.length : disputes.length})
          </button>
        ))}
      </div>

      {tab === 'returns' && (
        <div className="space-y-4">
          {returns.map((ret) => (
            <div key={ret.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">
                  {ret.returnNumber} · {ret.shopName}
                </span>
                <Badge tone={tone(ret.status)}>{ret.status}</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-600">{ret.explanation}</p>
              <div className="mt-3 space-y-2 text-xs">
                {ret.items.map((item) => {
                  const restockable = Math.max(0, item.acceptedQuantity - item.restockedQuantity);
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 p-2"
                    >
                      <span>
                        {item.productName} · Outcome: {item.inspectionOutcome ?? 'PENDING'} ·
                        Restocked: {item.restockedQuantity}/{item.acceptedQuantity}
                      </span>
                      {item.inspectionOutcome === 'APPROVED_FOR_RESTOCK' && restockable > 0 && (
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() =>
                            runAction(item.id, () =>
                              authorizeAdminRestockClient(item.id, {
                                quantity: restockable,
                                authorizationNote: 'Admin authorized restock after inspection.',
                                idempotencyKey: `restock-${item.id}-${item.restockedQuantity + restockable}`,
                              }),
                            )
                          }
                          className="rounded bg-indigo-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-800"
                        >
                          Authorize Restock (+{restockable})
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              {(ret.status === 'SUBMITTED' ||
                ret.status === 'UNDER_REVIEW' ||
                ret.status === 'INFO_REQUESTED') && (
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    disabled={busyId === ret.id}
                    onClick={() =>
                      runAction(ret.id, () =>
                        resolveAdminReturnClient(ret.id, {
                          decision: 'APPROVE',
                          explanation: 'Approved by admin after policy review.',
                        }),
                      )
                    }
                    className="rounded bg-emerald-700 px-3 py-1 text-xs font-medium text-white"
                  >
                    Admin Approve
                  </button>
                  <button
                    type="button"
                    disabled={busyId === ret.id}
                    onClick={() =>
                      runAction(ret.id, () =>
                        resolveAdminReturnClient(ret.id, {
                          decision: 'REJECT',
                          explanation: 'Rejected by admin after policy review.',
                        }),
                      )
                    }
                    className="rounded border border-red-300 px-3 py-1 text-xs font-medium text-red-700"
                  >
                    Admin Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'refunds' && (
        <div className="space-y-4">
          {refunds.map((ref) => (
            <div key={ref.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">
                  {ref.refundNumber} · {formatKes(ref.totalAmountMinor)}
                </span>
                <Badge tone={tone(ref.status)}>{ref.status}</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Commission: {ref.commissionTreatment} · Live Execution:{' '}
                {ref.liveExecutionEnabled ? 'ENABLED' : 'DISABLED (Simulation Only)'}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {(ref.status === 'REQUESTED' || ref.status === 'UNDER_REVIEW') && (
                  <button
                    type="button"
                    disabled={busyId === ref.id}
                    onClick={() =>
                      runAction(ref.id, () =>
                        approveAdminRefundClient(ref.id, 'Approved by admin.'),
                      )
                    }
                    className="rounded bg-emerald-700 px-3 py-1 text-xs font-medium text-white"
                  >
                    Approve Refund
                  </button>
                )}
                {ref.status === 'APPROVED' && (
                  <button
                    type="button"
                    disabled={busyId === ref.id}
                    onClick={() =>
                      runAction(ref.id, () =>
                        authorizeAdminRefundClient(ref.id, {
                          authorizationReason: 'Admin scoped refund authorization.',
                          idempotencyKey: `auth-${ref.id}-v1`,
                        }),
                      )
                    }
                    className="rounded bg-slate-900 px-3 py-1 text-xs font-medium text-white"
                  >
                    Authorize Refund
                  </button>
                )}
                {ref.status === 'AUTHORIZED' && (
                  <button
                    type="button"
                    disabled={busyId === ref.id}
                    onClick={() =>
                      runAction(ref.id, () =>
                        simulateAdminRefundExecutionClient(ref.id, 'SUCCEED'),
                      )
                    }
                    className="rounded bg-indigo-700 px-3 py-1 text-xs font-medium text-white"
                  >
                    Run Simulation Execution
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'disputes' && (
        <div className="space-y-4">
          {disputes.map((dsp) => (
            <div key={dsp.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">
                  {dsp.disputeNumber} · {dsp.title}
                </span>
                <Badge tone={tone(dsp.status)}>{dsp.status}</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-600">{dsp.description}</p>
              {dsp.status !== 'RESOLVED' && dsp.status !== 'CLOSED' && (
                <div className="mt-3 flex gap-2">
                  {dsp.status !== 'ESCALATED' && (
                    <button
                      type="button"
                      disabled={busyId === dsp.id}
                      onClick={() =>
                        runAction(dsp.id, () =>
                          escalateAdminDisputeClient(dsp.id, 'Escalated for senior review.'),
                        )
                      }
                      className="rounded border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-900"
                    >
                      Escalate
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === dsp.id}
                    onClick={() =>
                      runAction(dsp.id, () =>
                        resolveAdminDisputeClient(dsp.id, {
                          outcome: 'FAVOR_BUYER_FULL_REFUND_ELIGIBLE',
                          rationale: 'Evidence supports buyer claim; eligible for refund review.',
                          financialConsequence: 'Eligible for separate refund authorization.',
                          returnConsequence: 'Return closed.',
                          inventoryConsequence: 'No automatic restock.',
                        }),
                      )
                    }
                    className="rounded bg-slate-900 px-3 py-1 text-xs font-medium text-white"
                  >
                    Resolve Dispute
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
