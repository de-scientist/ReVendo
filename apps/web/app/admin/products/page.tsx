'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  AdminProductListResponse,
  CategoryTreeNode,
  CategoryTreeResponse,
  CreateProductRequest,
  ProductResponse,
  PublicBrandItem,
  PublicBrandListResponse,
} from '@revendo/contracts';
import { ConfirmDialog } from '../../../src/components/ui/ConfirmDialog';
import { AlertBanner, EmptyState, LoadingState } from '../../../src/components/ui/States';
import { StatusBadge } from '../../../src/components/ui/StatusBadge';
import { BrowserApiError, browserApi, buildQs } from '../../../src/lib/browser-api';

function flattenCats(nodes: CategoryTreeNode[]): Array<{ id: string; name: string }> {
  const out: Array<{ id: string; name: string }> = [];
  for (const n of nodes) {
    out.push({ id: n.id, name: n.name });
    if (n.children.length > 0) out.push(...flattenCats(n.children));
  }
  return out;
}

export default function AdminProductsPage() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [products, setProducts] = useState<ProductResponse[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [brands, setBrands] = useState<PublicBrandItem[]>([]);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [model, setModel] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [brandId, setBrandId] = useState('');
  const [mpn, setMpn] = useState('');
  const [shortDesc, setShortDesc] = useState('');
  const [lifecycleTarget, setLifecycleTarget] = useState<{
    product: ProductResponse;
    action: 'publish' | 'archive';
  } | null>(null);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildQs({
        page,
        pageSize: 20,
        status: status || undefined,
        search: search.trim() || undefined,
      });
      const res = await browserApi<AdminProductListResponse>(`/admin/products${qs}`);
      setProducts(res.data);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to load canonical products.');
    } finally {
      setLoading(false);
    }
  }, [page, status, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadProducts();
    }, 200);
    return () => clearTimeout(timer);
  }, [loadProducts]);

  useEffect(() => {
    Promise.all([
      browserApi<CategoryTreeResponse>('/categories'),
      browserApi<PublicBrandListResponse>('/brands?pageSize=100'),
    ])
      .then(([catRes, brandRes]) => {
        setCategories(flattenCats(catRes.categories));
        setBrands(brandRes.data);
      })
      .catch(() => {});
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const body: CreateProductRequest = {
        name: name.trim(),
        slug: slug.trim(),
        model: model.trim(),
        categoryId,
        brandId,
        description: shortDesc.trim() || `${name.trim()} (${model.trim()})`,
        ...(mpn.trim() ? { manufacturerPartNumber: mpn.trim() } : {}),
      };
      const created = await browserApi<ProductResponse>('/admin/products', {
        method: 'POST',
        body,
      });
      setSuccess(`Canonical product "${created.name}" created in Draft status.`);
      setShowCreate(false);
      setName('');
      setSlug('');
      setModel('');
      setMpn('');
      setShortDesc('');
      await loadProducts();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to create product.');
    } finally {
      setBusy(false);
    }
  };

  const handleLifecycle = async () => {
    if (!lifecycleTarget) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await browserApi<ProductResponse>(
        `/admin/products/${lifecycleTarget.product.id}/${lifecycleTarget.action}`,
        { method: 'POST', body: {} },
      );
      setSuccess(
        lifecycleTarget.action === 'publish'
          ? `"${lifecycleTarget.product.name}" published.`
          : `"${lifecycleTarget.product.name}" archived.`,
      );
      setLifecycleTarget(null);
      await loadProducts();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Lifecycle action failed.');
    } finally {
      setBusy(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Canonical Products</h1>
          <p>Manage master catalogue products that vendors attach offers to.</p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setShowCreate((v) => !v)}
        >
          {showCreate ? 'Cancel' : '+ New Canonical Product'}
        </button>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}
      {success && <AlertBanner tone="success" message={success} />}

      {showCreate && (
        <section className="panel" style={{ marginBottom: '20px' }}>
          <div className="panel-header">
            <h2 className="panel-title">Create Canonical Product</h2>
          </div>
          <form onSubmit={handleCreate} className="form-stack">
            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="prod-name" className="form-label">
                  Product Name<span className="required-mark">*</span>
                </label>
                <input
                  id="prod-name"
                  className="form-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label htmlFor="prod-slug" className="form-label">
                  Slug<span className="required-mark">*</span>
                </label>
                <input
                  id="prod-slug"
                  className="form-input"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label htmlFor="prod-brand" className="form-label">
                  Brand<span className="required-mark">*</span>
                </label>
                <select
                  id="prod-brand"
                  className="form-select"
                  value={brandId}
                  onChange={(e) => setBrandId(e.target.value)}
                  required
                >
                  <option value="">Select brand…</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="prod-cat" className="form-label">
                  Category<span className="required-mark">*</span>
                </label>
                <select
                  id="prod-cat"
                  className="form-select"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  required
                >
                  <option value="">Select category…</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="prod-model" className="form-label">
                  Model<span className="required-mark">*</span>
                </label>
                <input
                  id="prod-model"
                  className="form-input"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label htmlFor="prod-mpn" className="form-label">
                  MPN (optional)
                </label>
                <input
                  id="prod-mpn"
                  className="form-input"
                  value={mpn}
                  onChange={(e) => setMpn(e.target.value)}
                />
              </div>
              <div className="form-field form-field-full">
                <label htmlFor="prod-short" className="form-label">
                  Short Description (optional)
                </label>
                <input
                  id="prod-short"
                  className="form-input"
                  value={shortDesc}
                  onChange={(e) => setShortDesc(e.target.value)}
                />
              </div>
            </div>
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Creating…' : 'Create Draft Product'}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="panel">
        <div className="filter-bar">
          <div className="form-field" style={{ flex: 1, minWidth: '220px' }}>
            <label htmlFor="prod-search" className="form-label">
              Search products
            </label>
            <input
              id="prod-search"
              type="search"
              className="form-input"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="form-field" style={{ minWidth: '180px' }}>
            <label htmlFor="prod-status" className="form-label">
              Status
            </label>
            <select
              id="prod-status"
              className="form-select"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="DRAFT">Draft</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading canonical products…" />
        ) : products.length === 0 ? (
          <EmptyState
            title="No canonical products found"
            description="Create a canonical product or adjust your search filters."
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Brand & Category</th>
                    <th>Model / MPN</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.name}</strong>
                      </td>
                      <td>
                        {p.brand.name} · {p.category.name}
                      </td>
                      <td>
                        {p.model}
                        {p.manufacturerPartNumber ? ` (${p.manufacturerPartNumber})` : ''}
                      </td>
                      <td>
                        <StatusBadge status={p.status} />
                      </td>
                      <td>
                        <div className="table-actions">
                          {p.status === 'DRAFT' && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => setLifecycleTarget({ product: p, action: 'publish' })}
                            >
                              Publish
                            </button>
                          )}
                          {p.status !== 'ARCHIVED' && (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => setLifecycleTarget({ product: p, action: 'archive' })}
                            >
                              Archive
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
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
        open={lifecycleTarget !== null}
        title={
          lifecycleTarget?.action === 'publish'
            ? 'Publish Canonical Product'
            : 'Archive Canonical Product'
        }
        description={
          lifecycleTarget?.action === 'publish'
            ? `Publish "${lifecycleTarget?.product.name}"? Vendors will be able to list offers against it.`
            : `Archive "${lifecycleTarget?.product.name}"?`
        }
        confirmLabel={lifecycleTarget?.action === 'publish' ? 'Publish' : 'Archive'}
        tone={lifecycleTarget?.action === 'archive' ? 'danger' : 'primary'}
        busy={busy}
        onCancel={() => setLifecycleTarget(null)}
        onConfirm={handleLifecycle}
      />
    </div>
  );
}
