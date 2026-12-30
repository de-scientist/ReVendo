'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  type EntityMediaItem,
  type MediaListResponse,
  type ProductOfferCondition,
  type ReturnPolicyType,
  UpdateOfferRequestSchema,
  type VendorOfferResponse,
  type WarrantyType,
} from '@revendo/contracts';
import { ConfirmDialog } from '../../../../src/components/ui/ConfirmDialog';
import { AlertBanner, LoadingState } from '../../../../src/components/ui/States';
import { StatusBadge } from '../../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi } from '../../../../src/lib/browser-api';
import { formatKes, formatMinorToKesInput, parseKesToMinor } from '../../../../src/lib/format';

export default function VendorOfferDetailPage() {
  const { offerId } = useParams<{ offerId: string }>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [offer, setOffer] = useState<VendorOfferResponse | null>(null);
  const [availableMedia, setAvailableMedia] = useState<MediaListResponse['data']>([]);
  const [attachMediaId, setAttachMediaId] = useState('');
  const [confirmArchive, setConfirmArchive] = useState(false);

  // Editable fields
  const [condition, setCondition] = useState<ProductOfferCondition>('NEW');
  const [priceKes, setPriceKes] = useState('');
  const [stockQuantity, setStockQuantity] = useState('0');
  const [vendorSku, setVendorSku] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [warrantyType, setWarrantyType] = useState<WarrantyType>('SELLER');
  const [warrantyMonths, setWarrantyMonths] = useState('');
  const [warrantyDescription, setWarrantyDescription] = useState('');
  const [returnPolicyType, setReturnPolicyType] = useState<ReturnPolicyType>('ACCEPTED');
  const [returnWindowDays, setReturnWindowDays] = useState('');
  const [returnPolicyDescription, setReturnPolicyDescription] = useState('');

  const populate = (o: VendorOfferResponse) => {
    setCondition(o.condition);
    setPriceKes(formatMinorToKesInput(o.priceMinor));
    setStockQuantity(String(o.stockQuantity));
    setVendorSku(o.vendorSku);
    setTitle(o.offerTitle ?? '');
    setDescription(o.offerDescription ?? '');
    setWarrantyType(o.warrantyType);
    setWarrantyMonths(o.warrantyDurationMonths ? String(o.warrantyDurationMonths) : '');
    setWarrantyDescription(o.warrantyDescription ?? '');
    setReturnPolicyType(o.returnPolicyType);
    setReturnWindowDays(o.returnWindowDays ? String(o.returnWindowDays) : '');
    setReturnPolicyDescription(o.returnPolicyDescription ?? '');
  };

  const loadOffer = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [offerRes, mediaRes] = await Promise.all([
        browserApi<VendorOfferResponse>(`/vendors/me/offers/${offerId}`),
        browserApi<MediaListResponse>(
          '/media?page=1&pageSize=100&purpose=OFFER_IMAGE&lifecycleStatus=READY',
        ),
      ]);
      setOffer(offerRes);
      populate(offerRes);
      setAvailableMedia(mediaRes.data);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load offer.');
    } finally {
      setLoading(false);
    }
  }, [offerId]);

  useEffect(() => {
    void loadOffer();
  }, [loadOffer]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const priceMinor = parseKesToMinor(priceKes);
    if (!priceMinor || priceMinor === '0') {
      setError('Enter a valid positive price in KES.');
      return;
    }

    const stockNum = Number.parseInt(stockQuantity, 10);
    if (Number.isNaN(stockNum) || stockNum < 0) {
      setError('Stock quantity must be a whole non-negative integer.');
      return;
    }
    const reservedQty = offer?.reservedQuantity ?? 0;
    if (stockNum < reservedQty) {
      setError(
        `Physical stock (${stockNum}) cannot be reduced below active reserved stock (${reservedQty}).`,
      );
      return;
    }

    const payload = {
      vendorSku,
      condition,
      priceMinor,
      stockQuantity: stockNum,
      offerTitle: title.trim() || null,
      offerDescription: description.trim() || null,
      warrantyType,
      warrantyDurationMonths:
        warrantyType === 'MANUFACTURER' || warrantyType === 'SELLER'
          ? Number.parseInt(warrantyMonths, 10) || 1
          : null,
      warrantyDescription: warrantyDescription.trim() || null,
      returnPolicyType,
      returnWindowDays:
        returnPolicyType === 'ACCEPTED' || returnPolicyType === 'CONDITIONAL'
          ? Number.parseInt(returnWindowDays, 10) || 7
          : null,
      returnPolicyDescription: returnPolicyDescription.trim() || null,
    };

    const parsed = UpdateOfferRequestSchema.safeParse(payload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid offer details.');
      return;
    }

    setBusy(true);
    try {
      const updated = await browserApi<VendorOfferResponse>(`/vendors/me/offers/${offerId}`, {
        method: 'PATCH',
        body: parsed.data,
      });
      setOffer(updated);
      populate(updated);
      setSuccess('Offer changes saved.');
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to save offer.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitModeration = async () => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await browserApi<VendorOfferResponse>(
        `/vendors/me/offers/${offerId}/submit`,
        { method: 'POST', body: {} },
      );
      setOffer(updated);
      setSuccess('Offer submitted for administrator moderation.');
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to submit offer.');
    } finally {
      setBusy(false);
    }
  };

  const handleArchive = async (reason?: string) => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await browserApi<VendorOfferResponse>(
        `/vendors/me/offers/${offerId}/archive`,
        { method: 'POST', body: reason ? { reason } : {} },
      );
      setOffer(updated);
      setConfirmArchive(false);
      setSuccess('Offer archived.');
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to archive offer.');
    } finally {
      setBusy(false);
    }
  };

  const handleAttachMedia = async () => {
    if (!attachMediaId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await browserApi<EntityMediaItem[]>(`/vendors/me/offers/${offerId}/media`, {
        method: 'POST',
        body: { mediaAssetId: attachMediaId },
      });
      setAttachMediaId('');
      setSuccess('Image attached to offer.');
      await loadOffer();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to attach media.');
    } finally {
      setBusy(false);
    }
  };

  const handleDetachMedia = async (mediaId: string) => {
    setBusy(true);
    setError(null);
    try {
      await browserApi(`/vendors/me/offers/${offerId}/media/${mediaId}`, {
        method: 'DELETE',
      });
      setSuccess('Image detached from offer.');
      await loadOffer();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to detach media.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState label="Loading offer details…" />;
  if (!offer) return <AlertBanner tone="danger" message={error ?? 'Offer not found.'} />;

  const canSubmit = offer.status === 'DRAFT' || offer.status === 'REJECTED';
  const canArchive = offer.status !== 'ARCHIVED';
  const isArchived = offer.status === 'ARCHIVED';

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>{offer.product?.name ?? 'Product Offer'}</h1>
          <p>
            SKU: <code>{offer.vendorSku}</code> · Current Price: {formatKes(offer.priceMinor)}
          </p>
        </div>
        <div className="form-actions">
          <StatusBadge status={offer.status} />
          <Link href="/vendor/products" className="btn btn-secondary btn-sm">
            Back to Offers
          </Link>
        </div>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}
      {success && <AlertBanner tone="success" message={success} />}

      {offer.status === 'REJECTED' && offer.rejectionReason && (
        <AlertBanner
          tone="danger"
          title="Moderation Rejected"
          message={`${offer.rejectionReason} — Update your offer and resubmit for review.`}
        />
      )}

      {offer.status === 'SUSPENDED' && offer.suspensionReason && (
        <AlertBanner
          tone="danger"
          title="Offer Suspended"
          message={offer.suspensionReason}
        />
      )}

      <section className="panel" style={{ marginBottom: '20px' }}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Canonical Product (Centrally Managed)</h2>
            <p className="panel-subtitle">
              Shared marketplace product identity. These fields are read-only and managed by
              administrators.
            </p>
          </div>
          <Link href={`/products/${offer.product.slug}`} className="btn btn-secondary btn-sm">
            View Public Product
          </Link>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '12px',
            fontSize: '0.9rem',
          }}
        >
          <div>
            <div style={{ color: 'var(--muted)', fontSize: '0.78rem' }}>Product Name</div>
            <strong>{offer.product.name}</strong>
          </div>
          <div>
            <div style={{ color: 'var(--muted)', fontSize: '0.78rem' }}>Brand & Model</div>
            <strong>
              {offer.product.brand.name} · {offer.product.model}
            </strong>
          </div>
          <div>
            <div style={{ color: 'var(--muted)', fontSize: '0.78rem' }}>Category</div>
            <strong>{offer.product.category.name}</strong>
          </div>
          <div>
            <div style={{ color: 'var(--muted)', fontSize: '0.78rem' }}>Inventory Snapshot</div>
            <strong>
              {offer.availableQuantity ?? Math.max(0, offer.stockQuantity - (offer.reservedQuantity ?? 0))}{' '}
              available
            </strong>
            <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
              {offer.stockQuantity} physical · {offer.reservedQuantity ?? 0} reserved
            </div>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Vendor Offer Attributes (Editable)</h2>
            <p className="panel-subtitle">
              Commercial terms, pricing, and physical stock owned by your shop ({offer.shop.name}).
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="form-stack">
          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="ed-cond" className="form-label">
                Condition
              </label>
              <select
                id="ed-cond"
                className="form-select"
                value={condition}
                onChange={(e) => setCondition(e.target.value as ProductOfferCondition)}
                disabled={isArchived || busy}
              >
                <option value="NEW">New</option>
                <option value="OPEN_BOX">Open Box</option>
                <option value="REFURBISHED">Refurbished</option>
                <option value="USED">Used</option>
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="ed-sku" className="form-label">
                Vendor SKU
              </label>
              <input
                id="ed-sku"
                className="form-input"
                value={vendorSku}
                onChange={(e) => setVendorSku(e.target.value)}
                disabled={isArchived || busy}
              />
            </div>

            <div className="form-field">
              <label htmlFor="ed-price" className="form-label">
                Price (KES)
              </label>
              <input
                id="ed-price"
                className="form-input"
                value={priceKes}
                onChange={(e) => setPriceKes(e.target.value)}
                disabled={isArchived || busy}
              />
            </div>

            <div className="form-field">
              <label htmlFor="ed-stock" className="form-label">
                Physical Stock Quantity
              </label>
              <input
                id="ed-stock"
                type="number"
                min={offer.reservedQuantity ?? 0}
                className="form-input"
                value={stockQuantity}
                onChange={(e) => setStockQuantity(e.target.value)}
                disabled={isArchived || busy}
              />
              <span className="form-hint">
                Reserved: {offer.reservedQuantity ?? 0} · Available:{' '}
                {offer.availableQuantity ??
                  Math.max(0, offer.stockQuantity - (offer.reservedQuantity ?? 0))}
              </span>
            </div>

            <div className="form-field form-field-full">
              <label htmlFor="ed-title" className="form-label">
                Headline (optional)
              </label>
              <input
                id="ed-title"
                className="form-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={isArchived || busy}
              />
            </div>

            <div className="form-field form-field-full">
              <label htmlFor="ed-desc" className="form-label">
                Notes / Description (optional)
              </label>
              <textarea
                id="ed-desc"
                className="form-textarea"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={isArchived || busy}
              />
            </div>
          </div>

          <div className="form-actions">
            {!isArchived && (
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save Changes'}
              </button>
            )}
            {canSubmit && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleSubmitModeration}
                disabled={busy}
              >
                Submit for Moderation
              </button>
            )}
            {canArchive && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => setConfirmArchive(true)}
                disabled={busy}
              >
                Archive Offer
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="panel" style={{ marginTop: '20px' }}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Offer Media ({offer.media?.length ?? 0})</h2>
            <p className="panel-subtitle">
              Attach OFFER_IMAGE assets from your <Link href="/vendor/media">Media Library</Link>.
            </p>
          </div>
        </div>

        <div className="filter-bar">
          <div className="form-field" style={{ flex: 1, minWidth: '220px' }}>
            <label htmlFor="attach-offer-media" className="form-label">
              Attach Ready Offer Image
            </label>
            <select
              id="attach-offer-media"
              className="form-select"
              value={attachMediaId}
              onChange={(e) => setAttachMediaId(e.target.value)}
              disabled={isArchived || busy}
            >
              <option value="">Select an OFFER_IMAGE asset…</option>
              {availableMedia.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.originalFilename} ({m.moderationStatus})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleAttachMedia}
            disabled={!attachMediaId || isArchived || busy}
          >
            Attach Image
          </button>
        </div>

        {offer.media && offer.media.length > 0 && (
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
                  {!isArchived && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => void handleDetachMedia(m.id)}
                      disabled={busy}
                    >
                      Detach
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmArchive}
        title="Archive Offer"
        description="Archiving removes this offer from public visibility."
        confirmLabel="Archive Offer"
        tone="danger"
        optionalReason
        reasonLabel="Reason (optional)"
        busy={busy}
        onCancel={() => setConfirmArchive(false)}
        onConfirm={handleArchive}
      />
    </div>
  );
}
