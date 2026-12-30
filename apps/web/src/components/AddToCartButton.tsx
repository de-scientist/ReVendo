'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { MAX_CART_ITEM_QUANTITY } from '@revendo/contracts';
import { BrowserApiError } from '../lib/browser-api';
import { addToCartClient } from '../lib/cart-api';

export function AddToCartButton({
  productOfferId,
  maxStock,
  isAuthenticated,
  returnToPath,
  buttonLabel = 'Add to Cart',
}: {
  productOfferId: string;
  maxStock: number;
  isAuthenticated: boolean;
  returnToPath: string;
  buttonLabel?: string;
}) {
  const router = useRouter();
  const maxAllowed = Math.min(maxStock, MAX_CART_ITEM_QUANTITY);
  const [quantity, setQuantity] = useState<number>(1);
  const [submitting, setSubmitting] = useState(false);
  const [added, setAdded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (maxAllowed < 1) {
    return (
      <span className="cart-stock-note" aria-live="polite">
        Out of stock
      </span>
    );
  }

  async function handleAdd() {
    if (!isAuthenticated) {
      router.push(`/login?next=${encodeURIComponent(returnToPath)}`);
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    setAdded(false);

    try {
      await addToCartClient(productOfferId, quantity);
      setAdded(true);
    } catch (err) {
      if (err instanceof BrowserApiError) {
        setError(err.message);
      } else {
        setError('Could not add item to cart. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="add-to-cart-box">
      <div className="add-to-cart-controls">
        <label htmlFor={`qty-${productOfferId}`} className="sr-only">
          Quantity
        </label>
        <input
          id={`qty-${productOfferId}`}
          type="number"
          min={1}
          max={maxAllowed}
          value={quantity}
          disabled={submitting}
          onChange={(e) => {
            const parsed = Number.parseInt(e.target.value, 10);
            if (!Number.isNaN(parsed)) {
              setQuantity(Math.max(1, Math.min(maxAllowed, parsed)));
            }
          }}
          className="add-to-cart-qty"
        />
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={submitting}
          onClick={handleAdd}
        >
          {submitting ? 'Adding...' : buttonLabel}
        </button>
      </div>

      {added && (
        <p className="add-to-cart-success" role="status">
          Added to cart.{' '}
          <Link href="/cart" className="add-to-cart-view-link">
            View Cart
          </Link>
        </p>
      )}
      {error && (
        <p className="add-to-cart-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
