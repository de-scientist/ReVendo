'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  CreateVendorApplicationRequestSchema,
  type VendorApplicationResponse,
  type VendorShopResponse,
} from '@revendo/contracts';
import { ConfirmDialog } from '../../../src/components/ui/ConfirmDialog';
import { AlertBanner, LoadingState } from '../../../src/components/ui/States';
import { StatusBadge } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi } from '../../../src/lib/browser-api';

export default function VendorOnboardingPage() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [application, setApplication] = useState<VendorApplicationResponse | null>(null);
  const [shop, setShop] = useState<VendorShopResponse | null>(null);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);

  // Form fields
  const [businessName, setBusinessName] = useState('');
  const [businessDescription, setBusinessDescription] = useState('');
  const [businessLocation, setBusinessLocation] = useState('');
  const [county, setCounty] = useState('');
  const [town, setTown] = useState('');
  const [businessEmail, setBusinessEmail] = useState('');
  const [businessPhone, setBusinessPhone] = useState('');
  const [businessRegistrationNumber, setBusinessRegistrationNumber] = useState('');

  const populateForm = (app: VendorApplicationResponse) => {
    setBusinessName(app.businessName);
    setBusinessDescription(app.businessDescription);
    setBusinessLocation(app.businessLocation);
    setCounty(app.county);
    setTown(app.town);
    setBusinessEmail(app.businessEmail ?? '');
    setBusinessPhone(app.businessPhone ?? '');
    setBusinessRegistrationNumber(app.businessRegistrationNumber ?? '');
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const app = await browserApi<VendorApplicationResponse>('/vendors/me/application');
      setApplication(app);
      populateForm(app);
      if (app.status === 'APPROVED') {
        try {
          const s = await browserApi<VendorShopResponse>('/vendors/me/shop');
          setShop(s);
        } catch {
          setShop(null);
        }
      }
    } catch (err) {
      if (err instanceof BrowserApiError && err.status === 404) {
        setApplication(null);
      } else {
        setError(err instanceof BrowserApiError ? err.message : 'Unable to load application.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const buildPayload = () => ({
    businessName,
    businessDescription,
    businessLocation,
    county,
    town,
    businessEmail: businessEmail.trim() || null,
    businessPhone: businessPhone.trim() || null,
    businessRegistrationNumber: businessRegistrationNumber.trim() || null,
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const payload = buildPayload();
    const parsed = CreateVendorApplicationRequestSchema.safeParse(payload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please check your application fields.');
      return;
    }

    setBusy(true);
    try {
      const updated = application
        ? await browserApi<VendorApplicationResponse>('/vendors/me/application', {
            method: 'PATCH',
            body: parsed.data,
          })
        : await browserApi<VendorApplicationResponse>('/vendors/applications', {
            method: 'POST',
            body: parsed.data,
          });
      setApplication(updated);
      populateForm(updated);
      setSuccess('Application draft saved.');
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Failed to save application.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitApplication = async () => {
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const updated = await browserApi<VendorApplicationResponse>('/vendors/me/application/submit', {
        method: 'POST',
        body: {},
      });
      setApplication(updated);
      setSuccess('Application submitted for administrator review.');
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Failed to submit application.');
    } finally {
      setBusy(false);
    }
  };

  const handleWithdraw = async (reason?: string) => {
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const updated = await browserApi<VendorApplicationResponse>(
        '/vendors/me/application/withdraw',
        {
          method: 'POST',
          body: reason ? { reason } : {},
        },
      );
      setApplication(updated);
      setConfirmWithdraw(false);
      setSuccess('Application withdrawn.');
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Failed to withdraw application.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <LoadingState label="Loading vendor onboarding status…" />;
  }

  const canEdit =
    !application ||
    application.status === 'DRAFT' ||
    application.status === 'REJECTED' ||
    application.status === 'WITHDRAWN';
  const canSubmit = application && (application.status === 'DRAFT' || application.status === 'REJECTED');
  const canWithdraw = application && application.status === 'PENDING_REVIEW';

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Vendor Onboarding</h1>
          <p>Apply to sell on ReVendo and track your approval and shop setup milestones.</p>
        </div>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}
      {success && <AlertBanner tone="success" message={success} />}

      {/* Clear distinction between Application, SellerProfile, and Shop */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Onboarding & Account Lifecycle</h2>
            <p className="panel-subtitle">
              Vendor approval grants selling capability; your storefront is published separately.
            </p>
          </div>
        </div>

        <div className="stat-grid" style={{ marginBottom: 0 }}>
          <div className="stat-card">
            <div className="stat-label">1. Application Status</div>
            <div style={{ marginTop: '8px' }}>
              {application ? <StatusBadge status={application.status} /> : <StatusBadge status="DRAFT" />}
            </div>
            <div className="stat-meta">
              {application?.submittedAt
                ? `Submitted ${new Date(application.submittedAt).toLocaleDateString()}`
                : 'Not yet submitted'}
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-label">2. Seller Profile</div>
            <div style={{ marginTop: '8px' }}>
              {application?.status === 'APPROVED' ? (
                <StatusBadge status="APPROVED" />
              ) : (
                <span className="badge badge-neutral">Pending Approval</span>
              )}
            </div>
            <div className="stat-meta">Created upon application approval</div>
          </div>

          <div className="stat-card">
            <div className="stat-label">3. Public Shop</div>
            <div style={{ marginTop: '8px' }}>
              {shop ? <StatusBadge status={shop.status} /> : <span className="badge badge-neutral">Not Created</span>}
            </div>
            <div className="stat-meta">
              {shop ? (
                <Link href="/vendor/shop">Manage shop settings</Link>
              ) : (
                'Available after approval'
              )}
            </div>
          </div>
        </div>
      </section>

      {application?.status === 'REJECTED' && application.rejectionReason && (
        <div style={{ marginTop: '20px' }}>
          <AlertBanner
            tone="danger"
            title="Application rejected"
            message={`${application.rejectionReason} — You may update your details below and resubmit.`}
          />
        </div>
      )}

      <section className="panel" style={{ marginTop: '20px' }}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Business & Contact Details</h2>
            <p className="panel-subtitle">
              {canEdit
                ? 'Provide accurate Kenyan business details for JB Mercantile verification.'
                : 'Your application is currently locked while under review or approved.'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="form-stack">
          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="app-bname" className="form-label">
                Business Name<span className="required-mark">*</span>
              </label>
              <input
                id="app-bname"
                className="form-input"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                disabled={!canEdit || busy}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="app-reg" className="form-label">
                Business Registration Number (optional)
              </label>
              <input
                id="app-reg"
                className="form-input"
                value={businessRegistrationNumber}
                onChange={(e) => setBusinessRegistrationNumber(e.target.value)}
                disabled={!canEdit || busy}
              />
            </div>

            <div className="form-field">
              <label htmlFor="app-county" className="form-label">
                County<span className="required-mark">*</span>
              </label>
              <input
                id="app-county"
                className="form-input"
                placeholder="e.g. Nairobi"
                value={county}
                onChange={(e) => setCounty(e.target.value)}
                disabled={!canEdit || busy}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="app-town" className="form-label">
                Town / Area<span className="required-mark">*</span>
              </label>
              <input
                id="app-town"
                className="form-input"
                placeholder="e.g. Westlands"
                value={town}
                onChange={(e) => setTown(e.target.value)}
                disabled={!canEdit || busy}
                required
              />
            </div>

            <div className="form-field form-field-full">
              <label htmlFor="app-location" className="form-label">
                Physical Business Location<span className="required-mark">*</span>
              </label>
              <input
                id="app-location"
                className="form-input"
                placeholder="Building, street, or suite"
                value={businessLocation}
                onChange={(e) => setBusinessLocation(e.target.value)}
                disabled={!canEdit || busy}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="app-email" className="form-label">
                Business Email (optional)
              </label>
              <input
                id="app-email"
                type="email"
                className="form-input"
                value={businessEmail}
                onChange={(e) => setBusinessEmail(e.target.value)}
                disabled={!canEdit || busy}
              />
            </div>

            <div className="form-field">
              <label htmlFor="app-phone" className="form-label">
                Business Phone (optional)
              </label>
              <input
                id="app-phone"
                type="tel"
                placeholder="+2547XXXXXXXX"
                className="form-input"
                value={businessPhone}
                onChange={(e) => setBusinessPhone(e.target.value)}
                disabled={!canEdit || busy}
              />
            </div>

            <div className="form-field form-field-full">
              <label htmlFor="app-desc" className="form-label">
                Business Description<span className="required-mark">*</span>
              </label>
              <textarea
                id="app-desc"
                className="form-textarea"
                value={businessDescription}
                onChange={(e) => setBusinessDescription(e.target.value)}
                disabled={!canEdit || busy}
                required
              />
              <span className="form-hint">Describe the computer & IT equipment you supply.</span>
            </div>
          </div>

          <div className="form-actions">
            {canEdit && (
              <button type="submit" className="btn btn-secondary" disabled={busy}>
                {busy ? 'Saving…' : application ? 'Save Draft Changes' : 'Create Draft Application'}
              </button>
            )}

            {canSubmit && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSubmitApplication}
                disabled={busy}
              >
                Submit for Review
              </button>
            )}

            {canWithdraw && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => setConfirmWithdraw(true)}
                disabled={busy}
              >
                Withdraw Application
              </button>
            )}
          </div>
        </form>
      </section>

      <ConfirmDialog
        open={confirmWithdraw}
        title="Withdraw Vendor Application"
        description="Withdrawing cancels your pending review. You can edit and resubmit later if needed."
        confirmLabel="Withdraw Application"
        tone="danger"
        optionalReason
        reasonLabel="Withdrawal reason (optional)"
        busy={busy}
        onCancel={() => setConfirmWithdraw(false)}
        onConfirm={handleWithdraw}
      />
    </div>
  );
}
