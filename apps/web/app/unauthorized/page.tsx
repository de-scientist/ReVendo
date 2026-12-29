import Link from 'next/link';

export default function UnauthorizedPage() {
  return (
    <main className="page-shell">
      <div className="panel" style={{ maxWidth: '560px', width: '100%' }}>
        <h1 style={{ marginTop: 0 }}>Sign in required</h1>
        <p style={{ color: 'var(--muted)' }}>
          You must be signed in to access this operational area. Your session may have expired.
        </p>
        <div className="form-actions">
          <Link href="/login" className="btn btn-primary">
            Sign in
          </Link>
          <Link href="/products" className="btn btn-secondary">
            Browse Public Catalogue
          </Link>
        </div>
      </div>
    </main>
  );
}
