'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { AdminOfferResponse } from '@revendo/contracts';
import { ConfirmDialog } from '../../../../src/components/ui/ConfirmDialog';
import { AlertBanner, LoadingState } from '../../../../src/components/ui/States';
import { StatusBadge } from '../../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi } from '../../../../src/lib/browser-api';
import {
  formatConditionLabel,
  formatKes,
  formatReturnPolicy,
  formatWarranty,
} from '../../../../src/lib/format';

type ModerationAction = 'approve' | 'reject' | 'suspend' | 'reactivate' | 'archive';

export default function AdminOfferDetailPage() {
  const { offerId } = useParams<{ offerId: string }>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [offer, setOffer] = useState<AdminOfferResponse | null>(null);
  const [dialog, setDialog] = useState<ModerationAction | null>(null);

  const loadOffer = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await browserApi<AdminOfferResponse>(`/admin/offers/${offerId}`);
      setOffer(res);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load offer.');
    } finally {
      setLoading(false);
    }
  }, [offerId]);

  useEffect(() => {
    void loadOffer();
  }, [loadOffer]);

  const handleDecision = async (reason?: string) => {
    if (!dialog) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await browserApi<AdminOfferResponse>(`/admin/offers/${offerId}/${dialog}`, {
        method: 'POST',
        body: reason ? { reason } : {},
      });
      setOffer(updated);
      setDialog(null);
      setSuccess(`Offer ${dialog} completed.`);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Moderation action failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState label="Loading offer details…" />;
  if (!offer) return <AlertBanner tone="danger" message={error ?? 'Offer not found.'} />;

  const requiresReason = dialog === 'reject' || dialog === 'suspend';

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>{offer.product?.name ?? offer.productId}</h1>
          <p>
            Offer ID: <code>{offer.id}</code> · SKU: <code>{offer.vendorSku}</code>
          </p>
        </div>
        <div className="form-actions">
          <StatusBadge status={offer.status} />
          <Link href="/admin/offers" className="btn btn-secondary btn-sm">
            Back to Offers
          </Link>
        </div>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}
      {success && <AlertBanner tone="success" message={success} />}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Moderation Decision</h2>
            <p className="panel-subtitle">
              Verify canonical product match, condition accuracy, pricing in KES, and vendor/shop
              eligibility.
            </p>
          </div>
          <div className="form-actions">
            {offer.status === 'PENDING_REVIEW' && (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setDialog('approve')}
                  disabled={busy}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => setDialog('reject')}
                  disabled={busy}
                >
                  Reject
                </button>
              </>
            )}
            {offer.status === 'ACTIVE' && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => setDialog('suspend')}
                disabled={busy}
              >
                Suspend
              </button>
            )}
            {offer.status === 'SUSPENDED' && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setDialog('reactivate')}
                disabled={busy}
              >
                Reactivate
              </button>
            )}
            {offer.status !== 'ARCHIVED' && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDialog('archive')}
                disabled={busy}
              >
                Archive
              </button>
            )}
          </div>
        </div>

        <div className="form-grid">
          <div>
            <strong>Canonical Product</strong>
            <p style={{ margin: '4px 0 0' }}>
              {offer.product ? `${offer.product.name} (${offer.product.model})` : offer.productId}
            </p>
          </div>
          <div>
            <strong>Vendor & Shop</strong>
            <p style={{ margin: '4px 0 0' }}>
              <Link href={`/admin/vendors/${offer.sellerProfileId}`}>
                {offer.sellerProfile?.shopName ?? offer.sellerProfileId}
              </Link>
              {offer.shop ? ` · ${offer.shop.name}` : ' · No shop'}
            </p>
          </div>
          <div>
            <strong>Price & Stock</strong>
            <p style={{ margin: '4px 0 0' }}>
              {formatKes(offer.priceMinor)} · {offer.stockQuantity} in stock
            </p>
          </div>
          <div>
            <strong>Condition</strong>
            <p style={{ margin: '4px 0 0' }}>{formatConditionLabel(offer.condition)}</p>
          </div>
          <div>
            <strong>Warranty</strong>
            <p style={{ margin: '4px 0 0' }}>
              {formatWarranty(
                offer.warrantyType,
                offer.warrantyDurationMonths,
                offer.warrantyDescription,
              )}
            </p>
          </div>
          <div>
            <strong>Return Policy</strong>
            <p style={{ margin: '4px 0 0' }}>
              {formatReturnPolicy(
                offer.returnPolicyType,
                offer.returnWindowDays,
                offer.returnPolicyDescription,
              )}
            </p>
          </div>
          {offer.offerDescription && (
            <div className="form-field-full">
              <strong>Vendor Notes</strong>
              <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>{offer.offerDescription}</p>
            </div>
          )}
          {offer.rejectionReason && (
            <div className="form-field-full">
              <strong>Rejection Reason</strong>
              <p style={{ margin: '4px 0 0', color: 'var(--danger)' }}>{offer.rejectionReason}</p>
            </div>
          )}
          {offer.suspensionReason && (
            <div className="form-field-full">
              <strong>Suspension Reason</strong>
              <p style={{ margin: '4px 0 0', color: 'var(--danger)' }}>{offer.suspensionReason}</p>
            </div>
          )}
        </div>
      </section>

      {offer.media && offer.media.length > 0 && (
        <section className="panel" style={{ marginTop: '20px' }}>
          <div className="panel-header">
            <h2 className="panel-title">Associated Offer Media ({offer.media.length})</h2>
          </div>
          <div className="media-grid">
            {offer.media.map((m) => (
              <div key={m.id} className="media-card">
                <div className="media-thumb">
                  <Image
                    src={m.url}
                    alt={m.altText ?? 'Offer image'}
                    fill
                    style={{ objectFit: 'cover' }}
                    unoptimized
                  />
                </div>
                <div className="media-card-body">
                  <StatusBadge status={m.moderationStatus} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <ConfirmDialog
        open={dialog !== null}
        title={`Confirm Offer ${dialog ?? ''}`}
        description={`Proceed with "${dialog}" on offer ${offer.vendorSku}?`}
        confirmLabel={dialog ? dialog.charAt(0).toUpperCase() + dialog.slice(1) : 'Confirm'}
        tone={dialog === 'reject' || dialog === 'suspend' ? 'danger' : 'primary'}
        requireReason={requiresReason}
        optionalReason={!requiresReason}
        reasonLabel={requiresReason ? 'Moderation reason' : 'Note (optional)'}
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={handleDecision}
      />
    </div>
  );
}
