'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type AdminProductListResponse,
  CreateOfferRequestSchema,
  type ProductOfferCondition,
  type ProductResponse,
  type ReturnPolicyType,
  type VendorOfferResponse,
  type WarrantyType,
} from '@revendo/contracts';
import { AlertBanner, EmptyState, LoadingState } from '../../../../src/components/ui/States';
import { BrowserApiError, browserApi, buildQs } from '../../../../src/lib/browser-api';
import { parseKesToMinor } from '../../../../src/lib/format';

export default function NewVendorOfferPage() {
  const router = useRouter();
  const [productSearch, setProductSearch] = useState('');
  const [products, setProducts] = useState<ProductResponse[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [selectedProduct, setSelectedProduct] = useState<ProductResponse | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Offer fields
  const [condition, setCondition] = useState<ProductOfferCondition>('NEW');
  const [priceKes, setPriceKes] = useState('');
  const [stockQuantity, setStockQuantity] = useState('1');
  const [vendorSku, setVendorSku] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [warrantyType, setWarrantyType] = useState<WarrantyType>('SELLER');
  const [warrantyMonths, setWarrantyMonths] = useState('6');
  const [warrantyDescription, setWarrantyDescription] = useState('');
  const [returnPolicyType, setReturnPolicyType] = useState<ReturnPolicyType>('ACCEPTED');
  const [returnWindowDays, setReturnWindowDays] = useState('7');
  const [returnPolicyDescription, setReturnPolicyDescription] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadCanonicalProducts = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoadingProducts(true);
    try {
      const qs = buildQs({
        page: 1,
        pageSize: 20,
        search: productSearch.trim() || undefined,
      });
      const res = await browserApi<AdminProductListResponse>(
        `/vendors/me/catalogue/products${qs}`,
        { signal: controller.signal },
      );
      setProducts(res.data);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(
        err instanceof BrowserApiError ? err.message : 'Unable to search canonical products.',
      );
    } finally {
      setLoadingProducts(false);
    }
  }, [productSearch]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadCanonicalProducts();
    }, 250);
    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [loadCanonicalProducts]);

  const submitOffer = async (submitForModeration: boolean) => {
    setError(null);
    if (!selectedProduct) {
      setError('Please select a canonical product first.');
      return;
    }

    const priceMinor = parseKesToMinor(priceKes);
    if (!priceMinor || priceMinor === '0') {
      setError('Enter a valid positive price in KES (e.g. 45000 or 45000.00).');
      return;
    }

    const stockNum = Number.parseInt(stockQuantity, 10);
    if (Number.isNaN(stockNum) || stockNum < 0) {
      setError('Stock quantity must be a whole non-negative integer.');
      return;
    }

    const payload = {
      productId: selectedProduct.id,
      vendorSku,
      condition,
      priceMinor,
      stockQuantity: stockNum,
      ...(title.trim() ? { offerTitle: title.trim() } : {}),
      ...(description.trim() ? { offerDescription: description.trim() } : {}),
      warrantyType,
      ...(warrantyType === 'MANUFACTURER' || warrantyType === 'SELLER'
        ? { warrantyDurationMonths: Number.parseInt(warrantyMonths, 10) || 1 }
        : {}),
      ...(warrantyType === 'OTHER' || warrantyDescription.trim()
        ? { warrantyDescription: warrantyDescription.trim() }
        : {}),
      returnPolicyType,
      ...(returnPolicyType === 'ACCEPTED' || returnPolicyType === 'CONDITIONAL'
        ? { returnWindowDays: Number.parseInt(returnWindowDays, 10) || 7 }
        : {}),
      ...(returnPolicyType === 'CONDITIONAL' || returnPolicyDescription.trim()
        ? { returnPolicyDescription: returnPolicyDescription.trim() }
        : {}),
    };

    const parsed = CreateOfferRequestSchema.safeParse(payload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please check your offer details.');
      return;
    }

    setBusy(true);
    try {
      const created = await browserApi<VendorOfferResponse>('/vendors/me/offers', {
        method: 'POST',
        body: parsed.data,
      });

      if (submitForModeration) {
        await browserApi<VendorOfferResponse>(`/vendors/me/offers/${created.id}/submit`, {
          method: 'POST',
          body: {},
        });
      }

      router.push(`/vendor/products/${created.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof BrowserApiError ? err.message : 'Unable to create offer.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-title-row">
        <div>
          <h1>Create Product Offer</h1>
          <p>
            Select an existing canonical product from the ReVendo catalogue and define your offer
            terms in KES.
          </p>
        </div>
        <Link href="/vendor/products" className="btn btn-secondary">
          Back to Offers
        </Link>
      </div>

      {error && <AlertBanner tone="danger" message={error} />}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">1. Select Canonical Product</h2>
            <p className="panel-subtitle">
              Offers attach to verified canonical products. Contact an administrator if a product is
              not listed.
            </p>
          </div>
        </div>

        <div className="form-field" style={{ marginBottom: '16px' }}>
          <label htmlFor="canonical-search" className="form-label">
            Search canonical products
          </label>
          <input
            id="canonical-search"
            type="search"
            className="form-input"
            placeholder="Search by product name, model, MPN, GTIN, or brand…"
            value={productSearch}
            onChange={(e) => setProductSearch(e.target.value)}
          />
        </div>

        {loadingProducts ? (
          <LoadingState label="Searching canonical catalogue…" />
        ) : products.length === 0 ? (
          <EmptyState
            title="No canonical products found"
            description="Try a different search query or ask an administrator to publish the canonical product."
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Brand & Category</th>
                  <th>Model / MPN</th>
                  <th>Select</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => {
                  const isSelected = selectedProduct?.id === p.id;
                  return (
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
                        <button
                          type="button"
                          className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-secondary'}`}
                          onClick={() => setSelectedProduct(p)}
                        >
                          {isSelected ? 'Selected' : 'Select'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedProduct && (
        <section className="panel" style={{ marginTop: '20px' }}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">2. Offer Details for {selectedProduct.name}</h2>
              <p className="panel-subtitle">
                {selectedProduct.brand.name} · {selectedProduct.model}
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitOffer(false);
            }}
            className="form-stack"
          >
            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="offer-condition" className="form-label">
                  Condition<span className="required-mark">*</span>
                </label>
                <select
                  id="offer-condition"
                  className="form-select"
                  value={condition}
                  onChange={(e) => setCondition(e.target.value as ProductOfferCondition)}
                  disabled={busy}
                >
                  <option value="NEW">New</option>
                  <option value="OPEN_BOX">Open Box</option>
                  <option value="REFURBISHED">Refurbished</option>
                  <option value="USED">Used</option>
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="offer-sku" className="form-label">
                  Vendor SKU<span className="required-mark">*</span>
                </label>
                <input
                  id="offer-sku"
                  className="form-input"
                  placeholder="e.g. T14-G3-16GB-01"
                  value={vendorSku}
                  onChange={(e) => setVendorSku(e.target.value)}
                  disabled={busy}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="offer-price" className="form-label">
                  Price (KES)<span className="required-mark">*</span>
                </label>
                <input
                  id="offer-price"
                  className="form-input"
                  inputMode="decimal"
                  placeholder="e.g. 65000 or 65000.00"
                  value={priceKes}
                  onChange={(e) => setPriceKes(e.target.value)}
                  disabled={busy}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="offer-stock" className="form-label">
                  Available Stock<span className="required-mark">*</span>
                </label>
                <input
                  id="offer-stock"
                  type="number"
                  min={0}
                  max={1000000}
                  className="form-input"
                  value={stockQuantity}
                  onChange={(e) => setStockQuantity(e.target.value)}
                  disabled={busy}
                  required
                />
              </div>

              <div className="form-field form-field-full">
                <label htmlFor="offer-title" className="form-label">
                  Custom Offer Headline (optional)
                </label>
                <input
                  id="offer-title"
                  className="form-input"
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={busy}
                />
              </div>

              <div className="form-field form-field-full">
                <label htmlFor="offer-desc" className="form-label">
                  Condition Notes / Description (optional)
                </label>
                <textarea
                  id="offer-desc"
                  className="form-textarea"
                  maxLength={2000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={busy}
                />
              </div>

              <div className="form-field">
                <label htmlFor="offer-warranty" className="form-label">
                  Warranty Type<span className="required-mark">*</span>
                </label>
                <select
                  id="offer-warranty"
                  className="form-select"
                  value={warrantyType}
                  onChange={(e) => setWarrantyType(e.target.value as WarrantyType)}
                  disabled={busy}
                >
                  <option value="SELLER">Seller Warranty</option>
                  <option value="MANUFACTURER">Manufacturer Warranty</option>
                  <option value="NONE">No Warranty</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>

              {(warrantyType === 'SELLER' || warrantyType === 'MANUFACTURER') && (
                <div className="form-field">
                  <label htmlFor="offer-warranty-months" className="form-label">
                    Warranty Duration (months)<span className="required-mark">*</span>
                  </label>
                  <input
                    id="offer-warranty-months"
                    type="number"
                    min={1}
                    max={120}
                    className="form-input"
                    value={warrantyMonths}
                    onChange={(e) => setWarrantyMonths(e.target.value)}
                    disabled={busy}
                  />
                </div>
              )}

              {warrantyType === 'OTHER' && (
                <div className="form-field">
                  <label htmlFor="offer-warranty-desc" className="form-label">
                    Warranty Terms<span className="required-mark">*</span>
                  </label>
                  <input
                    id="offer-warranty-desc"
                    className="form-input"
                    value={warrantyDescription}
                    onChange={(e) => setWarrantyDescription(e.target.value)}
                    disabled={busy}
                  />
                </div>
              )}

              <div className="form-field">
                <label htmlFor="offer-return" className="form-label">
                  Return Policy<span className="required-mark">*</span>
                </label>
                <select
                  id="offer-return"
                  className="form-select"
                  value={returnPolicyType}
                  onChange={(e) => setReturnPolicyType(e.target.value as ReturnPolicyType)}
                  disabled={busy}
                >
                  <option value="ACCEPTED">Returns Accepted</option>
                  <option value="CONDITIONAL">Conditional Returns</option>
                  <option value="NOT_ACCEPTED">Returns Not Accepted</option>
                </select>
              </div>

              {(returnPolicyType === 'ACCEPTED' || returnPolicyType === 'CONDITIONAL') && (
                <div className="form-field">
                  <label htmlFor="offer-return-days" className="form-label">
                    Return Window (days)<span className="required-mark">*</span>
                  </label>
                  <input
                    id="offer-return-days"
                    type="number"
                    min={1}
                    max={365}
                    className="form-input"
                    value={returnWindowDays}
                    onChange={(e) => setReturnWindowDays(e.target.value)}
                    disabled={busy}
                  />
                </div>
              )}

              {returnPolicyType === 'CONDITIONAL' && (
                <div className="form-field form-field-full">
                  <label htmlFor="offer-return-desc" className="form-label">
                    Return Conditions<span className="required-mark">*</span>
                  </label>
                  <input
                    id="offer-return-desc"
                    className="form-input"
                    value={returnPolicyDescription}
                    onChange={(e) => setReturnPolicyDescription(e.target.value)}
                    disabled={busy}
                  />
                </div>
              )}
            </div>

            <div className="form-actions">
              <button type="submit" className="btn btn-secondary" disabled={busy}>
                {busy ? 'Saving…' : 'Save as Draft'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void submitOffer(true)}
                disabled={busy}
              >
                {busy ? 'Submitting…' : 'Save & Submit for Moderation'}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
