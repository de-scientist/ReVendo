'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { PublicUser, VendorApplicationResponse } from '@revendo/contracts';
import { ConfirmDialog } from '../../../../../src/components/ui/ConfirmDialog';
import { AlertBanner, LoadingState } from '../../../../../src/components/ui/States';
import { StatusBadge } from '../../../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi } from '../../../../../src/lib/browser-api';

export default function AdminApplicationDetailPage() {
  const { applicationId } = useParams<{ applicationId: string }>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [app, setApp] = useState<VendorApplicationResponse | null>(null);
  const [currentUser, setCurrentUser] = useState<PublicUser | null>(null);
  const [dialog, setDialog] = useState<'approve' | 'reject' | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [appRes, meRes] = await Promise.all([
        browserApi<VendorApplicationResponse>(`/admin/vendors/applications/${applicationId}`),
        browserApi<PublicUser>('/auth/me'),
      ]);
      setApp(appRes);
      setCurrentUser(meRes);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load application.');
    } finally {
      setLoading(false);
    }
  }, [applicationId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleDecision = async (reason?: string) => {
    if (!dialog) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await browserApi<VendorApplicationResponse>(
        `/admin/vendors/applications/${applicationId}/${dialog}`,
        {
          method: 'POST',
          body: dialog === 'reject' ? { reason } : {},
        },
      );
      setApp(updated);
      setDialog(null);
      setSuccess(
        dialog === 'approve'
          ? 'Application approved! Seller profile created and VENDOR capability granted.'
          : 'Application rejected.',
      );
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Decision failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState label="Loading application details…" />;
  if (!app) return <AlertBanner tone="danger" message={error ?? 'Application not found.'} />;

  const isSelf = currentUser?.id === app.userId;
  const canReview = app.status === 'PENDING_REVIEW';

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>{app.businessName}</h1>
          <p>Application ID: <code>{app.id}</code></p>
        </div>
        <div className="form-actions">
          <StatusBadge status={app.status} />
          <Link href="/admin/vendors/applications" className="btn btn-secondary btn-sm">
            Back to Applications
          </Link>
        </div>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}
      {success && <AlertBanner tone="success" message={success} />}

      {isSelf && canReview && (
        <AlertBanner
          tone="warning"
          title="Self-approval blocked"
          message="Administrators cannot approve or reject their own vendor application."
        />
      )}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Submitted Business Information</h2>
          </div>
          {canReview && !isSelf && (
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setDialog('approve')}
                disabled={busy}
              >
                Approve Application
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => setDialog('reject')}
                disabled={busy}
              >
                Reject Application
              </button>
            </div>
          )}
        </div>

        <div className="form-grid">
          <div>
            <strong>Location</strong>
            <p style={{ margin: '4px 0 0' }}>
              {app.businessLocation}, {app.town}, {app.county}
            </p>
          </div>
          <div>
            <strong>Registration Number</strong>
            <p style={{ margin: '4px 0 0' }}>{app.businessRegistrationNumber ?? 'Not provided'}</p>
          </div>
          <div>
            <strong>Business Email</strong>
            <p style={{ margin: '4px 0 0' }}>{app.businessEmail ?? 'Not provided'}</p>
          </div>
          <div>
            <strong>Business Phone</strong>
            <p style={{ margin: '4px 0 0' }}>{app.businessPhone ?? 'Not provided'}</p>
          </div>
          <div className="form-field-full">
            <strong>Description</strong>
            <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>{app.businessDescription}</p>
          </div>
          {app.rejectionReason && (
            <div className="form-field-full">
              <strong>Rejection Reason</strong>
              <p style={{ margin: '4px 0 0', color: 'var(--danger)' }}>{app.rejectionReason}</p>
            </div>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={dialog !== null}
        title={dialog === 'approve' ? 'Approve Vendor Application' : 'Reject Vendor Application'}
        description={
          dialog === 'approve'
            ? `Approve "${app.businessName}"? This creates a SellerProfile and grants VENDOR capability.`
            : `Reject "${app.businessName}"? Provide a clear reason so the applicant can address it.`
        }
        confirmLabel={dialog === 'approve' ? 'Approve' : 'Reject'}
        tone={dialog === 'reject' ? 'danger' : 'primary'}
        requireReason={dialog === 'reject'}
        reasonLabel="Rejection reason"
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={handleDecision}
      />
    </div>
  );
}
