'use client';

import Image from 'next/image';
import { useCallback, useEffect, useState } from 'react';
import type { AdminMediaAssetResponse, AdminMediaListResponse } from '@revendo/contracts';
import { ConfirmDialog } from '../../../src/components/ui/ConfirmDialog';
import { AlertBanner, EmptyState, LoadingState } from '../../../src/components/ui/States';
import { StatusBadge } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi, buildQs } from '../../../src/lib/browser-api';

type MediaAction = 'approve' | 'reject' | 'remove';

export default function AdminMediaModerationPage() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [items, setItems] = useState<AdminMediaAssetResponse[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [moderationStatus, setModerationStatus] = useState('PENDING_REVIEW');
  const [purpose, setPurpose] = useState('');
  const [dialog, setDialog] = useState<{ item: AdminMediaAssetResponse; action: MediaAction } | null>(
    null,
  );

  const loadMedia = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildQs({
        page,
        pageSize: 12,
        moderationStatus: moderationStatus || undefined,
        purpose: purpose || undefined,
      });
      const res = await browserApi<AdminMediaListResponse>(`/admin/media${qs}`);
      setItems(res.data);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load media queue.');
    } finally {
      setLoading(false);
    }
  }, [page, moderationStatus, purpose]);

  useEffect(() => {
    void loadMedia();
  }, [loadMedia]);

  const handleDecision = async (reason?: string) => {
    if (!dialog) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await browserApi<AdminMediaAssetResponse>(
        `/admin/media/${dialog.item.id}/${dialog.action}`,
        {
          method: 'POST',
          body: reason ? { reason } : {},
        },
      );
      setSuccess(`Media "${dialog.item.originalFilename}" ${dialog.action}d.`);
      setDialog(null);
      await loadMedia();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Media moderation failed.');
    } finally {
      setBusy(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 12));

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Media Moderation</h1>
          <p>Review uploaded vendor and catalogue images before public visibility.</p>
        </div>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}
      {success && <AlertBanner tone="success" message={success} />}

      <section className="panel">
        <div className="filter-bar">
          <div className="form-field" style={{ minWidth: '180px' }}>
            <label htmlFor="med-mod-status" className="form-label">
              Moderation Status
            </label>
            <select
              id="med-mod-status"
              className="form-select"
              value={moderationStatus}
              onChange={(e) => {
                setModerationStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              <option value="PENDING_REVIEW">Pending Review</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
              <option value="REMOVED">Removed</option>
            </select>
          </div>

          <div className="form-field" style={{ minWidth: '180px' }}>
            <label htmlFor="med-purpose" className="form-label">
              Purpose
            </label>
            <select
              id="med-purpose"
              className="form-select"
              value={purpose}
              onChange={(e) => {
                setPurpose(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All purposes</option>
              <option value="OFFER_IMAGE">Offer Image</option>
              <option value="PRODUCT_IMAGE">Product Image</option>
              <option value="SHOP_LOGO">Shop Logo</option>
              <option value="SHOP_BANNER">Shop Banner</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading media moderation queue…" />
        ) : items.length === 0 ? (
          <EmptyState
            title="No media items found"
            description="No uploaded media assets match your current filters."
          />
        ) : (
          <>
            <div className="media-grid">
              {items.map((item) => (
                <article key={item.id} className="media-card">
                  <div className="media-thumb">
                    {item.publicUrl ? (
                      <Image
                        src={item.publicUrl}
                        alt={item.altText ?? item.originalFilename}
                        fill
                        style={{ objectFit: 'cover' }}
                        unoptimized
                      />
                    ) : (
                      <span style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
                        {item.lifecycleStatus}
                      </span>
                    )}
                  </div>
                  <div className="media-card-body">
                    <strong style={{ fontSize: '0.88rem', wordBreak: 'break-word' }}>
                      {item.originalFilename}
                    </strong>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <StatusBadge status={item.lifecycleStatus} />
                      <StatusBadge status={item.moderationStatus} />
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                      {item.purpose} · {item.mimeType}
                      {item.width && item.height ? ` · ${item.width}×${item.height}` : ''}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                      Attachments: {item.attachmentCounts.offers} offers,{' '}
                      {item.attachmentCounts.products} products,{' '}
                      {item.attachmentCounts.shopLogos + item.attachmentCounts.shopBanners} shop
                    </div>
                    <div className="table-actions" style={{ marginTop: 'auto', paddingTop: '8px' }}>
                      {item.moderationStatus === 'PENDING_REVIEW' &&
                        item.lifecycleStatus === 'READY' && (
                          <>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => setDialog({ item, action: 'approve' })}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => setDialog({ item, action: 'reject' })}
                            >
                              Reject
                            </button>
                          </>
                        )}
                      {item.moderationStatus === 'APPROVED' && (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => setDialog({ item, action: 'remove' })}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>

            {totalPages > 1 && (
              <div
                className="form-actions"
                style={{ marginTop: '16px', justifyContent: 'space-between' }}
              >
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </button>
                <span style={{ fontSize: '0.88rem', color: 'var(--muted)' }}>
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <ConfirmDialog
        open={dialog !== null}
        title={`Confirm Media ${dialog?.action ?? ''}`}
        description={`Proceed with "${dialog?.action}" for "${dialog?.item.originalFilename}"?`}
        confirmLabel={
          dialog ? dialog.action.charAt(0).toUpperCase() + dialog.action.slice(1) : 'Confirm'
        }
        tone={dialog?.action === 'approve' ? 'primary' : 'danger'}
        requireReason={dialog?.action === 'reject' || dialog?.action === 'remove'}
        optionalReason={dialog?.action === 'approve'}
        reasonLabel="Moderation reason"
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={handleDecision}
      />
    </div>
  );
}
