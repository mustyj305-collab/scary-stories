import { describe, it, expect, beforeAll, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { formatDate, formatDateTime, parseDateInput, daysBetween } from '@/lib/dates';
import { validatePassword } from '@/lib/password';
import { rateLimit } from '@/lib/ratelimit';
import { rowsFromGrid, parseStatementDate } from '@/lib/statement-import';

describe('dates (DD/MM/YYYY, Africa/Lagos)', () => {
  it('formats calendar dates without timezone drift', () => {
    expect(formatDate('2026-01-31')).toBe('31/01/2026');
    expect(formatDate(null)).toBe('—');
    expect(formatDate('not a date')).toBe('—');
  });
  it('renders timestamps in Lagos time (UTC+1)', () => {
    expect(formatDateTime('2026-03-01T23:30:00Z')).toBe('02/03/2026 00:30');
  });
  it('parses DD/MM/YYYY and ISO input', () => {
    expect(parseDateInput('5/3/2026')).toBe('2026-03-05');
    expect(parseDateInput('2026-03-05')).toBe('2026-03-05');
    expect(parseDateInput('')).toBeNull();
    expect(() => parseDateInput('03-05-26')).toThrow(/DD\/MM\/YYYY/);
  });
  it('counts days between calendar dates', () => {
    expect(daysBetween('2026-02-27', '2026-03-01')).toBe(2);
  });
});

describe('password policy', () => {
  it('requires 12+ characters with mixed classes', () => {
    expect(validatePassword('Short1!')).toMatch(/12/);
    expect(validatePassword('alllowercase123!')).toMatch(/upper/);
    expect(validatePassword('Correct-Horse-42')).toBeNull();
  });
});

describe('rate limiter', () => {
  it('allows up to the limit within the window, then blocks', () => {
    const key = `t-${Math.random()}`;
    for (let i = 0; i < 3; i++) expect(rateLimit(key, 3, 60_000).ok).toBe(true);
    const r = rateLimit(key, 3, 60_000);
    expect(r.ok).toBe(false);
    expect(r.retryAfter).toBeGreaterThan(0);
  });
  it('resets after the window', () => {
    vi.useFakeTimers();
    const key = `t-${Math.random()}`;
    rateLimit(key, 1, 1000);
    expect(rateLimit(key, 1, 1000).ok).toBe(false);
    vi.advanceTimersByTime(1500);
    expect(rateLimit(key, 1, 1000).ok).toBe(true);
    vi.useRealTimers();
  });
});

describe('bank statement import', () => {
  it('reads Nigerian bank layouts with separate credit/debit columns', () => {
    const grid = [
      ['Account statement'],
      ['Trans Date', 'Narration', 'Ref No', 'Debit', 'Credit', 'Balance'],
      ['01/03/2026', 'Opening balance', '', '', '', '1,000.00'],
      ['02/03/2026', 'FIRS REFUND', 'S123', '', '1,500,000.50', '1,501,000.50'],
      ['03-Mar-2026', 'TRF TO VENDOR', 'S124', '250,000.00', '', '1,251,000.50'],
      ['bad', 'x', '', '', '5.00', ''],
    ];
    const r = rowsFromGrid(grid);
    expect(r.rows).toEqual([
      { date: '2026-03-02', description: 'FIRS REFUND', reference: 'S123', amount_kobo: 150000050, balance_kobo: 150100050 },
      { date: '2026-03-03', description: 'TRF TO VENDOR', reference: 'S124', amount_kobo: -25000000, balance_kobo: 125100050 },
    ]);
    expect(r.skipped).toBe(2);
    expect(r.errors[0]).toMatch(/unreadable date "bad"/);
  });
  it('reads a signed Amount column, (brackets) and DR markers', () => {
    const r = rowsFromGrid([
      ['Date', 'Description', 'Amount'],
      ['2026-04-01', 'a', '(100.00)'],
      ['2026-04-02', 'b', '200.00 DR'],
      ['2026-04-03', 'c', 1234.56],
    ]);
    expect(r.rows.map((x) => x.amount_kobo)).toEqual([-10000, -20000, 123456]);
  });
  it('rejects grids without the needed columns', () => {
    expect(rowsFromGrid([['foo', 'bar']]).errors[0]).toMatch(/Date column/);
    expect(rowsFromGrid([['Date', 'Narration']]).errors[0]).toMatch(/Amount/);
  });
  it('parses Excel serials and rejects impossible dates', () => {
    expect(parseStatementDate(46082)).toBe('2026-03-01');
    expect(parseStatementDate('31/02/2026')).toBeNull();
  });
});

describe('bank data encryption', () => {
  beforeAll(() => { process.env.BANK_DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64'); });

  it('round-trips with AES-256-GCM, random IVs, and keeps only last 4 in clear', async () => {
    const { encryptSecret, decryptSecret, sealAccountNumber } = await import('@/lib/crypto');
    const a = encryptSecret('0123456789');
    const b = encryptSecret('0123456789');
    expect(a).not.toBe(b);
    expect(a).not.toContain('0123456789');
    expect(decryptSecret(a)).toBe('0123456789');
    expect(sealAccountNumber('012-345 6789')).toMatchObject({ last4: '6789' });
    expect(sealAccountNumber('')).toEqual({ enc: null, last4: null });
    expect(() => sealAccountNumber('123')).toThrow();
  });

  it('detects tampering', async () => {
    const { encryptSecret, decryptSecret } = await import('@/lib/crypto');
    const enc = encryptSecret('0123456789');
    const buf = Buffer.from(enc.slice(3), 'base64');
    buf[buf.length - 1] ^= 1;
    expect(() => decryptSecret('v1:' + buf.toString('base64'))).toThrow();
  });

  it('fails closed with a missing or wrong-size key', async () => {
    const { encryptSecret } = await import('@/lib/crypto');
    const saved = process.env.BANK_DATA_ENCRYPTION_KEY;
    process.env.BANK_DATA_ENCRYPTION_KEY = randomBytes(16).toString('base64');
    expect(() => encryptSecret('x')).toThrow(/32 bytes/);
    delete process.env.BANK_DATA_ENCRYPTION_KEY;
    expect(() => encryptSecret('x')).toThrow(/not configured/);
    process.env.BANK_DATA_ENCRYPTION_KEY = saved;
  });
});
