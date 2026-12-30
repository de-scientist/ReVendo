import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PublicProductListItem } from '@revendo/contracts';
import { ProductCard } from './ProductCard';

const baseProduct: PublicProductListItem = {
  id: 'prod_1',
  name: 'ThinkPad T14 Gen 3',
  slug: 'thinkpad-t14-gen-3',
  model: 'T14-G3',
  manufacturerPartNumber: null,
  publishedAt: null,
  brand: {
    id: 'brand_1',
    name: 'Lenovo',
    slug: 'lenovo',
  },
  category: {
    id: 'cat_1',
    name: 'Laptops',
    slug: 'laptops',
  },
  primaryMedia: null,
  offerSummary: {
    offerCount: 2,
    lowestPriceMinor: '6500000',
    highestPriceMinor: '7200000',
    currency: 'KES',
    inStock: true,
  },
};

describe('ProductCard', () => {
  it('renders product details, KES starting price, and offer count', () => {
    render(<ProductCard product={baseProduct} />);
    expect(screen.getByText('ThinkPad T14 Gen 3')).toBeInTheDocument();
    expect(screen.getByText('Lenovo')).toBeInTheDocument();
    expect(screen.getByText('Laptops')).toBeInTheDocument();
    expect(screen.getByText('Model: T14-G3')).toBeInTheDocument();
    expect(screen.getByText('From KSh 65,000.00')).toBeInTheDocument();
    expect(screen.getByText('2 vendor offers')).toBeInTheDocument();
  });
});
