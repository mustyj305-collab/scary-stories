/**
 * Money helpers. All amounts are integer kobo (1 NGN = 100 kobo).
 * Parsing and formatting never go through floating point.
 */
export type Kobo = number;

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/** Parse a user-entered naira amount ("1,234,567.89", "₦ 500") into kobo. */
export function parseNaira(input: string | null | undefined): Kobo | null {
  if (input === null || input === undefined) return null;
  const cleaned = String(input).replace(/[₦,\s]/g, '').replace(/^NGN/i, '');
  if (cleaned === '') return null;
  const m = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!m) throw new Error(`Invalid amount: "${input}". Use digits with up to two decimal places.`);
  const kobo = BigInt(m[2]) * 100n + BigInt((m[3] ?? '').padEnd(2, '0') || '0');
  const signed = m[1] ? -kobo : kobo;
  if (signed > MAX_SAFE || signed < -MAX_SAFE) throw new Error('Amount is too large');
  return Number(signed);
}

/** Format kobo as ₦1,234,567.89 */
export function formatNaira(kobo: Kobo | bigint | null | undefined, opts: { symbol?: boolean; blankZero?: boolean } = {}): string {
  if (kobo === null || kobo === undefined) return '—';
  const v = BigInt(kobo);
  if (opts.blankZero && v === 0n) return '—';
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const naira = abs / 100n;
  const k = (abs % 100n).toString().padStart(2, '0');
  const body = `${naira.toLocaleString('en-NG')}.${k}`;
  return `${neg ? '-' : ''}${opts.symbol === false ? '' : '₦'}${body}`;
}

/** Plain decimal string for inputs / CSV ("1234567.89") */
export function koboToDecimalString(kobo: Kobo | bigint | null | undefined): string {
  if (kobo === null || kobo === undefined) return '';
  const v = BigInt(kobo);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  return `${neg ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

/** Compact form for chart axes: ₦12.5m, ₦3.2bn */
export function formatNairaCompact(kobo: Kobo | null | undefined): string {
  if (kobo === null || kobo === undefined) return '—';
  const n = kobo / 100;
  const abs = Math.abs(n);
  if (abs >= 1e9) return `₦${(n / 1e9).toFixed(1)}bn`;
  if (abs >= 1e6) return `₦${(n / 1e6).toFixed(1)}m`;
  if (abs >= 1e3) return `₦${(n / 1e3).toFixed(0)}k`;
  return `₦${n.toFixed(0)}`;
}

/** Parse a percentage with up to 4 decimals into a scaled integer (25.5% -> 255000n). */
export function parsePercentScaled(input: string | number): bigint {
  const s = String(input).trim().replace(/%$/, '');
  const m = /^(\d{1,3})(?:\.(\d{1,4}))?$/.exec(s);
  if (!m) throw new Error(`Invalid percentage: "${input}"`);
  const scaled = BigInt(m[1]) * 10000n + BigInt((m[2] ?? '').padEnd(4, '0') || '0');
  if (scaled > 1000000n) throw new Error('Percentage cannot exceed 100');
  return scaled;
}

/** base * pct / 100, rounded half-up to the kobo (matches SQL public.pct_of). */
export function pctOf(baseKobo: Kobo | bigint, pct: string | number): bigint {
  const base = BigInt(baseKobo);
  const scaled = parsePercentScaled(pct);
  const num = base * scaled;
  const den = 1000000n;
  if (num >= 0n) return (num + den / 2n) / den;
  return -((-num + den / 2n) / den);
}
