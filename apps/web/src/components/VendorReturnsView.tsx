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
  submitVendorDisputeEvidenceClient,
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
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Inline return action forms (replaces window.prompt)
  const [activeReturnForm, setActiveReturnForm] = useState<{
    returnId: string;
    mode: 'INFO' | 'REJECT';
  } | null>(null);
  const [returnNoteInput, setReturnNoteInput] = useState('');

  // Inline dispute evidence form
  const [activeDisputeId, setActiveDisputeId] = useState<string | null>(null);
  const [evidenceType, setEvidenceType] = useState('DOCUMENT');
  const [evidenceRef, setEvidenceRef] = useState('');
  const [evidenceDesc, setEvidenceDesc] = useState('');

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

  async function runAction(id: string, fn: () => Promise<unknown>, successMsg?: string) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (successMsg) setNotice(successMsg);
      setActiveReturnForm(null);
      setReturnNoteInput('');
      setActiveDisputeId(null);
      setEvidenceRef('');
      setEvidenceDesc('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <LoadingState label="Loading vendor returns & disputes…" />;
  if (error && returns.length === 0 && disputes.length === 0) {
    return <ErrorState title="Could not load vendor returns" message={error} />;
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Returns &amp; Disputes</h1>
        <p className="text-sm text-slate-600">
          Review buyer return requests, record physical receipt, submit inspection outcomes, and
          provide dispute evidence. Physical inventory is never restocked automatically on receipt or
          inspection; refunds remain backend- and admin-controlled.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">Return Requests ({returns.length})</h2>
        {returns.length === 0 ? (
          <EmptyState
            title="No return requests"
            description="Buyers have not submitted any return requests for your shop yet."
          />
        ) : (
          <div className="space-y-4">
            {returns.map((ret) => {
              const isFormOpen = activeReturnForm?.returnId === ret.id;
              return (
                <article
                  key={ret.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-slate-900">{ret.returnNumber}</span>
                      <span className="ml-2 text-xs text-slate-500">
                        Reason: {ret.reason.replaceAll('_', ' ')} · Order {ret.vendorOrderId}
                      </span>
                    </div>
                    <Badge tone={tone(ret.status)}>{ret.status}</Badge>
                  </div>
                  <p className="mt-2 text-sm text-slate-700">{ret.explanation}</p>
                  <div className="mt-3 space-y-1 text-xs text-slate-600">
                    {ret.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap justify-between border-t border-slate-100 pt-1"
                      >
                        <span>
                          {item.productName} (<code>{item.vendorSku}</code>)
                        </span>
                        <span>
                          Req: {item.requestedQuantity} · Auth: {item.authorizedQuantity} · Rec:{' '}
                          {item.receivedQuantity} · Insp: {item.inspectedQuantity}
                          {item.inspectionOutcome ? ` (${item.inspectionOutcome})` : ''}
                        </span>
                      </div>
                    ))}
                  </div>

                  {ret.events && ret.events.length > 0 && (
                    <details className="mt-3 text-xs text-slate-600">
                      <summary className="cursor-pointer font-medium text-slate-700">
                        Event history ({ret.events.length})
                      </summary>
                      <ul className="mt-1 list-disc space-y-1 pl-5">
                        {ret.events.map((ev) => (
                          <li key={ev.id}>
                            <strong>{ev.action}</strong>
                            {ev.note ? ` — ${ev.note}` : ''} (
                            {new Date(ev.createdAt).toLocaleString('en-KE')})
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}

                  <div className="mt-4 flex flex-wrap gap-2">
                    {(ret.status === 'SUBMITTED' ||
                      ret.status === 'UNDER_REVIEW' ||
                      ret.status === 'INFO_REQUESTED') && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === ret.id}
                          onClick={() =>
                            void runAction(
                              ret.id,
                              () =>
                                approveVendorReturnClient(ret.id, { note: 'Approved by vendor.' }),
                              `Return ${ret.returnNumber} approved.`,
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
                            setActiveReturnForm({ returnId: ret.id, mode: 'INFO' });
                            setReturnNoteInput('');
                          }}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Request Info
                        </button>
                        <button
                          type="button"
                          disabled={busyId === ret.id}
                          onClick={() => {
                            setActiveReturnForm({ returnId: ret.id, mode: 'REJECT' });
                            setReturnNoteInput('');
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
                          void runAction(
                            ret.id,
                            () =>
                              receiveVendorReturnClient(
                                ret.id,
                                ret.items.map((i) => ({
                                  returnItemId: i.id,
                                  receivedQuantity: i.authorizedQuantity,
                                })),
                              ),
                            `Confirmed physical receipt for ${ret.returnNumber}.`,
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
                          void runAction(
                            ret.id,
                            () =>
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
                            `Submitted inspection for ${ret.returnNumber}.`,
                          )
                        }
                        className="rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-800"
                      >
                        Submit Inspection (Approved for Restock Review)
                      </button>
                    )}
                  </div>

                  {isFormOpen && (
                    <form
                      className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = returnNoteInput.trim();
                        if (trimmed.length < 5) {
                          setError('Please enter at least 5 characters.');
                          return;
                        }
                        if (activeReturnForm.mode === 'INFO') {
                          void runAction(
                            ret.id,
                            () => requestVendorReturnInfoClient(ret.id, trimmed),
                            `Requested additional information for ${ret.returnNumber}.`,
                          );
                        } else {
                          void runAction(
                            ret.id,
                            () => rejectVendorReturnClient(ret.id, trimmed),
                            `Rejected return ${ret.returnNumber}.`,
                          );
                        }
                      }}
                    >
                      <label
                        htmlFor={`ret-note-${ret.id}`}
                        className="block text-xs font-medium text-slate-700"
                      >
                        {activeReturnForm.mode === 'INFO'
                          ? 'Information requested from buyer (min 5 characters)'
                          : 'Reason for rejecting return (min 5 characters)'}
                      </label>
                      <textarea
                        id={`ret-note-${ret.id}`}
                        rows={2}
                        className="w-full rounded-md border border-slate-300 p-2 text-sm"
                        value={returnNoteInput}
                        onChange={(e) => setReturnNoteInput(e.target.value)}
                        required
                        minLength={5}
                      />
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={busyId === ret.id}
                          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
                        >
                          {activeReturnForm.mode === 'INFO' ? 'Send Request' : 'Confirm Rejection'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveReturnForm(null)}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-3 pt-4">
        <h2 className="text-lg font-semibold text-slate-900">Disputes ({disputes.length})</h2>
        {disputes.length === 0 ? (
          <EmptyState
            title="No disputes"
            description="No buyer or fulfillment disputes are open against your shop."
          />
        ) : (
          <div className="space-y-3">
            {disputes.map((dsp) => (
              <article
                key={dsp.id}
                className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-slate-900">
                      {dsp.disputeNumber} · {dsp.title}
                    </span>
                    <span className="ml-2 text-xs text-slate-500">
                      Category: {dsp.category.replaceAll('_', ' ')} · Order {dsp.vendorOrderId}
                    </span>
                  </div>
                  <Badge tone={tone(dsp.status)}>{dsp.status}</Badge>
                </div>
                <p className="mt-2 text-xs text-slate-700">{dsp.description}</p>

                {dsp.evidence && dsp.evidence.length > 0 && (
                  <div className="mt-2 text-xs text-slate-600">
                    <strong>Evidence ({dsp.evidence.length}):</strong>{' '}
                    {dsp.evidence.map((ev) => `${ev.evidenceType}: ${ev.fileReference}`).join(' · ')}
                  </div>
                )}

                <div className="mt-3">
                  <button
                    type="button"
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    onClick={() => {
                      setActiveDisputeId(activeDisputeId === dsp.id ? null : dsp.id);
                      setEvidenceRef('');
                      setEvidenceDesc('');
                    }}
                  >
                    {activeDisputeId === dsp.id ? 'Close Evidence Form' : 'Submit Vendor Evidence'}
                  </button>
                </div>

                {activeDisputeId === dsp.id && (
                  <form
                    className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (evidenceRef.trim().length < 3) {
                        setError('Provide a valid file or reference ID.');
                        return;
                      }
                      void runAction(
                        dsp.id,
                        () =>
                          submitVendorDisputeEvidenceClient(dsp.id, {
                            evidenceType,
                            fileReference: evidenceRef.trim(),
                            description: evidenceDesc.trim() || undefined,
                          }),
                        `Submitted evidence for dispute ${dsp.disputeNumber}.`,
                      );
                    }}
                  >
                    <div className="grid gap-2 sm:grid-cols-2">
                      <select
                        className="rounded-md border border-slate-300 p-2 text-xs"
                        value={evidenceType}
                        onChange={(e) => setEvidenceType(e.target.value)}
                      >
                        <option value="DOCUMENT">Document / Waybill</option>
                        <option value="PHOTO">Photo</option>
                        <option value="RECEIPT">Receipt / Proof</option>
                        <option value="OTHER">Other</option>
                      </select>
                      <input
                        type="text"
                        className="rounded-md border border-slate-300 p-2 text-xs"
                        placeholder="Evidence reference or media ID (e.g. WAYBILL-2026-01)"
                        value={evidenceRef}
                        onChange={(e) => setEvidenceRef(e.target.value)}
                        required
                      />
                    </div>
                    <textarea
                      rows={2}
                      className="w-full rounded-md border border-slate-300 p-2 text-xs"
                      placeholder="Brief explanation of this evidence (optional)"
                      value={evidenceDesc}
                      onChange={(e) => setEvidenceDesc(e.target.value)}
                    />
                    <button
                      type="submit"
                      disabled={busyId === dsp.id}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
                    >
                      Submit Evidence
                    </button>
                  </form>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
