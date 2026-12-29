import { describe, expect, it } from 'vitest';
import {
  formatConditionLabel,
  formatKes,
  formatMinorToKesInput,
  formatPriceRangeKes,
  formatReturnPolicy,
  formatWarranty,
  parseKesToMinor,
} from './format';

describe('KES formatting and conversion utilities', () => {
  it('formats minor units to KES without floating point arithmetic', () => {
    expect(formatKes('125000')).toBe('KSh 1,250.00');
    expect(formatKes('0')).toBe('KSh 0.00');
    expect(formatKes(999999999n)).toBe('KSh 9,999,999.99');
  });

  it('parses KES strings into exact minor-unit decimal strings', () => {
    expect(parseKesToMinor('65000')).toBe('6500000');
    expect(parseKesToMinor('65,000.5')).toBe('6500050');
    expect(parseKesToMinor('0.01')).toBe('1');
    expect(parseKesToMinor('-10')).toBeUndefined();
    expect(parseKesToMinor('abc')).toBeUndefined();
    expect(parseKesToMinor('')).toBeUndefined();
  });

  it('formats minor units back to editable KES input strings', () => {
    expect(formatMinorToKesInput('6500000')).toBe('65000');
    expect(formatMinorToKesInput('6500050')).toBe('65000.50');
    expect(formatMinorToKesInput(undefined)).toBe('');
  });

  it('formats price ranges, conditions, warranties, and return policies', () => {
    expect(formatPriceRangeKes('100000', '100000')).toBe('KSh 1,000.00');
    expect(formatPriceRangeKes('100000', '200000')).toBe('From KSh 1,000.00');
    expect(formatConditionLabel('OPEN_BOX')).toBe('Open Box');
    expect(formatWarranty('MANUFACTURER', 12, null)).toBe('12-month manufacturer warranty');
    expect(formatReturnPolicy('CONDITIONAL', 7, 'Unopened seal')).toBe(
      '7-day conditional returns (Unopened seal)',
    );
  });
});
