'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  CreateShopRequestSchema,
  type MediaListResponse,
  type VendorApplicationResponse,
  type VendorShopResponse,
} from '@revendo/contracts';
import { ConfirmDialog } from '../../../src/components/ui/ConfirmDialog';
import { AlertBanner, LoadingState } from '../../../src/components/ui/States';
import { StatusBadge } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi } from '../../../src/lib/browser-api';

export default function VendorShopPage() {
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [shop, setShop] = useState<VendorShopResponse | null>(null);
  const [application, setApplication] = useState<VendorApplicationResponse | null>(null);
  const [mediaAssets, setMediaAssets] = useState<MediaListResponse['data']>([]);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [county, setCounty] = useState('');
  const [town, setTown] = useState('');
  const [publicEmail, setPublicEmail] = useState('');
  const [publicPhone, setPublicPhone] = useState('');

  const [selectedLogoId, setSelectedLogoId] = useState('');
  const [selectedBannerId, setSelectedBannerId] = useState('');
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  const populateForm = (s: VendorShopResponse) => {
    setName(s.name);
    setSlug(s.slug);
    setShortDescription(s.shortDescription ?? '');
    setDescription(s.description ?? '');
    setCounty(s.county ?? '');
    setTown(s.town ?? '');
    setPublicEmail(s.publicEmail ?? '');
    setPublicPhone(s.publicPhone ?? '');
    setSelectedLogoId(s.logoMediaId ?? '');
    setSelectedBannerId(s.bannerMediaId ?? '');
  };

  const loadShop = useCallback(async () => {
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const [shopRes, mediaRes, appRes] = await Promise.all([
        browserApi<VendorShopResponse>('/vendors/me/shop').catch((err) => {
          if (err instanceof BrowserApiError && err.status === 404) return null;
          throw err;
        }),
        browserApi<MediaListResponse>('/media?page=1&pageSize=100&lifecycleStatus=READY'),
        browserApi<VendorApplicationResponse>('/vendors/me/application').catch((err) => {
          if (err instanceof BrowserApiError && (err.status === 404 || err.status === 403)) return null;
          throw err;
        }),
      ]);
      setShop(shopRes);
      setApplication(appRes);
      if (shopRes) populateForm(shopRes);
      setMediaAssets(mediaRes.data);
    } catch (err) {
      if (err instanceof BrowserApiError && err.status === 403) {
        setForbidden(true);
      } else {
        setError(err instanceof BrowserApiError ? err.message : 'Unable to load shop details.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadShop();
  }, [loadShop]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const payload = {
      ...(name.trim() ? { name: name.trim() } : {}),
      ...(slug.trim() ? { slug: slug.trim() } : {}),
      shortDescription: shortDescription.trim() || null,
      description: description.trim() || null,
      county: county.trim() || null,
      town: town.trim() || null,
      publicEmail: publicEmail.trim() || null,
      publicPhone: publicPhone.trim() || null,
    };

    const parsed = CreateShopRequestSchema.safeParse(payload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid shop details.');
      return;
    }

    setBusy(true);
    try {
      const updated = shop
        ? await browserApi<VendorShopResponse>('/vendors/me/shop', {
            method: 'PATCH',
            body: parsed.data,
          })
        : await browserApi<VendorShopResponse>('/vendors/me/shop', {
            method: 'POST',
            body: parsed.data,
          });
      setShop(updated);
      populateForm(updated);
      setSuccess(shop ? 'Shop changes saved.' : 'Shop initialized in Draft status.');
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to save shop.');
    } finally {
      setBusy(false);
    }
  };

  const handlePublish = async () => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await browserApi<VendorShopResponse>('/vendors/me/shop/publish', {
        method: 'POST',
        body: {},
      });
      setShop(updated);
      setConfirmPublish(false);
      setSuccess('Shop published! Your storefront is now visible in the public marketplace.');
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Failed to publish shop.');
    } finally {
      setBusy(false);
    }
  };

  const handleClose = async (reason?: string) => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await browserApi<VendorShopResponse>('/vendors/me/shop/close', {
        method: 'POST',
        body: reason ? { reason } : {},
      });
      setShop(updated);
      setConfirmClose(false);
      setSuccess('Shop closed.');
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Failed to close shop.');
    } finally {
      setBusy(false);
    }
  };

  const handleAttachBrandMedia = async (kind: 'logo' | 'banner') => {
    const mediaAssetId = kind === 'logo' ? selectedLogoId : selectedBannerId;
    if (!mediaAssetId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await browserApi(`/vendors/me/shop/${kind}`, {
        method: 'PUT',
        body: { mediaAssetId },
      });
      setSuccess(`Shop ${kind} updated.`);
      await loadShop();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : `Failed to attach shop ${kind}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleDetachBrandMedia = async (kind: 'logo' | 'banner') => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await browserApi(`/vendors/me/shop/${kind}`, { method: 'DELETE' });
      setSuccess(`Shop ${kind} removed.`);
      await loadShop();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : `Failed to remove shop ${kind}.`);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <LoadingState label="Loading shop configuration…" />;
  }

  if (forbidden) {
    return (
      <AlertBanner
        tone="warning"
        title="Vendor approval required"
        message="You must be an approved vendor before managing a shop."
        action={
          <Link href="/vendor/onboarding" className="btn btn-primary btn-sm">
            Go to Onboarding
          </Link>
        }
      />
    );
  }

  const logoOptions = mediaAssets.filter((m) => m.purpose === 'SHOP_LOGO');
  const bannerOptions = mediaAssets.filter((m) => m.purpose === 'SHOP_BANNER');
  const isLocked = shop?.status === 'SUSPENDED' || shop?.status === 'CLOSED';

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>My Shop</h1>
          <p>Configure your public storefront profile, location, branding, and publication status.</p>
        </div>
        {shop && (
          <div className="form-actions">
            <StatusBadge status={shop.status} />
            {shop.status === 'ACTIVE' && (
              <Link href={`/shops/${shop.slug}`} className="btn btn-secondary btn-sm">
                View Public Shop
              </Link>
            )}
          </div>
        )}
      </div>

      {error && <AlertBanner tone="danger" message={error} />}
      {success && <AlertBanner tone="success" message={success} />}

      {shop?.status === 'SUSPENDED' && (
        <AlertBanner
          tone="danger"
          title="Shop suspended"
          message={`${shop.suspensionReason ?? 'Your shop has been suspended by an administrator.'} Suspended shops cannot be reactivated by vendors; contact marketplace administration.`}
        />
      )}

      {shop?.status === 'CLOSED' && (
        <AlertBanner
          tone="warning"
          title="Shop closed"
          message="Your shop is closed and hidden from the public marketplace. Closed shops cannot be reopened independently."
        />
      )}

      {application && (
        <section className="panel" style={{ marginBottom: '20px' }}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Approved Business Profile</h2>
              <p className="panel-subtitle">
                Centrally verified seller information from your approved vendor application.
              </p>
            </div>
            <StatusBadge status={application.status} />
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '12px',
              fontSize: '0.9rem',
            }}
          >
            <div>
              <div style={{ color: 'var(--muted)', fontSize: '0.78rem' }}>Legal / Business Name</div>
              <strong>{application.businessName}</strong>
            </div>
            <div>
              <div style={{ color: 'var(--muted)', fontSize: '0.78rem' }}>Registered Location</div>
              <strong>
                {application.town}, {application.county}
              </strong>
              <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                {application.businessLocation}
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--muted)', fontSize: '0.78rem' }}>Registration Number</div>
              <strong>{application.businessRegistrationNumber ?? 'Not provided'}</strong>
            </div>
            <div>
              <div style={{ color: 'var(--muted)', fontSize: '0.78rem' }}>Approval & Shop Lifecycle</div>
              <strong>
                {application.reviewedAt
                  ? `Approved ${new Date(application.reviewedAt).toLocaleDateString('en-KE')}`
                  : 'Approved'}
              </strong>
              {shop && (
                <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                  Shop created {new Date(shop.createdAt).toLocaleDateString('en-KE')}
                  {shop.publishedAt
                    ? ` · Published ${new Date(shop.publishedAt).toLocaleDateString('en-KE')}`
                    : ''}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">{shop ? 'Shop Profile & Contact' : 'Initialize Your Shop'}</h2>
            <p className="panel-subtitle">
              {shop
                ? 'Update your storefront details. Publishing requires name, slug, and active vendor status.'
                : 'Create your shop draft. Leave fields blank to prefill from your approved vendor profile.'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="form-stack">
          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="shop-name" className="form-label">
                Shop Name
              </label>
              <input
                id="shop-name"
                className="form-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={isLocked || busy}
              />
            </div>

            <div className="form-field">
              <label htmlFor="shop-slug" className="form-label">
                Shop URL Slug
              </label>
              <input
                id="shop-slug"
                className="form-input"
                placeholder="nairobi-tech-hub"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                disabled={isLocked || busy}
              />
              <span className="form-hint">
                Lowercase letters, numbers, and hyphens.
                {shop?.status === 'ACTIVE'
                  ? ' Changing the slug updates your public storefront URL (/shops/' + shop.slug + ').'
                  : ''}
              </span>
            </div>

            <div className="form-field">
              <label htmlFor="shop-county" className="form-label">
                County
              </label>
              <input
                id="shop-county"
                className="form-input"
                value={county}
                onChange={(e) => setCounty(e.target.value)}
                disabled={isLocked || busy}
              />
            </div>

            <div className="form-field">
              <label htmlFor="shop-town" className="form-label">
                Town / Area
              </label>
              <input
                id="shop-town"
                className="form-input"
                value={town}
                onChange={(e) => setTown(e.target.value)}
                disabled={isLocked || busy}
              />
            </div>

            <div className="form-field">
              <label htmlFor="shop-email" className="form-label">
                Public Contact Email
              </label>
              <input
                id="shop-email"
                type="email"
                className="form-input"
                value={publicEmail}
                onChange={(e) => setPublicEmail(e.target.value)}
                disabled={isLocked || busy}
              />
            </div>

            <div className="form-field">
              <label htmlFor="shop-phone" className="form-label">
                Public Contact Phone
              </label>
              <input
                id="shop-phone"
                type="tel"
                placeholder="+2547XXXXXXXX"
                className="form-input"
                value={publicPhone}
                onChange={(e) => setPublicPhone(e.target.value)}
                disabled={isLocked || busy}
              />
            </div>

            <div className="form-field form-field-full">
              <label htmlFor="shop-short" className="form-label">
                Short Tagline
              </label>
              <input
                id="shop-short"
                className="form-input"
                maxLength={240}
                value={shortDescription}
                onChange={(e) => setShortDescription(e.target.value)}
                disabled={isLocked || busy}
              />
            </div>

            <div className="form-field form-field-full">
              <label htmlFor="shop-desc" className="form-label">
                Full Shop Description
              </label>
              <textarea
                id="shop-desc"
                className="form-textarea"
                maxLength={3000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={isLocked || busy}
              />
            </div>
          </div>

          <div className="form-actions">
            {!isLocked && (
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Saving…' : shop ? 'Save Draft Changes' : 'Initialize Shop'}
              </button>
            )}

            {shop && shop.status === 'DRAFT' && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmPublish(true)}
                disabled={busy}
              >
                Publish Shop
              </button>
            )}

            {shop && (shop.status === 'DRAFT' || shop.status === 'ACTIVE') && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => setConfirmClose(true)}
                disabled={busy}
              >
                Close Shop
              </button>
            )}
          </div>
        </form>
      </section>

      {shop && (
        <section className="panel" style={{ marginTop: '20px' }}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Shop Branding Media</h2>
              <p className="panel-subtitle">
                Attach approved or ready logo and banner assets from your{' '}
                <Link href="/vendor/media">Media Library</Link>.
              </p>
            </div>
          </div>

          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="shop-logo-select" className="form-label">
                Shop Logo
              </label>
              {shop.logoMedia?.url && (
                <div style={{ marginBottom: '8px' }}>
                  <Image
                    src={shop.logoMedia.url}
                    alt={shop.logoMedia.altText ?? 'Shop logo'}
                    width={96}
                    height={96}
                    style={{ borderRadius: '10px', objectFit: 'cover', border: '1px solid var(--border)' }}
                    unoptimized
                  />
                </div>
              )}
              <select
                id="shop-logo-select"
                className="form-select"
                value={selectedLogoId}
                onChange={(e) => setSelectedLogoId(e.target.value)}
                disabled={isLocked || busy}
              >
                <option value="">Select a SHOP_LOGO asset…</option>
                {logoOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.originalFilename} ({m.moderationStatus})
                  </option>
                ))}
              </select>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleAttachBrandMedia('logo')}
                  disabled={!selectedLogoId || isLocked || busy}
                >
                  Attach Logo
                </button>
                {shop.logoMediaId && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void handleDetachBrandMedia('logo')}
                    disabled={isLocked || busy}
                  >
                    Detach
                  </button>
                )}
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="shop-banner-select" className="form-label">
                Shop Banner
              </label>
              {shop.bannerMedia?.url && (
                <div style={{ marginBottom: '8px' }}>
                  <Image
                    src={shop.bannerMedia.url}
                    alt={shop.bannerMedia.altText ?? 'Shop banner'}
                    width={240}
                    height={96}
                    style={{ borderRadius: '10px', objectFit: 'cover', border: '1px solid var(--border)' }}
                    unoptimized
                  />
                </div>
              )}
              <select
                id="shop-banner-select"
                className="form-select"
                value={selectedBannerId}
                onChange={(e) => setSelectedBannerId(e.target.value)}
                disabled={isLocked || busy}
              >
                <option value="">Select a SHOP_BANNER asset…</option>
                {bannerOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.originalFilename} ({m.moderationStatus})
                  </option>
                ))}
              </select>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleAttachBrandMedia('banner')}
                  disabled={!selectedBannerId || isLocked || busy}
                >
                  Attach Banner
                </button>
                {shop.bannerMediaId && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void handleDetachBrandMedia('banner')}
                    disabled={isLocked || busy}
                  >
                    Detach
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {shop && (
        <section className="panel" style={{ marginTop: '20px' }}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Public Shop Preview</h2>
              <p className="panel-subtitle">
                Preview of your saved storefront information as presented in the marketplace.
              </p>
            </div>
            <StatusBadge status={shop.status} />
          </div>

          <div
            style={{
              border: '1px solid var(--border)',
              borderRadius: '12px',
              overflow: 'hidden',
              background: 'var(--color-surface)',
            }}
          >
            {shop.bannerMedia?.url && (
              <div style={{ position: 'relative', width: '100%', height: '140px', background: '#f1f5f9' }}>
                <Image
                  src={shop.bannerMedia.url}
                  alt={shop.bannerMedia.altText ?? `${shop.name} banner`}
                  fill
                  style={{ objectFit: 'cover' }}
                  unoptimized
                />
              </div>
            )}
            <div style={{ padding: '16px', display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'flex-start' }}>
              {shop.logoMedia?.url ? (
                <Image
                  src={shop.logoMedia.url}
                  alt={shop.logoMedia.altText ?? `${shop.name} logo`}
                  width={72}
                  height={72}
                  style={{ borderRadius: '12px', objectFit: 'cover', border: '1px solid var(--border)' }}
                  unoptimized
                />
              ) : (
                <div
                  style={{
                    width: '72px',
                    height: '72px',
                    borderRadius: '12px',
                    background: 'var(--color-surface-subtle)',
                    display: 'grid',
                    placeItems: 'center',
                    fontWeight: 700,
                    fontSize: '1.25rem',
                    color: 'var(--color-primary)',
                  }}
                >
                  {shop.name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div style={{ flex: 1, minWidth: '220px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                  <h3 style={{ margin: 0, fontSize: '1.15rem' }}>{shop.name}</h3>
                  <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                    /shops/{shop.slug}
                  </span>
                </div>
                {(shop.town || shop.county) && (
                  <div style={{ fontSize: '0.85rem', color: 'var(--muted)', marginTop: '2px' }}>
                    {[shop.town, shop.county].filter(Boolean).join(', ')}
                  </div>
                )}
                {shop.shortDescription && (
                  <p style={{ margin: '8px 0 0', fontWeight: 500, fontSize: '0.92rem' }}>
                    {shop.shortDescription}
                  </p>
                )}
                {shop.description && (
                  <p style={{ margin: '6px 0 0', fontSize: '0.86rem', color: 'var(--muted)' }}>
                    {shop.description}
                  </p>
                )}
                {(shop.publicEmail || shop.publicPhone) && (
                  <div style={{ marginTop: '10px', fontSize: '0.82rem', color: 'var(--muted)' }}>
                    {[shop.publicEmail, shop.publicPhone].filter(Boolean).join(' · ')}
                  </div>
                )}
              </div>
              <div>
                {shop.status === 'ACTIVE' ? (
                  <Link href={`/shops/${shop.slug}`} className="btn btn-secondary btn-sm">
                    Open Live Storefront
                  </Link>
                ) : (
                  <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                    Hidden from public ({shop.status})
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={confirmPublish}
        title="Publish Shop"
        description="Publishing makes your shop storefront publicly visible on ReVendo and enables your approved offers to appear in the catalogue."
        confirmLabel="Publish Shop"
        busy={busy}
        onCancel={() => setConfirmPublish(false)}
        onConfirm={handlePublish}
      />

      {shop && (
        <section className="panel" style={{ marginTop: '20px' }}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Public Shop Preview</h2>
              <p className="panel-subtitle">
                Preview of your saved storefront information as presented in the marketplace.
              </p>
            </div>
            <StatusBadge status={shop.status} />
          </div>

          <div
            style={{
              border: '1px solid var(--border)',
              borderRadius: '12px',
              overflow: 'hidden',
              background: 'var(--color-surface)',
            }}
          >
            {shop.bannerMedia?.url && (
              <div style={{ position: 'relative', width: '100%', height: '140px', background: '#f1f5f9' }}>
                <Image
                  src={shop.bannerMedia.url}
                  alt={shop.bannerMedia.altText ?? `${shop.name} banner`}
                  fill
                  style={{ objectFit: 'cover' }}
                  unoptimized
                />
              </div>
            )}
            <div style={{ padding: '16px', display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'flex-start' }}>
              {shop.logoMedia?.url ? (
                <Image
                  src={shop.logoMedia.url}
                  alt={shop.logoMedia.altText ?? `${shop.name} logo`}
                  width={72}
                  height={72}
                  style={{ borderRadius: '12px', objectFit: 'cover', border: '1px solid var(--border)' }}
                  unoptimized
                />
              ) : (
                <div
                  style={{
                    width: '72px',
                    height: '72px',
                    borderRadius: '12px',
                    background: 'var(--color-surface-subtle)',
                    display: 'grid',
                    placeItems: 'center',
                    fontWeight: 700,
                    fontSize: '1.25rem',
                    color: 'var(--color-primary)',
                  }}
                >
                  {shop.name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div style={{ flex: 1, minWidth: '220px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                  <h3 style={{ margin: 0, fontSize: '1.15rem' }}>{shop.name}</h3>
                  <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                    /shops/{shop.slug}
                  </span>
                </div>
                {(shop.town || shop.county) && (
                  <div style={{ fontSize: '0.85rem', color: 'var(--muted)', marginTop: '2px' }}>
                    {[shop.town, shop.county].filter(Boolean).join(', ')}
                  </div>
                )}
                {shop.shortDescription && (
                  <p style={{ margin: '8px 0 0', fontWeight: 500, fontSize: '0.92rem' }}>
                    {shop.shortDescription}
                  </p>
                )}
                {shop.description && (
                  <p style={{ margin: '6px 0 0', fontSize: '0.86rem', color: 'var(--muted)' }}>
                    {shop.description}
                  </p>
                )}
                {(shop.publicEmail || shop.publicPhone) && (
                  <div style={{ marginTop: '10px', fontSize: '0.82rem', color: 'var(--muted)' }}>
                    {[shop.publicEmail, shop.publicPhone].filter(Boolean).join(' · ')}
                  </div>
                )}
              </div>
              <div>
                {shop.status === 'ACTIVE' ? (
                  <Link href={`/shops/${shop.slug}`} className="btn btn-secondary btn-sm">
                    Open Live Storefront
                  </Link>
                ) : (
                  <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                    Hidden from public ({shop.status})
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={confirmClose}
        title="Close Shop"
        description="Closing your shop removes it from public visibility and hides all associated offers."
        confirmLabel="Close Shop"
        tone="danger"
        optionalReason
        reasonLabel="Closure reason (optional)"
        busy={busy}
        onCancel={() => setConfirmClose(false)}
        onConfirm={handleClose}
      />
    </div>
  );
}
