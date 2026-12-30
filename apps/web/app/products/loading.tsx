import { ProductCardSkeletonGrid } from '../../src/components/ui/ProductCardSkeleton';

export default function ProductsLoading() {
  return (
    <main className="container catalogue-page">
      <div className="page-header">
        <div className="skeleton-line" style={{ width: '220px', height: '28px', marginBottom: '8px' }} />
        <div className="skeleton-line" style={{ width: '380px', height: '16px' }} />
      </div>
      <ProductCardSkeletonGrid count={8} />
    </main>
  );
}
