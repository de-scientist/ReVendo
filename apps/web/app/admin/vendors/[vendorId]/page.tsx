'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { AdminVendorDetailResponse, SellerProfileSummary } from '@revendo/contracts';
import { ConfirmDialog } from '../../../../src/components/ui/ConfirmDialog';
import { AlertBanner, LoadingState } from '../../../../src/components/ui/States';
import { StatusBadge } from '../../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi } from '../../../../src/lib/browser-api';

export default function AdminVendorDetailPage() {
  const { vendorId } = useParams<{ vendorId: string }>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [vendor, setVendor] = useState<AdminVendorDetailResponse | null>(null);
  const [dialogAction, setDialogAction] = useState<'suspend' | 'reinstate' | null>(null);

  const loadVendor = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await browserApi<AdminVendorDetailResponse>(`/admin/vendors/${vendorId}`);
      setVendor(res);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load vendor.');
    } finally {
      setLoading(false);
    }
  }, [vendorId]);

  useEffect(() => {
    void loadVendor();
  }, [loadVendor]);

  const handleAction = async (reason?: string) => {
    if (!dialogAction || !reason) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await browserApi<SellerProfileSummary>(`/admin/vendors/${vendorId}/${dialogAction}`, {
        method: 'POST',
        body: { reason },
      });
      setDialogAction(null);
      setSuccess(
        dialogAction === 'suspend'
          ? 'Vendor suspended. Associated shop and active offers have been suspended.'
          : 'Vendor reinstated. Note: previously suspended offers remain unpublished until reviewed or resubmitted.',
      );
      await loadVendor();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState label="Loading vendor profile…" />;
  if (!vendor) return <AlertBanner tone="danger" message={error ?? 'Vendor not found.'} />;

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>{vendor.shopName}</h1>
          <p>
            Owner: {vendor.user.displayName} ({vendor.user.email}) · {vendor.offerCount} total offers
          </p>
        </div>
        <div className="form-actions">
          <StatusBadge status={vendor.status} />
          <Link href="/admin/vendors" className="btn btn-secondary btn-sm">
            Back to Vendors
          </Link>
        </div>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}
      {success && <AlertBanner tone="success" message={success} />}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Seller Profile & Governance</h2>
            <p className="panel-subtitle">
              Reinstating a vendor restores their selling capability without automatically
              republishing suspended offers.
            </p>
          </div>
          <div className="form-actions">
            {vendor.status === 'APPROVED' && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => setDialogAction('suspend')}
                disabled={busy}
              >
                Suspend Vendor
              </button>
            )}
            {vendor.status === 'SUSPENDED' && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setDialogAction('reinstate')}
                disabled={busy}
              >
                Reinstate Vendor
              </button>
            )}
          </div>
        </div>

        <div className="form-grid">
          <div>
            <strong>Shop</strong>
            <p style={{ margin: '4px 0 0' }}>
              {vendor.shop ? (
                <>
                  {vendor.shop.name} (<code>{vendor.shop.slug}</code>){' '}
                  <StatusBadge status={vendor.shop.status} />
                </>
              ) : (
                'Not created'
              )}
            </p>
          </div>
          <div>
            <strong>Application</strong>
            <p style={{ margin: '4px 0 0' }}>
              {vendor.application ? (
                <Link href={`/admin/vendors/applications/${vendor.application.id}`}>
                  View original application
                </Link>
              ) : (
                'N/A'
              )}
            </p>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={dialogAction !== null}
        title={dialogAction === 'suspend' ? 'Suspend Vendor' : 'Reinstate Vendor'}
        description={
          dialogAction === 'suspend'
            ? 'Suspending this vendor revokes their VENDOR capability and suspends their shop and active offers.'
            : 'Reinstating restores the VENDOR capability. Offers will NOT be automatically republished.'
        }
        confirmLabel={dialogAction === 'suspend' ? 'Suspend Vendor' : 'Reinstate Vendor'}
        tone={dialogAction === 'suspend' ? 'danger' : 'primary'}
        requireReason
        reasonLabel="Governance reason"
        busy={busy}
        onCancel={() => setDialogAction(null)}
        onConfirm={handleAction}
      />
    </div>
  );
}
