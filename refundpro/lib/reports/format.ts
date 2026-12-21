import { formatNaira } from '../money';
import { formatDate, formatDateTime } from '../dates';
import type { Cell, Col, Row, TableSection } from './types';

export function fmtCell(v: Cell, kind: Col['kind'] = 'text'): string {
  if (v === null || v === undefined || v === '') return kind === 'money' ? '—' : '';
  switch (kind) {
    case 'money': return formatNaira(Number(v));
    case 'date': return formatDate(String(v));
    case 'datetime': return formatDateTime(String(v));
    case 'pct': return `${Number(v).toFixed(2)}%`;
    case 'int': return String(v);
    default: return String(v);
  }
}

/** Totals row for columns flagged total (or every money column when none flagged). */
export function totalsRow(t: TableSection): Row | null {
  if (!t.totals || !t.rows.length) return null;
  const flagged = t.columns.some((c) => c.total);
  const row: Row = {};
  let any = false;
  for (const c of t.columns) {
    if ((flagged && c.total) || (!flagged && c.kind === 'money')) {
      row[c.key] = t.rows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0);
      any = true;
    }
  }
  if (!any) return null;
  row[t.columns[0].key] = row[t.columns[0].key] ?? 'TOTAL';
  return row;
}

/** Plain decimal (no symbol, no grouping) for spreadsheets */
export function rawCell(v: Cell, kind: Col['kind'] = 'text'): string | number | null {
  if (v === null || v === undefined || v === '') return null;
  if (kind === 'money') return Number(v) / 100;
  if (kind === 'pct' || kind === 'int') return Number(v);
  if (kind === 'date' || kind === 'datetime') return fmtCell(v, kind);
  return String(v);
}
