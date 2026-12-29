'use client';

import Image from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MEDIA_MAX_FILE_SIZE_BYTES,
  type MediaAssetResponse,
  type MediaDeleteResponse,
  type MediaListResponse,
  type MediaPurpose,
  type UploadAuthorizationResponse,
} from '@revendo/contracts';
import { ConfirmDialog } from '../../../src/components/ui/ConfirmDialog';
import { AlertBanner, EmptyState, LoadingState } from '../../../src/components/ui/States';
import { StatusBadge } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi, buildQs } from '../../../src/lib/browser-api';

export default function VendorMediaPage() {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<MediaAssetResponse[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [purposeFilter, setPurposeFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Upload state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadPurpose, setUploadPurpose] = useState<MediaPurpose>('OFFER_IMAGE');
  const [altText, setAltText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadStage, setUploadStage] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  // Delete dialog
  const [deleteTarget, setDeleteTarget] = useState<MediaAssetResponse | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadMedia = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildQs({
        page,
        pageSize: 12,
        purpose: purposeFilter || undefined,
      });
      const res = await browserApi<MediaListResponse>(`/media${qs}`);
      setItems(res.data);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load media library.');
    } finally {
      setLoading(false);
    }
  }, [page, purposeFilter]);

  useEffect(() => {
    void loadMedia();
  }, [loadMedia]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setSelectedFile(file);
    setError(null);
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!selectedFile) {
      setError('Please select an image file (JPEG, PNG, or WebP).');
      return;
    }
    if (!ALLOWED_IMAGE_MIME_TYPES.includes(selectedFile.type as (typeof ALLOWED_IMAGE_MIME_TYPES)[number])) {
      setError('Unsupported file type. Only JPEG, PNG, and WebP images are allowed.');
      return;
    }
    if (selectedFile.size <= 0 || selectedFile.size > MEDIA_MAX_FILE_SIZE_BYTES) {
      setError('File size must be between 1 byte and 5 MiB.');
      return;
    }

    setUploading(true);
    try {
      setUploadStage('1/3 Requesting upload authorization…');
      const auth = await browserApi<UploadAuthorizationResponse>('/media/upload-authorizations', {
        method: 'POST',
        body: {
          purpose: uploadPurpose,
          mimeType: selectedFile.type,
          fileSizeBytes: selectedFile.size,
          originalFilename: selectedFile.name,
          ...(altText.trim() ? { altText: altText.trim() } : {}),
        },
      });

      setUploadStage('2/3 Uploading binary image…');
      if (auth.upload.method === 'PUT') {
        const buf = await selectedFile.arrayBuffer();
        const relativePath = auth.upload.url.replace(/^https?:\/\/[^/]+\/api\/v1/, '');
        await browserApi<MediaAssetResponse>(relativePath, {
          method: 'PUT',
          headers: auth.upload.headers,
          rawBody: buf,
          contentType: selectedFile.type,
        });
      } else {
        const formData = new FormData();
        if (auth.upload.fields) {
          for (const [k, v] of Object.entries(auth.upload.fields)) {
            formData.append(k, v);
          }
        }
        formData.append('file', selectedFile);
        const uploadRes = await fetch(auth.upload.url, {
          method: 'POST',
          body: formData,
        });
        if (!uploadRes.ok) {
          throw new Error(`Provider upload failed (${uploadRes.status})`);
        }
      }

      setUploadStage('3/3 Verifying image dimensions & checksum…');
      await browserApi<MediaAssetResponse>(`/media/${auth.media.id}/confirm`, {
        method: 'POST',
        body: altText.trim() ? { altText: altText.trim() } : {},
      });

      setSuccess(
        'Upload verified and queued for moderation. Note: media becomes publicly visible only after moderation approval.',
      );
      setSelectedFile(null);
      setAltText('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadMedia();
    } catch (err) {
      setError(
        err instanceof BrowserApiError || err instanceof Error
          ? err.message
          : 'Media upload failed. You can retry with a valid image.',
      );
    } finally {
      setUploading(false);
      setUploadStage(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await browserApi<MediaDeleteResponse>(`/media/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      setDeleteTarget(null);
      setSuccess('Media deletion requested.');
      await loadMedia();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to delete media asset.');
    } finally {
      setDeleting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 12));

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Media Library</h1>
          <p>Upload and manage images for your shop branding and product offers.</p>
        </div>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}
      {success && <AlertBanner tone="success" message={success} />}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Upload New Image</h2>
            <p className="panel-subtitle">
              JPEG, PNG, or WebP up to 5 MiB (64×64 to 6000×6000 px). All uploads undergo server
              verification and moderation.
            </p>
          </div>
        </div>

        <form onSubmit={handleUpload} className="form-stack">
          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="media-purpose" className="form-label">
                Media Purpose<span className="required-mark">*</span>
              </label>
              <select
                id="media-purpose"
                className="form-select"
                value={uploadPurpose}
                onChange={(e) => setUploadPurpose(e.target.value as MediaPurpose)}
                disabled={uploading}
              >
                <option value="OFFER_IMAGE">Offer Image</option>
                <option value="SHOP_LOGO">Shop Logo</option>
                <option value="SHOP_BANNER">Shop Banner</option>
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="media-alt" className="form-label">
                Alt Text (accessibility description)
              </label>
              <input
                id="media-alt"
                className="form-input"
                maxLength={280}
                placeholder="e.g. ThinkPad T14 Gen 3 front view"
                value={altText}
                onChange={(e) => setAltText(e.target.value)}
                disabled={uploading}
              />
            </div>

            <div className="form-field form-field-full">
              <label htmlFor="media-file" className="form-label">
                Image File<span className="required-mark">*</span>
              </label>
              <input
                ref={fileInputRef}
                id="media-file"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="form-input"
                onChange={handleFileChange}
                disabled={uploading}
              />
            </div>
          </div>

          {uploadStage && (
            <AlertBanner tone="info" message={uploadStage} />
          )}

          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={uploading || !selectedFile}>
              {uploading ? 'Uploading…' : 'Upload & Verify Image'}
            </button>
          </div>
        </form>
      </section>

      <section className="panel" style={{ marginTop: '20px' }}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Your Uploaded Assets ({total})</h2>
          </div>
          <div className="filter-bar" style={{ marginBottom: 0 }}>
            <select
              aria-label="Filter by purpose"
              className="form-select"
              value={purposeFilter}
              onChange={(e) => {
                setPurposeFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All purposes</option>
              <option value="OFFER_IMAGE">Offer Images</option>
              <option value="SHOP_LOGO">Shop Logos</option>
              <option value="SHOP_BANNER">Shop Banners</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading media assets…" />
        ) : items.length === 0 ? (
          <EmptyState
            title="No media assets found"
            description="Upload your first image above to attach it to your shop or product offers."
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
                        {item.lifecycleStatus === 'READY'
                          ? 'Awaiting moderation approval'
                          : item.lifecycleStatus.replace(/_/g, ' ')}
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
                      {item.purpose.replace(/_/g, ' ')}
                      {item.width && item.height ? ` · ${item.width}×${item.height}` : ''}
                    </div>
                    {item.moderationReason && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--danger)' }}>
                        Reason: {item.moderationReason}
                      </div>
                    )}
                    <div style={{ marginTop: 'auto', paddingTop: '8px' }}>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => setDeleteTarget(item)}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            {totalPages > 1 && (
              <div className="form-actions" style={{ marginTop: '20px', justifyContent: 'space-between' }}>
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
        open={Boolean(deleteTarget)}
        title="Delete Media Asset"
        description={`Request deletion of "${deleteTarget?.originalFilename ?? ''}"?`}
        confirmLabel="Delete Asset"
        tone="danger"
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
