import { describe, it, expect } from 'vitest';
import { parseNaira, formatNaira, koboToDecimalString, parsePercentScaled, pctOf, formatNairaCompact } from '@/lib/money';

describe('parseNaira', () => {
  it('parses plain, grouped and symbol-prefixed amounts exactly', () => {
    expect(parseNaira('1,234,567.89')).toBe(123456789);
    expect(parseNaira('₦ 500')).toBe(50000);
    expect(parseNaira('NGN10.5')).toBe(1050);
    expect(parseNaira('0.01')).toBe(1);
    expect(parseNaira('-25.10')).toBe(-2510);
  });
  it('never goes through floating point (0.1 + 0.2 class errors)', () => {
    expect(parseNaira('0.29')).toBe(29);
    expect(parseNaira('1.15')).toBe(115);
    expect(parseNaira('90071992547409.91')).toBe(9007199254740991);
  });
  it('returns null for empty input', () => {
    expect(parseNaira('')).toBeNull();
    expect(parseNaira(null)).toBeNull();
    expect(parseNaira(undefined)).toBeNull();
  });
  it('rejects more than two decimals, junk and overflow', () => {
    expect(() => parseNaira('1.234')).toThrow();
    expect(() => parseNaira('12abc')).toThrow();
    expect(() => parseNaira('1e5')).toThrow();
    expect(() => parseNaira('90071992547409.92')).toThrow(/too large/);
  });
});

describe('formatting', () => {
  it('formats kobo as naira with two decimals', () => {
    expect(formatNaira(123456789)).toBe('₦1,234,567.89');
    expect(formatNaira(5)).toBe('₦0.05');
    expect(formatNaira(-2510)).toBe('-₦25.10');
    expect(formatNaira(100, { symbol: false })).toBe('1.00');
    expect(formatNaira(0, { blankZero: true })).toBe('—');
    expect(formatNaira(null)).toBe('—');
    expect(formatNaira(10n ** 17n)).toBe('₦1,000,000,000,000,000.00');
  });
  it('produces plain decimal strings for CSV/inputs', () => {
    expect(koboToDecimalString(123456789)).toBe('1234567.89');
    expect(koboToDecimalString(-7)).toBe('-0.07');
    expect(koboToDecimalString(null)).toBe('');
  });
  it('compacts for chart axes', () => {
    expect(formatNairaCompact(1_250_000_000_00)).toBe('₦1.3bn');
    expect(formatNairaCompact(12_500_000_00)).toBe('₦12.5m');
  });
});

describe('percentages', () => {
  it('scales to 4 decimals', () => {
    expect(parsePercentScaled('25')).toBe(250000n);
    expect(parsePercentScaled('12.3456%')).toBe(123456n);
    expect(parsePercentScaled(100)).toBe(1000000n);
  });
  it('rejects > 100 and > 4 decimals', () => {
    expect(() => parsePercentScaled('100.0001')).toThrow();
    expect(() => parsePercentScaled('1.23456')).toThrow();
    expect(() => parsePercentScaled('-5')).toThrow();
  });
  it('pctOf rounds half away from zero to the kobo, like SQL round()', () => {
    expect(pctOf(1000, 50)).toBe(500n);
    expect(pctOf(1, 50)).toBe(1n);        // 0.5 kobo -> 1
    expect(pctOf(3, 50)).toBe(2n);        // 1.5 -> 2
    expect(pctOf(-3, 50)).toBe(-2n);      // -1.5 -> -2
    expect(pctOf(333, '33.3333')).toBe(111n);
    expect(pctOf(1_000_000_000_00, '12.5')).toBe(12_500_000_000n);
  });
});
