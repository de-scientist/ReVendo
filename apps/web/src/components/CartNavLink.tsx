'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { CartResponse } from '@revendo/contracts';
import {
  CART_UPDATED_EVENT,
  type CartUpdatedDetail,
} from '../lib/cart-api';

export function CartNavLink({ isAuthenticated }: { isAuthenticated: boolean }) {
  const [totalQuantity, setTotalQuantity] = useState<number | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      setTotalQuantity(null);
      return;
    }

    let cancelled = false;
    const loadCount = async () => {
      try {
        const res = await fetch('/api/v1/cart', {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as CartResponse;
        if (!cancelled && typeof data.totalQuantity === 'number') {
          setTotalQuantity(data.totalQuantity);
        }
      } catch {
        // Ignore transient header count errors
      }
    };

    void loadCount();

    const onCartUpdated = (event: Event) => {
      const custom = event as CustomEvent<CartUpdatedDetail>;
      if (typeof custom.detail?.totalQuantity === 'number') {
        setTotalQuantity(custom.detail.totalQuantity);
      }
    };

    window.addEventListener(CART_UPDATED_EVENT, onCartUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(CART_UPDATED_EVENT, onCartUpdated);
    };
  }, [isAuthenticated]);

  return (
    <Link href="/cart" className="header-cart-link" aria-label={
      isAuthenticated && totalQuantity !== null
        ? `Cart (${totalQuantity} items)`
        : 'Cart'
    }>
      <span>Cart</span>
      {isAuthenticated && totalQuantity !== null && totalQuantity > 0 && (
        <span className="cart-nav-badge" aria-hidden="true">
          {totalQuantity}
        </span>
      )}
    </Link>
  );
}
