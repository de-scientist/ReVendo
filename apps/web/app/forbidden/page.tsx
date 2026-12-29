import Link from 'next/link';

export default function ForbiddenPage() {
  return (
    <main className="page-shell">
      <div className="panel" style={{ maxWidth: '560px', width: '100%' }}>
        <h1 style={{ marginTop: 0 }}>Access restricted</h1>
        <p style={{ color: 'var(--muted)' }}>
          Your account does not have the required capability to view this page or perform this
          action.
        </p>
        <div className="form-actions">
          <Link href="/vendor/onboarding" className="btn btn-primary">
            Vendor Onboarding
          </Link>
          <Link href="/products" className="btn btn-secondary">
            Public Catalogue
          </Link>
        </div>
      </div>
    </main>
  );
}
