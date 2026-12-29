'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  AdminPaymentDetailResponse,
  AdminPaymentIntentListItem,
  AdminReconciliationRecord,
} from '@revendo/contracts';
import { AlertBanner, EmptyState, LoadingState } from '../../../src/components/ui/States';
import { Badge, type BadgeTone } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError } from '../../../src/lib/browser-api';
import { formatKes } from '../../../src/lib/format';
import {
  getAdminPaymentDetailClient,
  listAdminPaymentsClient,
  listAdminReconciliationsClient,
  queryPaymentAttemptAdminClient,
  resolveAdminReconciliationClient,
  verifyBankTransferAdminClient,
} from '../../../src/lib/payments-api';

const STATUS_TONE: Record<string, BadgeTone> = {
  SUCCEEDED: 'success',
  RESOLVED: 'success',
  PENDING: 'info',
  IN_REVIEW: 'info',
  AWAITING_PROVIDER: 'info',
  OPEN: 'warning',
  REQUIRES_RECONCILIATION: 'warning',
  UNKNOWN: 'warning',
  FAILED: 'danger',
  REVERSED: 'danger',
};

export default function AdminPaymentsPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [intents, setIntents] = useState<AdminPaymentIntentListItem[]>([]);
  const [reconciliations, setReconciliations] = useState<AdminReconciliationRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedDetail, setSelectedDetail] = useState<AdminPaymentDetailResponse | null>(null);
  const [bankRef, setBankRef] = useState('');
  const [bankAmount, setBankAmount] = useState('');
  const [bankReason, setBankReason] = useState('');
  const [reconNote, setReconNote] = useState('');
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [payRes, reconRes] = await Promise.all([
        listAdminPaymentsClient(1, 25, statusFilter || undefined),
        listAdminReconciliationsClient(1, 25),
      ]);
      setIntents(payRes.data);
      setReconciliations(reconRes.data);
    } catch (err) {
      setError(
        err instanceof BrowserApiError
          ? err.message
          : 'Unable to load payment operations data.',
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const inspectIntent = async (paymentIntentId: string) => {
    setError(null);
    setNotice(null);
    try {
      const detail = await getAdminPaymentDetailClient(paymentIntentId);
      setSelectedDetail(detail);
      setBankAmount(detail.intent.amountMinor);
    } catch (err) {
      setError(
        err instanceof BrowserApiError ? err.message : 'Unable to load payment detail.',
      );
    }
  };

  const handleVerifyBank = async (attemptId: string, decision: 'VERIFY' | 'REJECT') => {
    if (!bankRef.trim() || !bankReason.trim()) {
      setError('Bank reference and verification reason are required.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await verifyBankTransferAdminClient(attemptId, {
        decision,
        bankReference: bankRef.trim(),
        verifiedAmountMinor: bankAmount.trim() || '1',
        currency: 'KES',
        reason: bankReason.trim(),
      });
      setNotice(`Bank verification result: ${res.outcome} (${res.reason})`);
      if (selectedDetail) {
        await inspectIntent(selectedDetail.intent.id);
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Bank verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleQueryAttempt = async (attemptId: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await queryPaymentAttemptAdminClient(attemptId);
      setNotice(`Provider status query: ${res.status} — ${res.summary}`);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Status query failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveRecon = async (recordId: string) => {
    if (reconNote.trim().length < 5) {
      setError('Provide a resolution note of at least 5 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await resolveAdminReconciliationClient(recordId, {
        status: 'RESOLVED',
        resolutionNote: reconNote.trim(),
      });
      setReconNote('');
      setNotice(`Reconciliation record ${recordId} marked RESOLVED.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to resolve record.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: '20px' }}>
      <div className="page-title-row">
        <div>
          <h1>Payment Operations &amp; Reconciliation</h1>
          <p>
            Review PaymentIntents, sanitized provider events, unmatched Paybill intake, and
            manual bank transfer verifications.
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => void loadAll()}>
          Refresh
        </button>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}
      {notice && <AlertBanner tone="info" message={notice} />}

      <section className="panel" style={{ display: 'grid', gap: '12px' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '1.08rem' }}>Payment Intents</h2>
          <select
            aria-label="Filter payment intents by status"
            className="form-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{ maxWidth: '240px' }}
          >
            <option value="">All Statuses</option>
            <option value="PENDING">PENDING</option>
            <option value="SUCCEEDED">SUCCEEDED</option>
            <option value="FAILED">FAILED</option>
            <option value="REQUIRES_RECONCILIATION">REQUIRES_RECONCILIATION</option>
            <option value="REVERSED">REVERSED</option>
          </select>
        </div>

        {loading ? (
          <LoadingState label="Loading payments..." />
        ) : intents.length === 0 ? (
          <EmptyState title="No payment intents" description="No payment intents match this filter." />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border, #e2e8f0)' }}>
                  <th style={{ padding: '8px' }}>Intent</th>
                  <th style={{ padding: '8px' }}>Order</th>
                  <th style={{ padding: '8px' }}>Buyer</th>
                  <th style={{ padding: '8px' }}>Env / Method</th>
                  <th style={{ padding: '8px' }}>Amount</th>
                  <th style={{ padding: '8px' }}>Status</th>
                  <th style={{ padding: '8px' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {intents.map((item) => (
                  <tr
                    key={item.intent.id}
                    style={{ borderBottom: '1px solid var(--border, #e2e8f0)' }}
                  >
                    <td style={{ padding: '8px' }}>{item.intent.intentNumber}</td>
                    <td style={{ padding: '8px' }}>{item.orderNumber}</td>
                    <td style={{ padding: '8px' }}>{item.buyerEmail}</td>
                    <td style={{ padding: '8px' }}>
                      {item.intent.environment} / {item.intent.selectedMethod}
                    </td>
                    <td style={{ padding: '8px' }}>{formatKes(item.intent.amountMinor)}</td>
                    <td style={{ padding: '8px' }}>
                      <Badge tone={STATUS_TONE[item.intent.status] ?? 'neutral'}>
                        {item.intent.status}
                      </Badge>
                    </td>
                    <td style={{ padding: '8px' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void inspectIntent(item.intent.id)}
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedDetail && (
        <section className="panel" style={{ display: 'grid', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ margin: 0, fontSize: '1.08rem' }}>
              Intent Detail: {selectedDetail.intent.intentNumber} ({selectedDetail.orderNumber})
            </h2>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setSelectedDetail(null)}
            >
              Close
            </button>
          </div>

          <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--muted)' }}>
            Order Status: {selectedDetail.orderStatus} · Payment Status:{' '}
            {selectedDetail.paymentStatus} · Reference Code:{' '}
            <strong>{selectedDetail.intent.referenceCode}</strong>
          </p>

          <h3 style={{ margin: '6px 0 0', fontSize: '0.95rem' }}>Attempts</h3>
          {selectedDetail.attempts.map((att) => (
            <div
              key={att.id}
              style={{
                padding: '10px',
                border: '1px solid var(--border, #e2e8f0)',
                borderRadius: '8px',
                display: 'grid',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <strong>
                  {att.attemptNumber} ({att.paymentMethod})
                </strong>
                <Badge tone={STATUS_TONE[att.status] ?? 'neutral'}>{att.status}</Badge>
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
                Merchant Ref: {att.merchantReference} · Provider Ref:{' '}
                {att.providerTransactionRef ?? att.providerRequestId ?? 'None'}
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy}
                  onClick={() => void handleQueryAttempt(att.id)}
                >
                  Query Provider Status
                </button>
              </div>
              {att.paymentMethod === 'BANK_TRANSFER' && att.status !== 'SUCCEEDED' && (
                <div
                  style={{
                    display: 'grid',
                    gap: '8px',
                    paddingTop: '8px',
                    borderTop: '1px dashed var(--border, #e2e8f0)',
                  }}
                >
                  <strong>Manual Bank Transfer Verification</strong>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Verified Bank Statement Reference"
                    value={bankRef}
                    onChange={(e) => setBankRef(e.target.value)}
                  />
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Verified Amount (minor units, e.g. 500000)"
                    value={bankAmount}
                    onChange={(e) => setBankAmount(e.target.value)}
                  />
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Verification / Rejection Reason"
                    value={bankReason}
                    onChange={(e) => setBankReason(e.target.value)}
                  />
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy}
                      onClick={() => void handleVerifyBank(att.id, 'VERIFY')}
                    >
                      Verify Bank Credit
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={busy}
                      onClick={() => void handleVerifyBank(att.id, 'REJECT')}
                    >
                      Reject Transfer
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      <section className="panel" style={{ display: 'grid', gap: '12px' }}>
        <h2 style={{ margin: 0, fontSize: '1.08rem' }}>Reconciliation Queue</h2>
        <div className="form-field">
          <label htmlFor="recon-note" className="form-label">
            Resolution Note (required to resolve)
          </label>
          <input
            id="recon-note"
            type="text"
            className="form-input"
            placeholder="Describe verified resolution or investigation outcome..."
            value={reconNote}
            onChange={(e) => setReconNote(e.target.value)}
          />
        </div>
        {reconciliations.length === 0 ? (
          <EmptyState
            title="No reconciliation records"
            description="No payment anomalies or manual verifications recorded."
          />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border, #e2e8f0)' }}>
                  <th style={{ padding: '6px 8px' }}>Issue</th>
                  <th style={{ padding: '6px 8px' }}>Provider / Ref</th>
                  <th style={{ padding: '6px 8px' }}>Summary</th>
                  <th style={{ padding: '6px 8px' }}>Status</th>
                  <th style={{ padding: '6px 8px' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {reconciliations.map((rec) => (
                  <tr
                    key={rec.id}
                    style={{ borderBottom: '1px solid var(--border, #e2e8f0)' }}
                  >
                    <td style={{ padding: '6px 8px' }}>{rec.issueType}</td>
                    <td style={{ padding: '6px 8px' }}>
                      {rec.provider} / {rec.providerTransactionRef ?? '—'}
                    </td>
                    <td style={{ padding: '6px 8px' }}>{rec.summary}</td>
                    <td style={{ padding: '6px 8px' }}>
                      <Badge tone={STATUS_TONE[rec.status] ?? 'neutral'}>{rec.status}</Badge>
                    </td>
                    <td style={{ padding: '6px 8px' }}>
                      {rec.status === 'OPEN' && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={busy}
                          onClick={() => void handleResolveRecon(rec.id)}
                        >
                          Resolve
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
