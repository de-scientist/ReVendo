import React from 'react';
import { formatKes, formatPriceRangeKes } from '../../lib/format';

export function PriceDisplay({
  priceMinor,
  highestPriceMinor,
  size = 'md',
  className = '',
}: {
  priceMinor: string | bigint;
  highestPriceMinor?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const formatted =
    highestPriceMinor !== undefined && typeof priceMinor === 'string'
      ? formatPriceRangeKes(priceMinor, highestPriceMinor)
      : formatKes(priceMinor);

  return (
    <span className={`price-display price-display-${size} ${className}`.trim()}>
      {formatted}
    </span>
  );
}
