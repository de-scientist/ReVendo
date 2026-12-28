import type {
  ProductOfferCondition,
  ReturnPolicyType,
  WarrantyType,
} from '@revendo/contracts';

export function formatKes(minor: string | bigint): string {
  const cents = typeof minor === 'bigint' ? minor : BigInt(minor);
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const shillings = abs / 100n;
  const remainder = (abs % 100n).toString().padStart(2, '0');
  const grouped = shillings.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}KSh ${grouped}.${remainder}`;
}

export function formatPriceRangeKes(lowestMinor: string, highestMinor: string): string {
  if (lowestMinor === highestMinor) {
    return formatKes(lowestMinor);
  }
  return `From ${formatKes(lowestMinor)}`;
}

export function formatConditionLabel(condition: ProductOfferCondition): string {
  switch (condition) {
    case 'NEW':
      return 'New';
    case 'USED':
      return 'Used';
    case 'REFURBISHED':
      return 'Refurbished';
    case 'OPEN_BOX':
      return 'Open Box';
  }
}

export function formatWarranty(
  type: WarrantyType,
  months: number | null,
  description: string | null,
): string {
  if (type === 'NONE') return 'No warranty';
  if (type === 'MANUFACTURER') {
    return months ? `${months}-month manufacturer warranty` : 'Manufacturer warranty';
  }
  if (type === 'SELLER') {
    return months ? `${months}-month seller warranty` : 'Seller warranty';
  }
  return description ?? 'Other warranty terms';
}

export function formatReturnPolicy(
  type: ReturnPolicyType,
  days: number | null,
  description: string | null,
): string {
  if (type === 'NOT_ACCEPTED') return 'Returns not accepted';
  if (type === 'ACCEPTED') {
    return days ? `${days}-day returns accepted` : 'Returns accepted';
  }
  const windowText = days ? `${days}-day conditional returns` : 'Conditional returns';
  return description ? `${windowText} (${description})` : windowText;
}

/**
 * Parses a user-entered KES amount (whole or 2-decimal shillings) into minor units (cents).
 * Returns undefined for empty or invalid non-positive input.
 */
export function parseKesToMinor(input: string | undefined): string | undefined {
  if (!input) return undefined;
  const cleaned = input.trim().replace(/,/g, '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return undefined;
  const [whole, frac = ''] = cleaned.split('.');
  const minor = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'));
  if (minor < 0n) return undefined;
  return minor.toString();
}

export function formatMinorToKesInput(minorStr: string | undefined): string {
  if (!minorStr || !/^\d+$/.test(minorStr)) return '';
  const minor = BigInt(minorStr);
  const whole = minor / 100n;
  const frac = minor % 100n;
  return frac === 0n ? whole.toString() : `${whole}.${frac.toString().padStart(2, '0')}`;
}
