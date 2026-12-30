'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type {
  BuyerFulfillmentResponse,
  CollectionCodeResponse,
  FulfillmentExceptionCategory,
  FulfillmentMethod,
  FulfillmentStatus,
} from '@revendo/contracts';
import { BrowserApiError } from '../lib/browser-api';
import {
  configureBuyerFulfillmentClient,
  confirmBuyerReceiptClient,
  fetchBuyerFulfillmentClient,
  generateBuyerCollectionCodeClient,
  reportBuyerFulfillmentExceptionClient,
} from '../lib/fulfillment-api';
import { Badge, type BadgeTone } from './ui/StatusBadge';

const FULFILLMENT_LABELS: Record<FulfillmentStatus, { label: string; tone: BadgeTone }> = {
  PENDING: { label: 'Payment confirmed', tone: 'info' },
  PREPARING: { label: 'Preparing order', tone: 'info' },
  READY_FOR_HANDOVER: { label: 'Ready for dispatch', tone: 'info' },
  IN_TRANSIT: { label: 'In transit', tone: 'info' },
  OUT_FOR_DELIVERY: { label: 'Out for delivery', tone: 'info' },
  DELIVERED: { label: 'Delivered', tone: 'success' },
  READY_FOR_PICKUP: { label: 'Ready for pickup', tone: 'success' },
  COLLECTED: { label: 'Collected', tone: 'success' },
  COMPLETED: { label: 'Completed', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  EXCEPTION: { label: 'Exception', tone: 'danger' },
};

const DELIVERY_STEPS: Array<{ status: FulfillmentStatus; label: string }> = [
  { status: 'PENDING', label: 'Order received' },
  { status: 'PREPARING', label: 'Preparing' },
  { status: 'READY_FOR_HANDOVER', label: 'Ready for handover' },
  { status: 'IN_TRANSIT', label: 'In transit' },
  { status: 'OUT_FOR_DELIVERY', label: 'Out for delivery' },
  { status: 'DELIVERED', label: 'Delivered' },
  { status: 'COMPLETED', label: 'Completed' },
];

const COLLECTION_STEPS: Array<{ status: FulfillmentStatus; label: string }> = [
  { status: 'PENDING', label: 'Order received' },
  { status: 'PREPARING', label: 'Preparing' },
  { status: 'READY_FOR_PICKUP', label: 'Ready for pickup' },
  { status: 'COLLECTED', label: 'Collected' },
  { status: 'COMPLETED', label: 'Completed' },
];

const EXCEPTION_CATEGORIES: Array<{ value: FulfillmentExceptionCategory; label: string }> = [
  { value: 'DISPATCH_DELAYED', label: 'Dispatch delayed' },
  { value: 'GOODS_MISSING', label: 'Goods missing' },
  { value: 'GOODS_DAMAGED_OR_INCORRECT', label: 'Goods damaged or incorrect' },
  { value: 'BUYER_DISPUTES_RECEIPT', label: 'Dispute delivery or collection receipt' },
  { value: 'INCOMPLETE_ADDRESS', label: 'Address issue' },
  { value: 'OTHER', label: 'Other fulfillment issue' },
];

export function BuyerFulfillmentPanel({
  vendorOrderId,
  onOrderUpdated,
}: {
  vendorOrderId: string;
  onOrderUpdated?: () => Promise<void>;
}) {
  const [data, setData] = useState<BuyerFulfillmentResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [method, setMethod] = useState<FulfillmentMethod>('DELIVERY');
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [county, setCounty] = useState('');
  const [town, setTown] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');

  const [collectionCode, setCollectionCode] = useState<CollectionCodeResponse | null>(null);
  const [showExceptionForm, setShowExceptionForm] = useState(false);
  const [excCategory, setExcCategory] = useState<FulfillmentExceptionCategory>('DISPATCH_DELAYED');
  const [excDescription, setExcDescription] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchBuyerFulfillmentClient(vendorOrderId);
      setData(res);
      if (res.fulfillment) {
        setMethod(res.fulfillment.method);
      }
    } catch (err) {
      setError(
        err instanceof BrowserApiError ? err.message : 'Unable to load fulfillment details.',
      );
    } finally {
      setLoading(false);
    }
  }, [vendorOrderId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleConfigure = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await configureBuyerFulfillmentClient(vendorOrderId, {
        method,
        ...(method === 'DELIVERY'
          ? {
              deliveryAddress: {
                recipientName,
                recipientPhone,
                county,
                town,
                addressLine,
                ...(deliveryNotes.trim() ? { deliveryNotes: deliveryNotes.trim() } : {}),
              },
            }
          : {}),
      });
      setData(updated);
      setNotice(`Fulfillment preference saved (${method}).`);
      if (onOrderUpdated) await onOrderUpdated();
    } catch (err) {
      setError(
        err instanceof BrowserApiError ? err.message : 'Unable to save fulfillment preference.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateCode = async () => {
    setBusy(true);
    setError(null);
    try {
      const code = await generateBuyerCollectionCodeClient(vendorOrderId);
      setCollectionCode(code);
    } catch (err) {
      setError(
        err instanceof BrowserApiError ? err.message : 'Unable to generate collection code.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReceipt = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await confirmBuyerReceiptClient(vendorOrderId);
      setData(updated);
      setNotice('Receipt confirmed. Thank you!');
      if (onOrderUpdated) await onOrderUpdated();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to confirm receipt.');
    } finally {
      setBusy(false);
    }
  };

  const handleReportException = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await reportBuyerFulfillmentExceptionClient(vendorOrderId, {
        category: excCategory,
        description: excDescription,
      });
      setData(updated);
      setShowExceptionForm(false);
      setExcDescription('');
      setNotice('Fulfillment issue reported for review.');
      if (onOrderUpdated) await onOrderUpdated();
    } catch (err) {
      setError(
        err instanceof BrowserApiError ? err.message : 'Unable to report fulfillment issue.',
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div style={{ marginTop: '12px', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
        Loading fulfillment progress…
      </div>
    );
  }

  if (!data || !data.paymentConfirmed) {
    return null;
  }

  const f = data.fulfillment;
  const badge = f
    ? FULFILLMENT_LABELS[f.status]
    : { label: 'Payment confirmed · Awaiting fulfillment', tone: 'info' as BadgeTone };

  return (
    <div
      style={{
        marginTop: '14px',
        padding: '12px 14px',
        border: '1px solid var(--border-subtle)',
        borderRadius: '8px',
        background: 'var(--surface-subtle, #f8fafc)',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <div>
          <strong style={{ fontSize: '0.92rem' }}>Fulfillment Progress</strong>
          {f && (
            <span style={{ marginLeft: '8px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              {f.fulfillmentNumber} · {f.method === 'DELIVERY' ? 'Delivery' : 'Shop Pickup'}
            </span>
          )}
        </div>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </div>

      {f && f.status !== 'CANCELLED' && f.status !== 'EXCEPTION' && (
        <ol className="fulfillment-timeline" aria-label="Fulfillment milestones">
          {(f.method === 'DELIVERY' ? DELIVERY_STEPS : COLLECTION_STEPS).map((step, idx, arr) => {
            const currentIdx = arr.findIndex((s) => s.status === f.status);
            const isCurrent = step.status === f.status;
            const isReached = currentIdx >= 0 && idx <= currentIdx;
            return (
              <li
                key={step.status}
                className={`fulfillment-step ${isReached ? 'reached' : ''} ${isCurrent ? 'current' : ''}`}
              >
                {`${idx + 1}. ${step.label}`}
              </li>
            );
          })}
        </ol>
      )}

      {error && (
        <div className="checkout-alert-warning" style={{ marginTop: '8px' }} role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="checkout-banner-success" style={{ marginTop: '8px' }} role="status">
          {notice}
        </div>
      )}

      {f?.deliveryAddressSnapshot && (
        <p style={{ margin: '8px 0 0', fontSize: '0.85rem' }}>
          <strong>Delivery to:</strong> {f.deliveryAddressSnapshot.recipientName} (
          {f.deliveryAddressSnapshot.recipientPhone}) — {f.deliveryAddressSnapshot.addressLine},{' '}
          {f.deliveryAddressSnapshot.town}, {f.deliveryAddressSnapshot.county}
        </p>
      )}

      {f?.pickupLocationSnapshot && (
        <p style={{ margin: '8px 0 0', fontSize: '0.85rem' }}>
          <strong>Pickup at:</strong> {f.pickupLocationSnapshot.shopName} (
          {f.pickupLocationSnapshot.town}, {f.pickupLocationSnapshot.county})
          {f.pickupLocationSnapshot.pickupInstructions
            ? ` — ${f.pickupLocationSnapshot.pickupInstructions}`
            : ''}
        </p>
      )}

      {f?.trackingReference && (
        <p style={{ margin: '6px 0 0', fontSize: '0.85rem' }}>
          <strong>Carrier:</strong> {f.carrierName ?? 'Assigned carrier'} ·{' '}
          <strong>Tracking ref:</strong> <code>{f.trackingReference}</code>
        </p>
      )}

      {data.canConfigureMethod && (
        <form onSubmit={handleConfigure} style={{ marginTop: '10px', display: 'grid', gap: '8px' }}>
          <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
            <label style={{ fontSize: '0.85rem', fontWeight: 600 }}>Fulfillment method:</label>
            <label style={{ fontSize: '0.85rem' }}>
              <input
                type="radio"
                name={`method-${vendorOrderId}`}
                value="DELIVERY"
                checked={method === 'DELIVERY'}
                onChange={() => setMethod('DELIVERY')}
              />{' '}
              Delivery
            </label>
            <label style={{ fontSize: '0.85rem' }}>
              <input
                type="radio"
                name={`method-${vendorOrderId}`}
                value="PICKUP"
                checked={method === 'PICKUP'}
                onChange={() => setMethod('PICKUP')}
              />{' '}
              Shop Pickup
            </label>
          </div>

          {method === 'DELIVERY' && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: '8px',
              }}
            >
              <input
                className="input"
                placeholder="Recipient full name"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                required
              />
              <input
                className="input"
                placeholder="Recipient phone (+254...)"
                value={recipientPhone}
                onChange={(e) => setRecipientPhone(e.target.value)}
                required
              />
              <input
                className="input"
                placeholder="County"
                value={county}
                onChange={(e) => setCounty(e.target.value)}
                required
              />
              <input
                className="input"
                placeholder="Town / Estate"
                value={town}
                onChange={(e) => setTown(e.target.value)}
                required
              />
              <input
                className="input"
                placeholder="Street / Building / Apartment"
                value={addressLine}
                onChange={(e) => setAddressLine(e.target.value)}
                required
              />
              <input
                className="input"
                placeholder="Delivery notes (optional)"
                value={deliveryNotes}
                onChange={(e) => setDeliveryNotes(e.target.value)}
              />
            </div>
          )}

          <div>
            <button type="submit" className="btn-secondary btn-sm" disabled={busy}>
              {busy ? 'Saving…' : 'Save Fulfillment Preference'}
            </button>
          </div>
        </form>
      )}

      {data.canViewCollectionCode && (
        <div style={{ marginTop: '10px' }}>
          <button
            type="button"
            className="btn-primary btn-sm"
            disabled={busy}
            onClick={handleGenerateCode}
          >
            {collectionCode ? 'Regenerate Collection Code' : 'Show Collection Verification Code'}
          </button>
          {collectionCode && (
            <div style={{ marginTop: '8px', fontSize: '0.88rem' }}>
              Present this single-use code at the shop counter:{' '}
              <strong style={{ letterSpacing: '0.08em', fontSize: '1.05rem' }}>
                {collectionCode.code}
              </strong>{' '}
              (expires {new Date(collectionCode.expiresAt).toLocaleString('en-KE')})
            </div>
          )}
        </div>
      )}

      <div style={{ marginTop: '10px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {data.canConfirmReceipt && (
          <button
            type="button"
            className="btn-primary btn-sm"
            disabled={busy}
            onClick={handleConfirmReceipt}
          >
            {f?.method === 'PICKUP' ? 'Confirm Collection' : 'Confirm Receipt'}
          </button>
        )}

        {data.canReportException && (
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={busy}
            onClick={() => setShowExceptionForm((prev) => !prev)}
          >
            {showExceptionForm ? 'Close Issue Form' : 'Report a Problem'}
          </button>
        )}
      </div>

      {showExceptionForm && (
        <form onSubmit={handleReportException} style={{ marginTop: '10px', display: 'grid', gap: '8px' }}>
          <select
            className="input"
            value={excCategory}
            onChange={(e) => setExcCategory(e.target.value as FulfillmentExceptionCategory)}
          >
            {EXCEPTION_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <textarea
            className="input"
            rows={2}
            placeholder="Describe the fulfillment issue (minimum 5 characters)"
            value={excDescription}
            onChange={(e) => setExcDescription(e.target.value)}
            required
            minLength={5}
          />
          <div>
            <button type="submit" className="btn-secondary btn-sm" disabled={busy}>
              Submit Exception Report
            </button>
          </div>
        </form>
      )}

      {f && f.events.length > 0 && (
        <details style={{ marginTop: '10px', fontSize: '0.82rem' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
            Fulfillment timeline ({f.events.length} event{f.events.length === 1 ? '' : 's'})
          </summary>
          <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
            {f.events.map((ev) => (
              <li key={ev.id}>
                <strong>{ev.eventType}</strong> ({ev.toStatus}) —{' '}
                {new Date(ev.createdAt).toLocaleString('en-KE')}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
