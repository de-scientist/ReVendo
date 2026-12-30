'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import type { PublicOfferItem } from '@revendo/contracts';
import { AddToCartButton } from './AddToCartButton';
import { PriceDisplay } from './ui/PriceDisplay';
import {
  formatConditionLabel,
  formatReturnPolicy,
  formatWarranty,
} from '../lib/format';

export function OfferComparisonSection({
  offers,
  productSlug,
  isAuthenticated,
}: {
  offers: PublicOfferItem[];
  productSlug: string;
  isAuthenticated: boolean;
}) {
  const [selectedOfferId, setSelectedOfferId] = useState<string>(offers[0]?.id ?? '');
  const selectedOffer = offers.find((o) => o.id === selectedOfferId) ?? offers[0] ?? null;

  return (
    <>
      {selectedOffer && (
        <div
          className="selected-offer-summary"
          aria-live="polite"
          aria-label="Selected vendor offer summary"
        >
          <div className="checkout-vendor-header">
            <div>
              <p className="eyebrow" style={{ margin: '0 0 4px' }}>
                Selected Vendor Offer
              </p>
              <h3 style={{ margin: '0 0 4px', fontSize: '1.1rem' }}>
                <Link href={`/shops/${selectedOffer.shop.slug}`} className="offer-shop-link">
                  {selectedOffer.shop.name}
                </Link>
                {(selectedOffer.shop.town || selectedOffer.shop.county) && (
                  <span
                    style={{
                      marginLeft: '8px',
                      fontSize: '0.85rem',
                      fontWeight: 500,
                      color: 'var(--color-text-secondary)',
                    }}
                  >
                    ({[selectedOffer.shop.town, selectedOffer.shop.county].filter(Boolean).join(', ')})
                  </span>
                )}
              </h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '6px', fontSize: '0.86rem' }}>
                <span className="condition-badge">
                  {formatConditionLabel(selectedOffer.condition)}
                </span>
                <span>In stock ({selectedOffer.stockQuantity} available)</span>
                <span>·</span>
                <span>
                  {formatWarranty(
                    selectedOffer.warrantyType,
                    selectedOffer.warrantyDurationMonths,
                    selectedOffer.warrantyDescription,
                  )}
                </span>
                <span>·</span>
                <span>
                  {formatReturnPolicy(
                    selectedOffer.returnPolicyType,
                    selectedOffer.returnWindowDays,
                    selectedOffer.returnPolicyDescription,
                  )}
                </span>
              </div>
            </div>

            <div className="offer-price-col">
              <p className="offer-price">
                <PriceDisplay priceMinor={selectedOffer.priceMinor} size="lg" />
              </p>
              <AddToCartButton
                productOfferId={selectedOffer.id}
                maxStock={selectedOffer.stockQuantity}
                isAuthenticated={isAuthenticated}
                returnToPath={`/products/${productSlug}`}
                buttonLabel="Add Selected Offer"
              />
            </div>
          </div>
        </div>
      )}

      <div className="offers-list" style={{ marginTop: '16px' }}>
        {offers.map((offer) => {
          const isSelected = selectedOffer?.id === offer.id;
          return (
            <article
              key={offer.id}
              className={`offer-row ${isSelected ? 'offer-row-selected' : ''}`}
            >
              <div>
                <div className="offer-shop-header">
                  {offer.shop.logoMedia && (
                    <Image
                      src={offer.shop.logoMedia.url}
                      alt={offer.shop.logoMedia.altText ?? offer.shop.name}
                      width={offer.shop.logoMedia.width ?? 40}
                      height={offer.shop.logoMedia.height ?? 40}
                      className="shop-logo-sm"
                      unoptimized
                    />
                  )}
                  <div>
                    <Link href={`/shops/${offer.shop.slug}`} className="offer-shop-link">
                      {offer.shop.name}
                    </Link>
                    {(offer.shop.town || offer.shop.county) && (
                      <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>
                        {[offer.shop.town, offer.shop.county].filter(Boolean).join(', ')}
                      </div>
                    )}
                  </div>
                </div>

                {offer.offerTitle && (
                  <p style={{ margin: '6px 0 4px', fontWeight: 700 }}>{offer.offerTitle}</p>
                )}
                {offer.offerDescription && (
                  <p
                    style={{
                      margin: '4px 0',
                      fontSize: '0.9rem',
                      color: 'var(--color-text-secondary)',
                    }}
                  >
                    {offer.offerDescription}
                  </p>
                )}

                {offer.media && offer.media.length > 0 && (
                  <div className="offer-media-strip">
                    {offer.media.map((img) => (
                      <Image
                        key={img.id}
                        src={img.url}
                        alt={img.altText ?? `${offer.shop.name} offer image`}
                        width={img.width ?? 120}
                        height={img.height ?? 90}
                        loading="lazy"
                        unoptimized
                      />
                    ))}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.88rem' }}>
                <div>
                  <span className="condition-badge">
                    {formatConditionLabel(offer.condition)}
                  </span>
                </div>
                <div>
                  <strong>Availability:</strong> In stock ({offer.stockQuantity} available)
                </div>
                <div>
                  <strong>Warranty:</strong>{' '}
                  {formatWarranty(
                    offer.warrantyType,
                    offer.warrantyDurationMonths,
                    offer.warrantyDescription,
                  )}
                </div>
                <div>
                  <strong>Returns:</strong>{' '}
                  {formatReturnPolicy(
                    offer.returnPolicyType,
                    offer.returnWindowDays,
                    offer.returnPolicyDescription,
                  )}
                </div>
              </div>

              <div className="offer-price-col">
                <p className="offer-price">
                  <PriceDisplay priceMinor={offer.priceMinor} size="md" />
                </p>
                <p
                  style={{
                    margin: '4px 0 10px',
                    fontSize: '0.8rem',
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  SKU: {offer.vendorSku}
                </p>
                <div style={{ display: 'grid', gap: '8px', justifyItems: 'end' }}>
                  <button
                    type="button"
                    className={isSelected ? 'btn btn-secondary btn-sm' : 'btn btn-secondary btn-sm'}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedOfferId(offer.id)}
                  >
                    {isSelected ? 'Selected Offer' : 'Select Offer'}
                  </button>
                  <AddToCartButton
                    productOfferId={offer.id}
                    maxStock={offer.stockQuantity}
                    isAuthenticated={isAuthenticated}
                    returnToPath={`/products/${productSlug}`}
                  />
                  <Link href={`/shops/${offer.shop.slug}`} className="section-link" style={{ fontSize: '0.84rem' }}>
                    Visit Shop →
                  </Link>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
