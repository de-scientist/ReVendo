import React from 'react';

export function ProductCardSkeletonGrid({ count = 8 }: { count?: number }) {
  return (
    <div className="product-grid" aria-busy="true" aria-label="Loading products">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="product-card product-card-skeleton" aria-hidden="true">
          <div className="skeleton-media" />
          <div className="product-card-body">
            <div className="skeleton-line" style={{ width: '48%', height: '12px' }} />
            <div className="skeleton-line" style={{ width: '88%', height: '18px' }} />
            <div className="skeleton-line" style={{ width: '60%', height: '14px' }} />
            <div className="skeleton-line" style={{ width: '52%', height: '20px', marginTop: '8px' }} />
          </div>
        </div>
      ))}
    </div>
  );
}
