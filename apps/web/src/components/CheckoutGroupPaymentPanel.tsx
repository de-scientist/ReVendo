'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type {
  CheckoutGroupPaymentStatusResponse,
  PaymentMethod,
} from '@revendo/contracts';
import { normalizeKenyaPhone } from '@revendo/contracts';
import { BrowserApiError } from '../lib/browser-api';
import { formatKes } from '../lib/format';
import {
  fetchCheckoutGroupPaymentClient,
  initiatePaymentClient,
} from '../lib/payments-api';
import { AlertBanner } from './ui/States';
import { Badge, type BadgeTone } from './ui/StatusBadge';

const ATTEMPT_BADGES: Record<string, BadgeTone> = {
  SUCCEEDED: 'success',
  AWAITING_PROVIDER: 'info',
  INITIATED: 'info',
  CREATED: 'neutral',
  FAILED: 'danger',
  EXPIRED: 'danger',
  CANCELLED: 'neutral',
  UNKNOWN: 'warning',
  REQUIRES_RECONCILIATION: 'warning',
};

export function CheckoutGroupPaymentPanel({
  checkoutGroupId,
  onOrderStatusMayHaveChanged,
}: {
  checkoutGroupId: string;
  onOrderStatusMayHaveChanged?: () => Promise<void> | void;
}) {
  const [data, setData] = useState<CheckoutGroupPaymentStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>('SIMULATION');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [bankRef, setBankRef] = useState('');
  const [bankNote, setBankNote] = useState('');

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCheckoutGroupPaymentClient(checkoutGroupId);
      setData(res);
      const firstEnabled = res.availableMethods.find((m) => m.enabled);
      if (firstEnabled) {
        setSelectedMethod((prev) =>
          res.availableMethods.some((m) => m.method === prev && m.enabled)
            ? prev
            : firstEnabled.method,
        );
      }
    } catch (err) {
      setError(
        err instanceof BrowserApiError
          ? err.message
          : 'Unable to load payment status right now.',
      );
    } finally {
      setLoading(false);
    }
  }, [checkoutGroupId]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleInitiate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;

    setError(null);
    setInfoMsg(null);

    if (selectedMethod === 'MPESA_STK') {
      const normalized = normalizeKenyaPhone(phoneNumber);
      if (!normalized) {
        setError('Enter a valid Kenyan M-Pesa phone number (e.g. 0712345678 or +254712345678).');
        return;
      }
    }

    if (selectedMethod === 'BANK_TRANSFER' && bankRef.trim().length < 3) {
      setError('Enter your bank transfer reference (minimum 3 characters).');
      return;
    }

    setBusy(true);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `pay_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

      const res = await initiatePaymentClient(
        {
          checkoutGroupId,
          paymentMethod: selectedMethod,
          phoneNumber: selectedMethod === 'MPESA_STK' ? phoneNumber.trim() : undefined,
          buyerDeclaredReference:
            selectedMethod === 'BANK_TRANSFER' ? bankRef.trim() : undefined,
          buyerNote:
            selectedMethod === 'BANK_TRANSFER' && bankNote.trim()
              ? bankNote.trim()
              : undefined,
          simulateOutcome: selectedMethod === 'SIMULATION' ? 'SUCCEED' : undefined,
        },
        idempotencyKey,
      );

      setInfoMsg(res.nextAction.instructions);
      await loadStatus();
      await onOrderStatusMayHaveChanged?.();
    } catch (err) {
      setError(
        err instanceof BrowserApiError ? err.message : 'Unable to initiate payment right now.',
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) {
    return (
      <section className="panel" aria-label="Payment Status">
        <p style={{ margin: 0, color: 'var(--muted)' }}>Loading payment status...</p>
      </section>
    );
  }

  if (!data) {
    return error ? <AlertBanner tone="danger" message={error} /> : null;
  }

  const canInitiate =
    (data.orderStatus === 'AWAITING_PAYMENT' || data.orderStatus === 'PAYMENT_PENDING') &&
    data.paymentStatus !== 'PAID' &&
    data.paymentIntent?.status !== 'SUCCEEDED' &&
    data.paymentIntent?.status !== 'REQUIRES_RECONCILIATION' &&
    !data.attempts.some((a) => a.status === 'AWAITING_PROVIDER' || a.status === 'UNKNOWN');

  return (
    <section
      className="panel"
      aria-label="Payment and Verification"
      style={{ display: 'grid', gap: '14px' }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div>
          <h2 style={{ margin: '0 0 4px', fontSize: '1.08rem' }}>
            Payment ({data.activeEnvironment})
          </h2>
          <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.9rem' }}>
            {data.statusMessage}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <Badge
            tone={
              data.paymentStatus === 'PAID'
                ? 'success'
                : data.paymentStatus === 'REQUIRES_RECONCILIATION' ||
                    data.paymentStatus === 'REVERSED'
                  ? 'warning'
                  : 'info'
            }
          >
            {data.paymentStatus}
          </Badge>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={loading || busy}
            onClick={() => void loadStatus()}
          >
            Refresh Status
          </button>
        </div>
      </div>

      {data.commercialReadiness.merchandiseOnlyTestScenario && (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: '8px',
            background: 'var(--surface-alt, #f8fafc)',
            border: '1px solid var(--border, #e2e8f0)',
            fontSize: '0.85rem',
            color: 'var(--muted)',
          }}
        >
          <strong>{data.activeEnvironment} Mode:</strong> Merchandise-only test scenario (
          {formatKes(data.payableAmountMinor)}). Production payments are disabled; delivery/tax/fee
          policies ({data.commercialReadiness.unresolvedDecisions.join(', ')}) remain unresolved.
        </div>
      )}

      {error && <AlertBanner tone="danger" message={error} />}
      {infoMsg && <AlertBanner tone="info" message={infoMsg} />}

      {canInitiate && (
        <form onSubmit={(e) => void handleInitiate(e)} style={{ display: 'grid', gap: '12px' }}>
          <div className="form-field">
            <label htmlFor="payment-method-select" className="form-label">
              Select Payment Method
            </label>
            <select
              id="payment-method-select"
              className="form-select"
              value={selectedMethod}
              onChange={(e) => setSelectedMethod(e.target.value as PaymentMethod)}
              disabled={busy}
            >
              {data.availableMethods.map((m) => (
                <option key={m.method} value={m.method} disabled={!m.enabled}>
                  {m.label} {!m.enabled ? '(Unavailable)' : ''}
                </option>
              ))}
            </select>
            <small style={{ color: 'var(--muted)' }}>
              {data.availableMethods.find((m) => m.method === selectedMethod)?.description}
            </small>
          </div>

          {selectedMethod === 'MPESA_STK' && (
            <div className="form-field">
              <label htmlFor="mpesa-phone-input" className="form-label">
                M-Pesa Phone Number
              </label>
              <input
                id="mpesa-phone-input"
                type="tel"
                className="form-input"
                placeholder="0712345678 or +254712345678"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                disabled={busy}
                required
              />
            </div>
          )}

          {selectedMethod === 'BANK_TRANSFER' && (
            <div style={{ display: 'grid', gap: '10px' }}>
              <div className="form-field">
                <label htmlFor="bank-ref-input" className="form-label">
                  Bank Transfer Reference
                </label>
                <input
                  id="bank-ref-input"
                  type="text"
                  className="form-input"
                  placeholder="e.g. KCB-FT-998877"
                  value={bankRef}
                  onChange={(e) => setBankRef(e.target.value)}
                  disabled={busy}
                  required
                />
              </div>
              <div className="form-field">
                <label htmlFor="bank-note-input" className="form-label">
                  Transfer Note (Optional)
                </label>
                <input
                  id="bank-note-input"
                  type="text"
                  className="form-input"
                  placeholder="Sending bank or branch"
                  value={bankNote}
                  onChange={(e) => setBankNote(e.target.value)}
                  disabled={busy}
                />
              </div>
            </div>
          )}

          <div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy
                ? 'Processing request...'
                : selectedMethod === 'SIMULATION'
                  ? `Run Simulated Payment (${formatKes(data.payableAmountMinor)})`
                  : selectedMethod === 'MPESA_STK'
                    ? `Send M-Pesa STK Prompt (${formatKes(data.payableAmountMinor)})`
                    : selectedMethod === 'BANK_TRANSFER'
                      ? 'Submit Bank Transfer Reference'
                      : 'Generate Paybill Reference'}
            </button>
          </div>
        </form>
      )}

      {data.attempts.length > 0 && (
        <div>
          <h3 style={{ margin: '0 0 8px', fontSize: '0.96rem' }}>Payment Attempt History</h3>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border, #e2e8f0)' }}>
                  <th style={{ padding: '6px 8px' }}>Attempt</th>
                  <th style={{ padding: '6px 8px' }}>Method</th>
                  <th style={{ padding: '6px 8px' }}>Amount</th>
                  <th style={{ padding: '6px 8px' }}>Status</th>
                  <th style={{ padding: '6px 8px' }}>Reference / Phone</th>
                </tr>
              </thead>
              <tbody>
                {data.attempts.map((att) => (
                  <tr
                    key={att.id}
                    style={{ borderBottom: '1px solid var(--border, #e2e8f0)' }}
                  >
                    <td style={{ padding: '6px 8px' }}>{att.attemptNumber}</td>
                    <td style={{ padding: '6px 8px' }}>{att.paymentMethod}</td>
                    <td style={{ padding: '6px 8px' }}>{formatKes(att.amountMinor)}</td>
                    <td style={{ padding: '6px 8px' }}>
                      <Badge tone={ATTEMPT_BADGES[att.status] ?? 'neutral'}>{att.status}</Badge>
                    </td>
                    <td style={{ padding: '6px 8px', color: 'var(--muted)' }}>
                      {att.providerTransactionRef ?? att.maskedPayerRef ?? att.merchantReference}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
