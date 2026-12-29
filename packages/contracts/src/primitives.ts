import { z } from 'zod';

// ---------------------------------------------------------------- currency
export const CurrencySchema = z.literal('KES');
export type Currency = z.infer<typeof CurrencySchema>;
export const DEFAULT_CURRENCY: Currency = 'KES';

// ---------------------------------------------------------------- money
const MAX_MINOR_UNITS = 9_000_000_000_000_000n;

export const MinorUnitsSchema = z
  .string()
  .regex(/^(0|[1-9]\d*)$/, 'Expected a non-negative integer in minor units')
  .refine((v) => {
    try {
      return BigInt(v) <= MAX_MINOR_UNITS;
    } catch {
      return false;
    }
  }, 'Amount exceeds maximum supported value');
export type MinorUnits = z.infer<typeof MinorUnitsSchema>;

export const PositiveMinorUnitsSchema = MinorUnitsSchema.refine(
  (v) => {
    try {
      return BigInt(v) > 0n;
    } catch {
      return false;
    }
  },
  {
    message: 'Amount must be greater than zero',
  },
);
export type PositiveMinorUnits = z.infer<typeof PositiveMinorUnitsSchema>;

export function minorUnitsToBigInt(v: MinorUnits): bigint {
  return BigInt(v);
}

export function bigIntToMinorUnits(v: bigint): MinorUnits {
  if (v < 0n || v > MAX_MINOR_UNITS) throw new RangeError('Minor-unit value out of range');
  return v.toString() as MinorUnits;
}

export function formatKes(minor: string | bigint): string {
  const cents = typeof minor === 'bigint' ? minor : BigInt(minor);
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const shillings = abs / 100n;
  const remainder = (abs % 100n).toString().padStart(2, '0');
  const grouped = shillings.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}KSh ${grouped}.${remainder}`;
}

// ---------------------------------------------------------------- pagination
export const PaginationInputSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationInput = z.infer<typeof PaginationInputSchema>;

export function paginatedResponse<T extends z.ZodTypeAny>(item: T) {
  return z.object({
    data: z.array(item),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    total: z.number().int().min(0),
  });
}

// ---------------------------------------------------------------- media reference
export const MediaReferenceIdSchema = z
  .string()
  .trim()
  .min(3, 'Media reference must be at least 3 characters')
  .max(120, 'Media reference must be at most 120 characters')
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9/_-]*[a-zA-Z0-9]$/,
    'Media reference must be an opaque asset identifier, not a URL',
  )
  .refine(
    (val) => !val.includes('..') && !val.includes('//'),
    'Media reference must not contain path traversal or empty segments',
  );
