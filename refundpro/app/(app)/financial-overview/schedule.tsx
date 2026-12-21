'use client';
import { Fragment, useMemo, useState, useEffect, useActionState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronRight, Columns3, Printer, FileDown, FileSpreadsheet } from 'lucide-react';
import { formatNaira, koboToDecimalString } from '@/lib/money';
import { cn } from '@/lib/utils';
import { editScheduleCell } from './actions';

export interface SchedRow {
  id: string; reference: string; company_id: string; company_name: string; tax_year: number; status: string; payment_status: string;
  available_kobo: number; applied_kobo: number; approved_kobo: number; received_kobo: number; client_percentage: number;
  client_kobo: number; rard_kobo: number; auditor_kobo: number; external_fac_kobo: number; internal_fac_kobo: number | null;
  other_kobo: number; total_allocated_kobo: number; total_paid_kobo: number; outstanding_kobo: number; unallocated_kobo: number;
  client_paid_kobo: number; client_outstanding_kobo: number; service_charges_kobo: number;
  lines: { label: string; category: string; basis: string; effective_kobo: number; paid_kobo: number; status: string }[];
}
type Col = { key: keyof SchedRow | 'sn'; label: string; money?: boolean; edit?: 'money' | 'pct'; field?: string; w: number; views: ('internal' | 'external')[] };

const COLS: Col[] = [
  { key: 'sn', label: 'S/N', w: 48, views: ['internal', 'external'] },
  { key: 'company_name', label: 'Taxpayer', w: 220, views: ['internal', 'external'] },
  { key: 'available_kobo', label: 'Available Amount', money: true, edit: 'money', field: 'available_credit_kobo', w: 150, views: ['internal', 'external'] },
  { key: 'applied_kobo', label: 'Applied Amount', money: true, edit: 'money', field: 'applied_amount_kobo', w: 150, views: ['internal', 'external'] },
  { key: 'approved_kobo', label: 'Approved Amount', money: true, edit: 'money', field: 'approved_amount_kobo', w: 150, views: ['internal', 'external'] },
  { key: 'received_kobo', label: 'Amount Received', money: true, w: 150, views: ['internal', 'external'] },
  { key: 'client_percentage', label: 'Client %', edit: 'pct', field: 'client_percentage', w: 80, views: ['internal', 'external'] },
  { key: 'client_kobo', label: 'Client Entitlement', money: true, w: 150, views: ['internal', 'external'] },
  { key: 'rard_kobo', label: 'RARD Allocation', money: true, w: 140, views: ['internal'] },
  { key: 'auditor_kobo', label: 'Auditors', money: true, w: 130, views: ['internal'] },
  { key: 'external_fac_kobo', label: 'External Facilitators', money: true, w: 150, views: ['internal'] },
  { key: 'internal_fac_kobo', label: 'Internal Facilitators', money: true, w: 150, views: ['internal'] },
  { key: 'other_kobo', label: 'Other Expenses', money: true, w: 130, views: ['internal'] },
  { key: 'service_charges_kobo', label: 'Agreed Service Charges & Deductions', money: true, w: 180, views: ['external'] },
  { key: 'total_allocated_kobo', label: 'Total Allocated', money: true, w: 150, views: ['internal'] },
  { key: 'total_paid_kobo', label: 'Total Paid', money: true, w: 140, views: ['internal'] },
  { key: 'client_paid_kobo', label: 'Paid to Client', money: true, w: 140, views: ['external'] },
  { key: 'outstanding_kobo', label: 'Outstanding Balance', money: true, w: 150, views: ['internal'] },
  { key: 'client_outstanding_kobo', label: 'Client Balance Outstanding', money: true, w: 160, views: ['external'] },
  { key: 'unallocated_kobo', label: 'Unallocated Balance', money: true, w: 150, views: ['internal'] },
  { key: 'payment_status', label: 'Status', w: 120, views: ['internal', 'external'] },
];
const STATUS_CLS: Record<string, string> = {
  fully_paid: 'bg-emerald/15 text-emerald', part_paid: 'bg-amber-100 text-amber-800', received: 'bg-blue-100 text-blue-700',
  awaiting_payment: 'bg-slate-100 text-slate-700', not_approved: 'bg-slate-100 text-slate-500',
};

function EditCell({ row, col, canEdit }: { row: SchedRow; col: Col; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  const [state, action, pending] = useActionState(editScheduleCell, { ok: false });
  const router = useRouter();
  useEffect(() => { if (state.ok && state.at) { setEditing(false); router.refresh(); } }, [state.at]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = row[col.key as keyof SchedRow] as number;
  const shown = col.edit === 'pct' ? `${Number(v)}%` : formatNaira(v);
  if (!canEdit) return <span className={col.money ? 'money' : ''}>{shown}</span>;
  if (!editing) return <button type="button" onClick={() => setEditing(true)} className={cn('w-full rounded px-1 text-right hover:bg-emerald/10', col.money && 'money')} title="Click to edit">{shown}</button>;
  return (
    <form action={action} className="space-y-1 text-left">
      <input type="hidden" name="id" value={row.id} /><input type="hidden" name="field" value={col.field} />
      <input name="value" autoFocus defaultValue={col.edit === 'pct' ? String(v) : koboToDecimalString(v)} className="input py-0.5 text-right text-xs" />
      <input name="reason" required minLength={3} placeholder="Reason for change" className="input py-0.5 text-xs" />
      <div className="flex gap-1"><button disabled={pending} className="btn-primary btn-sm">{pending ? '…' : 'Save'}</button><button type="button" onClick={() => setEditing(false)} className="btn-ghost btn-sm">Cancel</button></div>
      {!state.ok && state.message && <p className="text-xs text-danger">{state.message}</p>}
    </form>
  );
}

export function Schedule({ rows, view, canEdit, exportBase }: { rows: SchedRow[]; view: 'internal' | 'external'; canEdit: boolean; exportBase: string }) {
  const cols = COLS.filter((c) => c.views.includes(view) && !(c.key === 'internal_fac_kobo' && rows.some((r) => r.internal_fac_kobo === null)));
  const storeKey = `rp-schedule-${view}`;
  const [hidden, setHidden] = useState<string[]>([]);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState<{ key: string; asc: boolean }>({ key: 'company_name', asc: true });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState(false);
  useEffect(() => { try { const s = JSON.parse(localStorage.getItem(storeKey) ?? '{}'); setHidden(s.hidden ?? []); setWidths(s.widths ?? {}); } catch { /* ignore */ } }, [storeKey]);
  useEffect(() => { localStorage.setItem(storeKey, JSON.stringify({ hidden, widths })); }, [hidden, widths, storeKey]);

  const visible = cols.filter((c) => !hidden.includes(c.key));
  const data = useMemo(() => {
    const t = q.trim().toLowerCase();
    const f = rows.filter((r) => (!t || r.company_name.toLowerCase().includes(t) || r.reference.toLowerCase().includes(t)) && (!status || r.payment_status === status));
    return [...f].sort((a, b) => {
      const av = a[sort.key as keyof SchedRow] as never; const bv = b[sort.key as keyof SchedRow] as never;
      const c = typeof av === 'number' ? (av as number) - (bv as number) : String(av ?? '').localeCompare(String(bv ?? ''));
      return sort.asc ? c : -c;
    });
  }, [rows, q, status, sort]);
  const total = (k: keyof SchedRow) => data.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const startResize = (key: string, e: React.PointerEvent) => {
    const start = e.clientX; const w0 = widths[key] ?? cols.find((c) => c.key === key)!.w;
    const move = (ev: PointerEvent) => setWidths((w) => ({ ...w, [key]: Math.max(60, w0 + ev.clientX - start) }));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  return (
    <div>
      <div className="no-print mb-3 flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search taxpayer or reference…" className="input w-64" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="input w-auto"><option value="">All payment statuses</option>
          {Object.keys(STATUS_CLS).map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</select>
        <div className="relative">
          <button type="button" onClick={() => setMenu(!menu)} className="btn-outline"><Columns3 className="h-4 w-4" /> Columns</button>
          {menu && <div className="absolute z-20 mt-1 w-64 rounded-lg border border-slate-200 bg-white p-2 shadow-lg dark:border-navy-600 dark:bg-navy-800">
            {cols.map((c) => <label key={c.key} className="flex items-center gap-2 px-1 py-0.5 text-sm"><input type="checkbox" checked={!hidden.includes(c.key)} onChange={(e) => setHidden((h) => e.target.checked ? h.filter((x) => x !== c.key) : [...h, c.key])} />{c.label}</label>)}
            <button type="button" className="btn-ghost btn-sm mt-1" onClick={() => { setHidden([]); setWidths({}); }}>Reset layout</button></div>}
        </div>
        <span className="ml-auto flex gap-2">
          <a className="btn-outline" href={`${exportBase}&format=pdf`}><FileDown className="h-4 w-4" /> PDF</a>
          <a className="btn-outline" href={`${exportBase}&format=xlsx`}><FileSpreadsheet className="h-4 w-4" /> Excel</a>
          <button type="button" className="btn-outline" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</button>
        </span>
      </div>
      <div className="print-landscape max-h-[70vh] overflow-auto rounded-xl border border-slate-200 bg-white dark:border-navy-600 dark:bg-navy-900">
        <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-10">
            <tr>{visible.map((c, i) => (
              <th key={c.key} style={{ width: widths[c.key] ?? c.w, minWidth: widths[c.key] ?? c.w }}
                className={cn('relative select-none border-b border-slate-200 bg-navy px-2 py-2 text-left text-xs font-semibold text-white dark:border-navy-600', i < 2 && 'sticky z-20', i === 0 && 'left-0', i === 1 && 'left-12', (c.money || c.edit) && 'text-right')}>
                <button type="button" className="w-full text-inherit" style={{ textAlign: 'inherit' }} onClick={() => setSort((s) => ({ key: c.key === 'sn' ? 'company_name' : c.key, asc: s.key === c.key ? !s.asc : true }))}>
                  {c.label}{sort.key === c.key && (sort.asc ? ' ▲' : ' ▼')}</button>
                <span onPointerDown={(e) => startResize(c.key, e)} className="no-print absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-emerald" aria-hidden />
              </th>))}</tr>
          </thead>
          <tbody>
            {data.map((r, idx) => (
              <Fragment key={r.id}>
                <tr className="hover:bg-slate-50 dark:hover:bg-navy-800">
                  {visible.map((c, i) => {
                    const stick = cn(i < 2 && 'sticky z-[5] bg-white dark:bg-navy-900', i === 0 && 'left-0', i === 1 && 'left-12');
                    let content: React.ReactNode;
                    if (c.key === 'sn') content = <button type="button" className="no-print inline-flex items-center gap-0.5" onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })} aria-label="Expand breakdown">{open.has(r.id) ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}{idx + 1}</button>;
                    else if (c.key === 'company_name') content = <><a className="link" href={`/applications/${r.id}?tab=finance`}>{r.company_name}</a><div className="font-mono text-[10px] text-slate-500">{r.reference} · {r.tax_year}</div></>;
                    else if (c.key === 'payment_status') content = <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_CLS[r.payment_status])}>{r.payment_status.replace('_', ' ')}</span>;
                    else if (c.edit) content = <EditCell row={r} col={c} canEdit={canEdit && view === 'internal'} />;
                    else { const v = r[c.key as keyof SchedRow] as number | null; content = <span className={cn('money', c.key === 'unallocated_kobo' && v !== 0 && 'font-semibold text-amber-700', (v ?? 0) < 0 && 'text-danger')}>{v === null ? '—' : formatNaira(v)}</span>; }
                    return <td key={c.key} className={cn('border-b border-slate-100 px-2 py-1.5 align-top dark:border-navy-700', (c.money || c.edit) && 'text-right tabular-nums', stick)}>{content}</td>;
                  })}
                </tr>
                {open.has(r.id) && (
                  <tr><td colSpan={visible.length} className="border-b border-slate-100 bg-slate-50 px-6 py-2 dark:border-navy-700 dark:bg-navy-800">
                    <table className="text-xs"><thead><tr className="text-slate-500"><th className="pr-6 text-left">Allocation</th><th className="pr-6 text-left">Basis</th><th className="pr-6 text-right">Amount</th><th className="pr-6 text-right">Paid</th><th className="text-left">Status</th></tr></thead>
                      <tbody>{r.lines.map((l, i) => <tr key={i}><td className="pr-6">{l.label}</td><td className="pr-6">{l.basis}</td><td className="money pr-6 text-right">{formatNaira(l.effective_kobo)}</td><td className="money pr-6 text-right">{formatNaira(l.paid_kobo)}</td><td>{l.status}</td></tr>)}
                        {!r.lines.length && <tr><td colSpan={5} className="text-slate-500">No allocation lines.</td></tr>}</tbody></table>
                  </td></tr>)}
              </Fragment>))}
            {!data.length && <tr><td colSpan={visible.length} className="px-3 py-6 text-center text-slate-500">No applications match.</td></tr>}
          </tbody>
          <tfoot className="sticky bottom-0 z-10">
            <tr>{visible.map((c, i) => (
              <td key={c.key} className={cn('border-t-2 border-navy bg-slate-100 px-2 py-2 font-semibold dark:bg-navy-800', (c.money || c.edit) && 'text-right tabular-nums', i < 2 && 'sticky z-20', i === 0 && 'left-0', i === 1 && 'left-12')}>
                {c.key === 'company_name' ? `TOTAL (${data.length})` : c.money ? <span className="money">{formatNaira(total(c.key as keyof SchedRow))}</span> : ''}</td>))}</tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
