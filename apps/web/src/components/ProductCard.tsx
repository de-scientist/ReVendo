import Image from 'next/image';
import Link from 'next/link';
import type { PublicProductListItem } from '@revendo/contracts';
import { PriceDisplay } from './ui/PriceDisplay';

export function ProductCard({ product }: { product: PublicProductListItem }) {
  const { offerSummary, primaryMedia } = product;
  const offerLabel =
    offerSummary.offerCount === 1
      ? '1 vendor offer'
      : `${offerSummary.offerCount} vendor offers`;

  return (
    <article className="product-card">
      <Link href={`/products/${product.slug}`} className="product-card-media">
        {primaryMedia ? (
          <Image
            src={primaryMedia.url}
            alt={primaryMedia.altText ?? product.name}
            width={primaryMedia.width ?? 600}
            height={primaryMedia.height ?? 450}
            loading="lazy"
            unoptimized
          />
        ) : (
          <div className="media-placeholder" aria-hidden="true">
            <span>No image</span>
          </div>
        )}
      </Link>

      <div className="product-card-body">
        <div className="product-card-meta">
          <span className="brand-label">{product.brand.name}</span>
          <span className="category-label">{product.category.name}</span>
        </div>

        <h3 className="product-card-title">
          <Link href={`/products/${product.slug}`}>{product.name}</Link>
        </h3>

        <p className="product-card-model">Model: {product.model}</p>

        <div className="product-card-footer">
          <div>
            <p className="product-card-price">
              <PriceDisplay
                priceMinor={offerSummary.lowestPriceMinor}
                highestPriceMinor={offerSummary.highestPriceMinor}
                size="md"
              />
            </p>
            <p className="product-card-offers">{offerLabel}</p>
          </div>
          <span className="stock-badge">In stock</span>
        </div>
      </div>
    </article>
  );
}
