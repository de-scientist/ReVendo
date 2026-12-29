'use client';

import { useCallback, useEffect, useState } from 'react';
import type { DisputeDetail, ReturnRequestDetail } from '@revendo/contracts';
import {
  approveVendorReturnClient,
  fetchVendorDisputesClient,
  fetchVendorReturnsClient,
  inspectVendorReturnClient,
  receiveVendorReturnClient,
  rejectVendorReturnClient,
  requestVendorReturnInfoClient,
} from '../lib/returns-api';
import { EmptyState, ErrorState, LoadingState } from './ui/States';
import { Badge, type BadgeTone } from './ui/StatusBadge';

function tone(status: string): BadgeTone {
  switch (status) {
    case 'APPROVED':
    case 'INSPECTED':
    case 'RESOLVED':
      return 'success';
    case 'REJECTED':
      return 'danger';
    case 'INFO_REQUESTED':
    case 'ESCALATED':
      return 'warning';
    default:
      return 'info';
  }
}

export function VendorReturnsView() {
  const [returns, setReturns] = useState<ReturnRequestDetail[]>([]);
  const [disputes, setDisputes] = useState<DisputeDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [retRes, dspRes] = await Promise.all([
        fetchVendorReturnsClient(1, 50),
        fetchVendorDisputesClient(1, 50),
      ]);
      setReturns(retRes.data);
      setDisputes(dspRes.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load vendor returns.');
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
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <LoadingState label="Loading vendor returns & disputes…" />;
  if (error && returns.length === 0) {
    return <ErrorState title="Could not load vendor returns" message={error} />;
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Return Requests</h2>
        <p className="text-sm text-slate-600">
          Review buyer return requests, record physical receipt, and submit inspection outcomes.
          Physical inventory is never restocked automatically on receipt or inspection.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {returns.length === 0 ? (
        <EmptyState
          title="No return requests"
          description="Buyers have not submitted any return requests for your shop yet."
        />
      ) : (
        <div className="space-y-4">
          {returns.map((ret) => (
            <div key={ret.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-slate-900">{ret.returnNumber}</span>
                  <span className="ml-2 text-xs text-slate-500">
                    Reason: {ret.reason.replaceAll('_', ' ')}
                  </span>
                </div>
                <Badge tone={tone(ret.status)}>{ret.status}</Badge>
              </div>
              <p className="mt-2 text-sm text-slate-700">{ret.explanation}</p>
              <div className="mt-3 space-y-1 text-xs text-slate-600">
                {ret.items.map((item) => (
                  <div key={item.id} className="flex flex-wrap justify-between border-t border-slate-100 pt-1">
                    <span>
                      {item.productName} ({item.vendorSku})
                    </span>
                    <span>
                      Req: {item.requestedQuantity} · Auth: {item.authorizedQuantity} · Rec:{' '}
                      {item.receivedQuantity} · Insp: {item.inspectedQuantity}
                      {item.inspectionOutcome ? ` (${item.inspectionOutcome})` : ''}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {(ret.status === 'SUBMITTED' ||
                  ret.status === 'UNDER_REVIEW' ||
                  ret.status === 'INFO_REQUESTED') && (
                  <>
                    <button
                      type="button"
                      disabled={busyId === ret.id}
                      onClick={() =>
                        runAction(ret.id, () =>
                          approveVendorReturnClient(ret.id, { note: 'Approved by vendor.' }),
                        )
                      }
                      className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      Approve Return
                    </button>
                    <button
                      type="button"
                      disabled={busyId === ret.id}
                      onClick={() => {
                        const note = window.prompt('Information requested from buyer:');
                        if (note && note.trim().length >= 5) {
                          void runAction(ret.id, () =>
                            requestVendorReturnInfoClient(ret.id, note.trim()),
                          );
                        }
                      }}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Request Info
                    </button>
                    <button
                      type="button"
                      disabled={busyId === ret.id}
                      onClick={() => {
                        const reason = window.prompt('Reason for rejecting return:');
                        if (reason && reason.trim().length >= 5) {
                          void runAction(ret.id, () =>
                            rejectVendorReturnClient(ret.id, reason.trim()),
                          );
                        }
                      }}
                      className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                    >
                      Reject
                    </button>
                  </>
                )}
                {(ret.status === 'APPROVED' ||
                  ret.status === 'AWAITING_DISPATCH' ||
                  ret.status === 'IN_TRANSIT') && (
                  <button
                    type="button"
                    disabled={busyId === ret.id}
                    onClick={() =>
                      runAction(ret.id, () =>
                        receiveVendorReturnClient(
                          ret.id,
                          ret.items.map((i) => ({
                            returnItemId: i.id,
                            receivedQuantity: i.authorizedQuantity,
                          })),
                        ),
                      )
                    }
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    Confirm Physical Receipt
                  </button>
                )}
                {(ret.status === 'RECEIVED' || ret.status === 'INSPECTION_PENDING') && (
                  <button
                    type="button"
                    disabled={busyId === ret.id}
                    onClick={() =>
                      runAction(ret.id, () =>
                        inspectVendorReturnClient(
                          ret.id,
                          ret.items.map((i) => ({
                            returnItemId: i.id,
                            inspectedQuantity: i.receivedQuantity,
                            acceptedQuantity: i.receivedQuantity,
                            rejectedQuantity: 0,
                            inspectionOutcome: 'APPROVED_FOR_RESTOCK',
                            inspectionNote: 'Inspected and verified by vendor.',
                          })),
                        ),
                      )
                    }
                    className="rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-800"
                  >
                    Submit Inspection (Approved for Restock Review)
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="pt-4">
        <h3 className="text-base font-semibold text-slate-900">Disputes ({disputes.length})</h3>
        {disputes.length === 0 ? (
          <p className="mt-1 text-sm text-slate-600">No disputes for your shop.</p>
        ) : (
          <div className="mt-3 space-y-3">
            {disputes.map((dsp) => (
              <div key={dsp.id} className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">
                    {dsp.disputeNumber} · {dsp.title}
                  </span>
                  <Badge tone={tone(dsp.status)}>{dsp.status}</Badge>
                </div>
                <p className="mt-1 text-xs text-slate-600">{dsp.description}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
