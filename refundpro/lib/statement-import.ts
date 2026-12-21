import { parseNaira } from './money';

/** A normalised bank statement row: amount is signed (+ credit into the account, − debit out of it). */
export interface StatementRow { date: string; description: string | null; reference: string | null; amount_kobo: number; balance_kobo: number | null }

const H = {
  date: ['date', 'trans date', 'transaction date', 'txn date', 'value date', 'posting date', 'tran date'],
  description: ['description', 'narration', 'details', 'remarks', 'particulars', 'transaction details'],
  reference: ['reference', 'ref', 'ref no', 'reference number', 'cheque no', 'session id', 'transaction id', 'doc no'],
  credit: ['credit', 'credits', 'cr', 'deposit', 'deposits', 'money in', 'lodgement', 'credit amount'],
  debit: ['debit', 'debits', 'dr', 'withdrawal', 'withdrawals', 'money out', 'debit amount'],
  amount: ['amount', 'transaction amount', 'amt'],
  balance: ['balance', 'running balance', 'closing balance', 'available balance', 'ledger balance'],
};

function norm(s: unknown) { return String(s ?? '').trim().toLowerCase().replace(/[_.]+/g, ' ').replace(/\s+/g, ' ').replace(/\(₦\)|\(ngn\)|ngn|₦/g, '').trim(); }

function findCol(headers: string[], names: string[]) {
  const i = headers.findIndex((h) => names.includes(h));
  return i >= 0 ? i : headers.findIndex((h) => names.some((n) => h.startsWith(n + ' ') || h.endsWith(' ' + n)));
}

/** Parse DD/MM/YYYY (Nigerian default), DD-MM-YYYY, YYYY-MM-DD, DD-Mon-YYYY, or a JS Date. Returns ISO yyyy-mm-dd. */
export function parseStatementDate(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 20000 && v < 80000) { // Excel serial
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    return d.toISOString().slice(0, 10);
  }
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/);
  if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return valid(`${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`); }
  m = s.match(/^(\d{1,2})[\s\-/]([A-Za-z]{3})[A-Za-z]*[\s\-/,]+(\d{2,4})/);
  if (m) {
    const mon = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].toLowerCase());
    if (mon >= 0) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return valid(`${y}-${String(mon + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`); }
  }
  return null;
}
function valid(iso: string) { const d = new Date(iso + 'T00:00:00Z'); return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null; }

function money(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return null;
    // Spreadsheet cells arrive as doubles; take the shortest decimal form so 1234.56 stays exact.
    const str = String(v);
    return /^-?\d+(\.\d{1,2})?$/.test(str) ? parseNaira(str) : Math.round(v * 100);
  }
  let s = String(v).trim();
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /\bdr\b/i.test(s);
  s = s.replace(/[()]/g, '').replace(/\b(cr|dr)\b/gi, '').replace(/^-/, '').trim();
  if (!s) return null;
  const k = parseNaira(s);
  return k === null ? null : neg ? -k : k;
}

/**
 * Convert a grid (first row with a recognisable date column is the header) into statement rows.
 * Rows with no date or a zero amount (e.g. opening-balance lines) are skipped and counted.
 */
export function rowsFromGrid(grid: unknown[][]): { rows: StatementRow[]; skipped: number; errors: string[] } {
  const errors: string[] = [];
  const hIdx = grid.findIndex((r) => r.some((c) => H.date.includes(norm(c))));
  if (hIdx < 0) return { rows: [], skipped: 0, errors: ['No header row with a Date column was found'] };
  const headers = grid[hIdx].map(norm);
  const c = {
    date: findCol(headers, H.date), description: findCol(headers, H.description), reference: findCol(headers, H.reference),
    credit: findCol(headers, H.credit), debit: findCol(headers, H.debit), amount: findCol(headers, H.amount), balance: findCol(headers, H.balance),
  };
  if (c.amount < 0 && (c.credit < 0 || c.debit < 0)) return { rows: [], skipped: 0, errors: ['Need either an Amount column or both Credit and Debit columns'] };
  const rows: StatementRow[] = []; let skipped = 0;
  grid.slice(hIdx + 1).forEach((r, i) => {
    if (!r || r.every((x) => x === null || x === undefined || String(x).trim() === '')) return;
    const date = parseStatementDate(r[c.date]);
    let amount: number | null;
    if (c.credit >= 0 && c.debit >= 0) {
      const cr = money(r[c.credit]) ?? 0; const dr = money(r[c.debit]) ?? 0;
      amount = Math.abs(cr) - Math.abs(dr);
    } else amount = money(r[c.amount]);
    if (!date || !amount) { skipped++; if (!date && amount) errors.push(`Row ${hIdx + i + 2}: unreadable date "${String(r[c.date] ?? '')}"`); return; }
    rows.push({
      date, amount_kobo: amount,
      description: c.description >= 0 ? (String(r[c.description] ?? '').trim() || null) : null,
      reference: c.reference >= 0 ? (String(r[c.reference] ?? '').trim() || null) : null,
      balance_kobo: c.balance >= 0 ? money(r[c.balance]) : null,
    });
  });
  return { rows, skipped, errors: errors.slice(0, 20) };
}
