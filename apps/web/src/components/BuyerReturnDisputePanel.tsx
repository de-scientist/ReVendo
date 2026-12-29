'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  DisputeDetail,
  RefundDetail,
  ReturnEligibilityResponse,
  ReturnReason,
  ReturnRequestDetail,
  ReturnRequestedResolution,
} from '@revendo/contracts';
import { formatKes } from '../lib/format';
import {
  createBuyerReturnClient,
  dispatchBuyerReturnClient,
  fetchBuyerOrderDisputesClient,
  fetchBuyerOrderRefundsClient,
  fetchBuyerOrderReturnsClient,
  fetchBuyerReturnEligibilityClient,
  openBuyerDisputeClient,
  withdrawBuyerReturnClient,
} from '../lib/returns-api';
import { Badge, type BadgeTone } from './ui/StatusBadge';

const RETURN_REASONS: ReturnReason[] = [
  'WRONG_ITEM_RECEIVED',
  'ITEM_NOT_AS_DESCRIBED',
  'DAMAGED_ON_ARRIVAL',
  'DEFECTIVE_PRODUCT',
  'MISSING_COMPONENTS',
  'INCOMPLETE_ORDER',
  'DUPLICATE_ORDER',
  'BUYER_CHANGED_MIND',
  'DELIVERY_PROBLEM',
  'OTHER',
];

function statusTone(status: string): BadgeTone {
  switch (status) {
    case 'APPROVED':
    case 'SUCCEEDED':
    case 'RESOLVED':
    case 'INSPECTED':
    case 'CLOSED':
      return 'success';
    case 'REJECTED':
    case 'FAILED':
    case 'CANCELLED':
    case 'WITHDRAWN':
      return 'danger';
    case 'RECONCILIATION_REQUIRED':
    case 'ESCALATED':
    case 'INFO_REQUESTED':
      return 'warning';
    default:
      return 'info';
  }
}

export function BuyerReturnDisputePanel({ vendorOrderId }: { vendorOrderId: string }) {
  const [eligibility, setEligibility] = useState<ReturnEligibilityResponse | null>(null);
  const [returns, setReturns] = useState<ReturnRequestDetail[]>([]);
  const [refunds, setRefunds] = useState<RefundDetail[]>([]);
  const [disputes, setDisputes] = useState<DisputeDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [showReturnForm, setShowReturnForm] = useState(false);
  const [reason, setReason] = useState<ReturnReason>('DEFECTIVE_PRODUCT');
  const [resolution, setResolution] = useState<ReturnRequestedResolution>('FULL_REFUND');
  const [explanation, setExplanation] = useState('');
  const [selectedQuantities, setSelectedQuantities] = useState<Record<string, number>>({});

  const [showDisputeForm, setShowDisputeForm] = useState(false);
  const [disputeTitle, setDisputeTitle] = useState('');
  const [disputeDesc, setDisputeDesc] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [elig, rets, refs, dsps] = await Promise.all([
        fetchBuyerReturnEligibilityClient(vendorOrderId),
        fetchBuyerOrderReturnsClient(vendorOrderId),
        fetchBuyerOrderRefundsClient(vendorOrderId),
        fetchBuyerOrderDisputesClient(vendorOrderId),
      ]);
      setEligibility(elig);
      setReturns(rets);
      setRefunds(refs);
      setDisputes(dsps);
      const initial: Record<string, number> = {};
      for (const item of elig.items) {
        if (item.eligible && item.remainingEligibleQuantity > 0) {
          initial[item.orderItemId] = item.remainingEligibleQuantity;
        }
      }
      setSelectedQuantities(initial);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load returns & disputes.');
    } finally {
      setLoading(false);
    }
  }, [vendorOrderId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSubmitReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!eligibility) return;
    const items = Object.entries(selectedQuantities)
      .filter(([, qty]) => qty > 0)
      .map(([orderItemId, quantity]) => ({ orderItemId, quantity }));
    if (items.length === 0) {
      setError('Select at least one eligible item quantity to return.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await createBuyerReturnClient(vendorOrderId, {
        reason,
        explanation,
        requestedResolution: resolution,
        items,
      });
      setShowReturnForm(false);
      setExplanation('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit return request.');
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdraw(returnId: string) {
    setBusy(true);
    setError(null);
    try {
      await withdrawBuyerReturnClient(returnId, 'Withdrawn by buyer.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to withdraw return.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDispatch(returnId: string) {
    const tracking = window.prompt('Enter return shipment tracking reference:');
    if (!tracking || tracking.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      await dispatchBuyerReturnClient(returnId, { trackingReference: tracking.trim() });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update dispatch tracking.');
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenDispute(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await openBuyerDisputeClient(vendorOrderId, {
        category: 'RETURN_DISPUTE',
        title: disputeTitle,
        description: disputeDesc,
      });
      setShowDisputeForm(false);
      setDisputeTitle('');
      setDisputeDesc('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open dispute.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
        Loading return eligibility, refunds &amp; disputes…
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-4 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">
            Returns, Refunds &amp; Disputes
          </h4>
          <p className="text-xs text-slate-600">
            Return requests require vendor/admin review. Real-money refund execution is disabled in Phase 6.7.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {eligibility?.hasEligibleItems && (
            <button
              type="button"
              onClick={() => setShowReturnForm((v) => !v)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              {showReturnForm ? 'Cancel Return' : 'Request Return'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowDisputeForm((v) => !v)}
            className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
          >
            {showDisputeForm ? 'Cancel Dispute' : 'Open Dispute'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {showReturnForm && eligibility && (
        <form onSubmit={handleSubmitReturn} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-slate-700">
              Reason
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value as ReturnReason)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                {RETURN_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r.replaceAll('_', ' ')}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Requested Resolution
              <select
                value={resolution}
                onChange={(e) => setResolution(e.target.value as ReturnRequestedResolution)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="FULL_REFUND">Full Refund</option>
                <option value="PARTIAL_REFUND">Partial Refund</option>
                <option value="REPLACEMENT_REVIEW">Replacement Review</option>
                <option value="REPAIR_REVIEW">Repair Review</option>
              </select>
            </label>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-700">Items to Return</p>
            {eligibility.items.map((item) => (
              <div
                key={item.orderItemId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white p-2 text-xs"
              >
                <div>
                  <span className="font-medium text-slate-900">{item.productName}</span>
                  <span className="ml-2 text-slate-500">
                    (Eligible: {item.remainingEligibleQuantity} / {item.purchasedQuantity})
                  </span>
                </div>
                {item.eligible && item.remainingEligibleQuantity > 0 ? (
                  <input
                    type="number"
                    min={0}
                    max={item.remainingEligibleQuantity}
                    value={selectedQuantities[item.orderItemId] ?? 0}
                    onChange={(e) =>
                      setSelectedQuantities((prev) => ({
                        ...prev,
                        [item.orderItemId]: Number(e.target.value),
                      }))
                    }
                    className="w-20 rounded border border-slate-300 px-2 py-1 text-xs"
                  />
                ) : (
                  <span className="text-slate-500">{item.reasons[0] ?? 'Ineligible'}</span>
                )}
              </div>
            ))}
          </div>

          <label className="block text-xs font-medium text-slate-700">
            Explanation (min 10 characters)
            <textarea
              required
              minLength={10}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              rows={3}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white p-2 text-xs"
              placeholder="Describe the issue with the received item(s)..."
            />
          </label>

          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {busy ? 'Submitting…' : 'Submit Return Request'}
          </button>
        </form>
      )}

      {showDisputeForm && (
        <form onSubmit={handleOpenDispute} className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
          <label className="block text-xs font-medium text-slate-700">
            Dispute Title
            <input
              type="text"
              required
              minLength={5}
              value={disputeTitle}
              onChange={(e) => setDisputeTitle(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              placeholder="Short summary of the dispute"
            />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Description
            <textarea
              required
              minLength={10}
              value={disputeDesc}
              onChange={(e) => setDisputeDesc(e.target.value)}
              rows={3}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white p-2 text-xs"
              placeholder="Provide details for administrator review..."
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-amber-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-amber-800 disabled:opacity-50"
          >
            {busy ? 'Opening…' : 'Submit Dispute'}
          </button>
        </form>
      )}

      {returns.length > 0 && (
        <div className="space-y-2">
          <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Return Requests ({returns.length})
          </h5>
          {returns.map((ret) => (
            <div key={ret.id} className="rounded-lg border border-slate-200 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">{ret.returnNumber}</span>
                <Badge tone={statusTone(ret.status)}>{ret.status}</Badge>
              </div>
              <p className="mt-1 text-slate-600">
                Reason: {ret.reason.replaceAll('_', ' ')} · {ret.explanation}
              </p>
              {ret.vendorDecisionNote && (
                <p className="mt-1 text-slate-700">Vendor note: {ret.vendorDecisionNote}</p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                {(ret.status === 'SUBMITTED' ||
                  ret.status === 'UNDER_REVIEW' ||
                  ret.status === 'INFO_REQUESTED') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleWithdraw(ret.id)}
                    className="rounded border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                  >
                    Withdraw
                  </button>
                )}
                {(ret.status === 'APPROVED' || ret.status === 'AWAITING_DISPATCH') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDispatch(ret.id)}
                    className="rounded bg-slate-900 px-2.5 py-1 text-xs text-white hover:bg-slate-800"
                  >
                    Add Return Tracking
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {refunds.length > 0 && (
        <div className="space-y-2">
          <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Refunds ({refunds.length})
          </h5>
          {refunds.map((ref) => (
            <div key={ref.id} className="rounded-lg border border-slate-200 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  {ref.refundNumber} · {formatKes(ref.totalAmountMinor)}
                </span>
                <Badge tone={statusTone(ref.status)}>{ref.status}</Badge>
              </div>
              <p className="mt-1 text-slate-600">
                {ref.reason} · Live execution disabled: {!ref.liveExecutionEnabled ? 'Simulation / Pending Policy' : 'Enabled'}
              </p>
            </div>
          ))}
        </div>
      )}

      {disputes.length > 0 && (
        <div className="space-y-2">
          <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Disputes ({disputes.length})
          </h5>
          {disputes.map((dsp) => (
            <div key={dsp.id} className="rounded-lg border border-slate-200 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  {dsp.disputeNumber} · {dsp.title}
                </span>
                <Badge tone={statusTone(dsp.status)}>{dsp.status}</Badge>
              </div>
              <p className="mt-1 text-slate-600">{dsp.description}</p>
              {dsp.resolution && (
                <p className="mt-1 font-medium text-slate-800">
                  Resolution: {dsp.resolution.outcome} — {dsp.resolution.rationale}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
