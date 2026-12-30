'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type {
  FulfillmentExceptionCategory,
  FulfillmentMethod,
  VendorFulfillmentResponse,
} from '@revendo/contracts';
import { BrowserApiError } from '../lib/browser-api';
import {
  dispatchVendorDeliveryClient,
  fetchVendorFulfillmentClient,
  markVendorDeliveredClient,
  markVendorOutForDeliveryClient,
  markVendorReadyClient,
  prepareVendorFulfillmentClient,
  reportVendorFulfillmentExceptionClient,
  verifyVendorCollectionClient,
} from '../lib/fulfillment-api';
import { Badge } from './ui/StatusBadge';

export function VendorFulfillmentPanel({
  vendorOrderId,
  onOrderUpdated,
}: {
  vendorOrderId: string;
  onOrderUpdated?: () => Promise<void>;
}) {
  const [data, setData] = useState<VendorFulfillmentResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [initMethod, setInitMethod] = useState<FulfillmentMethod>('PICKUP');
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [county, setCounty] = useState('');
  const [town, setTown] = useState('');
  const [addressLine, setAddressLine] = useState('');

  const [carrierName, setCarrierName] = useState('');
  const [carrierContact, setCarrierContact] = useState('');
  const [trackingRef, setTrackingRef] = useState('');
  const [handoverEvidenceRef, setHandoverEvidenceRef] = useState('');
  const [deliveryEvidenceRef, setDeliveryEvidenceRef] = useState('');
  const [collectionCode, setCollectionCode] = useState('');

  const [showException, setShowException] = useState(false);
  const [excCategory, setExcCategory] = useState<FulfillmentExceptionCategory>('DISPATCH_DELAYED');
  const [excDesc, setExcDesc] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchVendorFulfillmentClient(vendorOrderId);
      setData(res);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load fulfillment.');
    } finally {
      setLoading(false);
    }
  }, [vendorOrderId]);

  useEffect(() => {
    void load();
  }, [load]);

  const runAction = async (fn: () => Promise<VendorFulfillmentResponse>, successMsg: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await fn();
      setData(updated);
      setNotice(successMsg);
      if (onOrderUpdated) await onOrderUpdated();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div style={{ marginTop: '10px', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
        Loading fulfillment controls…
      </div>
    );
  }

  if (!data || !data.paymentConfirmed) {
    return null;
  }

  const f = data.fulfillment;
  const actions = data.allowedActions;

  return (
    <div
      style={{
        marginTop: '12px',
        padding: '12px',
        border: '1px solid var(--border-subtle)',
        borderRadius: '8px',
        background: 'var(--surface-subtle, #f8fafc)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: '0.9rem' }}>
          Fulfillment {f ? `· ${f.fulfillmentNumber} (${f.method})` : '· Not started'}
        </strong>
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          {f && (
            <Badge tone={f.inventoryConsumed ? 'success' : 'neutral'}>
              {f.inventoryConsumed ? 'Inventory Consumed' : 'Inventory Committed'}
            </Badge>
          )}
          <Badge tone={f?.status === 'EXCEPTION' ? 'danger' : f?.status === 'COMPLETED' ? 'success' : 'info'}>
            {f ? f.status : 'AWAITING_PREPARATION'}
          </Badge>
        </div>
      </div>

      {f?.method === 'DELIVERY' && f.deliveryAddressSnapshot && (
        <div style={{ marginTop: '8px', fontSize: '0.82rem', color: 'var(--muted)' }}>
          <strong>Delivery Destination:</strong> {f.deliveryAddressSnapshot.recipientName} (
          {f.deliveryAddressSnapshot.recipientPhone}) · {f.deliveryAddressSnapshot.addressLine},{' '}
          {f.deliveryAddressSnapshot.town}, {f.deliveryAddressSnapshot.county}
          {f.deliveryAddressSnapshot.deliveryNotes
            ? ` · Note: ${f.deliveryAddressSnapshot.deliveryNotes}`
            : ''}
        </div>
      )}

      {f?.method === 'PICKUP' && f.pickupLocationSnapshot && (
        <div style={{ marginTop: '8px', fontSize: '0.82rem', color: 'var(--muted)' }}>
          <strong>Collection Shop:</strong> {f.pickupLocationSnapshot.shopName} ·{' '}
          {[f.pickupLocationSnapshot.town, f.pickupLocationSnapshot.county]
            .filter(Boolean)
            .join(', ')}
          {f.pickupLocationSnapshot.pickupInstructions
            ? ` · ${f.pickupLocationSnapshot.pickupInstructions}`
            : ''}
        </div>
      )}

      {f && (f.carrierName || f.trackingReference) && (
        <div style={{ marginTop: '4px', fontSize: '0.82rem', color: 'var(--muted)' }}>
          {f.carrierName ? `Carrier: ${f.carrierName}` : ''}
          {f.carrierName && f.trackingReference ? ' · ' : ''}
          {f.trackingReference ? `Tracking: ${f.trackingReference}` : ''}
        </div>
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

      {actions.includes('PREPARE') && (
        <div style={{ marginTop: '10px', display: 'grid', gap: '8px' }}>
          {!f && (
            <div style={{ display: 'grid', gap: '8px' }}>
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center', fontSize: '0.85rem' }}>
                <span>Method:</span>
                <label>
                  <input
                    type="radio"
                    name={`v-method-${vendorOrderId}`}
                    checked={initMethod === 'PICKUP'}
                    onChange={() => setInitMethod('PICKUP')}
                  />{' '}
                  Pickup
                </label>
                <label>
                  <input
                    type="radio"
                    name={`v-method-${vendorOrderId}`}
                    checked={initMethod === 'DELIVERY'}
                    onChange={() => setInitMethod('DELIVERY')}
                  />{' '}
                  Delivery
                </label>
              </div>
              {initMethod === 'DELIVERY' && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '6px' }}>
                  <input className="input" placeholder="Recipient name" value={recipientName} onChange={(e) => setRecipientName(e.target.value)} />
                  <input className="input" placeholder="Recipient phone" value={recipientPhone} onChange={(e) => setRecipientPhone(e.target.value)} />
                  <input className="input" placeholder="County" value={county} onChange={(e) => setCounty(e.target.value)} />
                  <input className="input" placeholder="Town" value={town} onChange={(e) => setTown(e.target.value)} />
                  <input className="input" placeholder="Address line" value={addressLine} onChange={(e) => setAddressLine(e.target.value)} />
                </div>
              )}
            </div>
          )}
          <div>
            <button
              type="button"
              className="btn-primary btn-sm"
              disabled={busy}
              onClick={() =>
                runAction(
                  () =>
                    prepareVendorFulfillmentClient(
                      vendorOrderId,
                      f
                        ? {}
                        : {
                            method: initMethod,
                            ...(initMethod === 'DELIVERY'
                              ? {
                                  deliveryAddress: {
                                    recipientName,
                                    recipientPhone,
                                    county,
                                    town,
                                    addressLine,
                                  },
                                }
                              : {}),
                          },
                    ),
                  'Order marked as preparing.',
                )
              }
            >
              Start Preparation
            </button>
          </div>
        </div>
      )}

      {actions.includes('READY') && (
        <div style={{ marginTop: '10px' }}>
          <button
            type="button"
            className="btn-primary btn-sm"
            disabled={busy}
            onClick={() =>
              runAction(
                () => markVendorReadyClient(vendorOrderId, {}),
                f?.method === 'PICKUP'
                  ? 'Order marked ready for pickup.'
                  : 'Order marked ready for carrier handover.',
              )
            }
          >
            {f?.method === 'PICKUP' ? 'Mark Ready for Pickup' : 'Mark Ready for Handover'}
          </button>
        </div>
      )}

      {actions.includes('DISPATCH') && (
        <form
          style={{ marginTop: '10px', display: 'grid', gap: '8px' }}
          onSubmit={(e) => {
            e.preventDefault();
            void runAction(
              () =>
                dispatchVendorDeliveryClient(vendorOrderId, {
                  carrierName,
                  ...(carrierContact.trim() ? { carrierContact: carrierContact.trim() } : {}),
                  ...(trackingRef.trim() ? { trackingReference: trackingRef.trim() } : {}),
                  handoverEvidenceRef,
                }),
              'Carrier handover recorded and committed inventory consumed.',
            );
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '6px' }}>
            <input className="input" placeholder="Carrier / rider name" value={carrierName} onChange={(e) => setCarrierName(e.target.value)} required />
            <input className="input" placeholder="Carrier contact (optional)" value={carrierContact} onChange={(e) => setCarrierContact(e.target.value)} />
            <input className="input" placeholder="Tracking ref (optional)" value={trackingRef} onChange={(e) => setTrackingRef(e.target.value)} />
            <input className="input" placeholder="Handover evidence ref (e.g. WAYBILL-01)" value={handoverEvidenceRef} onChange={(e) => setHandoverEvidenceRef(e.target.value)} required />
          </div>
          <div>
            <button type="submit" className="btn-primary btn-sm" disabled={busy}>
              Record Carrier Handover & Dispatch
            </button>
          </div>
        </form>
      )}

      {actions.includes('OUT_FOR_DELIVERY') && (
        <div style={{ marginTop: '10px' }}>
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={busy}
            onClick={() =>
              runAction(
                () => markVendorOutForDeliveryClient(vendorOrderId, {}),
                'Order marked out for delivery.',
              )
            }
          >
            Mark Out for Delivery
          </button>
        </div>
      )}

      {actions.includes('MARK_DELIVERED') && (
        <form
          style={{ marginTop: '10px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}
          onSubmit={(e) => {
            e.preventDefault();
            void runAction(
              () =>
                markVendorDeliveredClient(vendorOrderId, {
                  evidenceReference: deliveryEvidenceRef,
                }),
              'Delivery recorded. Awaiting buyer confirmation.',
            );
          }}
        >
          <input
            className="input"
            placeholder="Delivery proof ref (e.g. POD-123)"
            value={deliveryEvidenceRef}
            onChange={(e) => setDeliveryEvidenceRef(e.target.value)}
            required
          />
          <button type="submit" className="btn-primary btn-sm" disabled={busy}>
            Record Delivery
          </button>
        </form>
      )}

      {actions.includes('VERIFY_COLLECTION') && (
        <form
          style={{ marginTop: '10px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}
          onSubmit={(e) => {
            e.preventDefault();
            void runAction(
              () =>
                verifyVendorCollectionClient(vendorOrderId, {
                  collectionCode,
                }),
              'Collection verified and committed inventory consumed.',
            );
          }}
        >
          <input
            className="input"
            placeholder="Buyer collection code"
            value={collectionCode}
            onChange={(e) => setCollectionCode(e.target.value)}
            required
          />
          <button type="submit" className="btn-primary btn-sm" disabled={busy}>
            Verify Collection & Hand Over
          </button>
        </form>
      )}

      {actions.includes('REPORT_EXCEPTION') && (
        <div style={{ marginTop: '10px' }}>
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={busy}
            onClick={() => setShowException((p) => !p)}
          >
            {showException ? 'Close Exception Form' : 'Report Fulfillment Exception'}
          </button>
          {showException && (
            <form
              style={{ marginTop: '8px', display: 'grid', gap: '6px' }}
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(
                  () =>
                    reportVendorFulfillmentExceptionClient(vendorOrderId, {
                      category: excCategory,
                      description: excDesc,
                    }),
                  'Fulfillment exception recorded.',
                ).then(() => {
                  setShowException(false);
                  setExcDesc('');
                });
              }}
            >
              <select
                className="input"
                value={excCategory}
                onChange={(e) => setExcCategory(e.target.value as FulfillmentExceptionCategory)}
              >
                <option value="CARRIER_NO_SHOW">Carrier did not collect</option>
                <option value="DISPATCH_DELAYED">Dispatch delayed</option>
                <option value="BUYER_UNAVAILABLE">Buyer unavailable</option>
                <option value="INCOMPLETE_ADDRESS">Incomplete delivery address</option>
                <option value="GOODS_DAMAGED_OR_INCORRECT">Goods damaged or incorrect</option>
                <option value="OTHER">Other</option>
              </select>
              <textarea
                className="input"
                rows={2}
                placeholder="Describe the exception"
                value={excDesc}
                onChange={(e) => setExcDesc(e.target.value)}
                required
                minLength={5}
              />
              <div>
                <button type="submit" className="btn-secondary btn-sm" disabled={busy}>
                  Submit Exception
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {f && f.events.length > 0 && (
        <details style={{ marginTop: '10px', fontSize: '0.82rem' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
            Event history ({f.events.length})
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
