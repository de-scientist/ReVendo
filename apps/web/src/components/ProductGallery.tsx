'use client';

import Image from 'next/image';
import { useState } from 'react';
import type { PublicMediaItem } from '@revendo/contracts';

export function ProductGallery({
  media,
  productName,
}: {
  media: PublicMediaItem[];
  productName: string;
}) {
  const [selectedIndex, setSelectedIndex] = useState(0);

  if (media.length === 0) {
    return (
      <div className="gallery-shell">
        <div className="gallery-main media-placeholder">
          <span>No approved product images available</span>
        </div>
      </div>
    );
  }

  const active = media[selectedIndex] ?? media[0];

  return (
    <div className="gallery-shell">
      <div className="gallery-main">
        <Image
          src={active.url}
          alt={active.altText ?? productName}
          width={active.width ?? 800}
          height={active.height ?? 600}
          unoptimized
        />
      </div>
      {media.length > 1 && (
        <div className="gallery-thumbs" role="list" aria-label="Product images">
          {media.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              className={`gallery-thumb ${idx === selectedIndex ? 'active' : ''}`}
              onClick={() => setSelectedIndex(idx)}
              aria-label={`View image ${idx + 1} of ${media.length}`}
              aria-pressed={idx === selectedIndex}
            >
              <Image
                src={item.url}
                alt={item.altText ?? `${productName} view ${idx + 1}`}
                width={item.width ?? 160}
                height={item.height ?? 120}
                unoptimized
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
