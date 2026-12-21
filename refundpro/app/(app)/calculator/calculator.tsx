'use client';
import { useMemo, useState } from 'react';
import { Plus, Trash2, RotateCcw } from 'lucide-react';
import { computeAllocations, DEFAULT_TEMPLATE, type AllocationLineInput } from '@/lib/allocation';
import { ALLOCATION_BASES, ALLOCATION_CATEGORIES, type AllocationBasis, type AllocationCategory } from '@/lib/constants';
import { formatNaira, parseNaira, koboToDecimalString } from '@/lib/money';
import { cn } from '@/lib/utils';

export interface CalcApp { id: string; label: string; amounts: { available: number; applied: number; approved: number; received: number; serviceFee: number }; lines: AllocationLineInput[] }
type Amt = 'available' | 'applied' | 'approved' | 'received' | 'serviceFee';
const AMT_LABELS: [Amt, string][] = [['available', 'A. Total available tax credit'], ['applied', 'B. Amount applied for'], ['approved', 'C. Approved refund amount'], ['received', 'D. Actual amount received'], ['serviceFee', 'Agreed service fee']];

export function Calculator({ apps, canConfidential }: { apps: CalcApp[]; canConfidential: boolean }) {
  const [amounts, setAmounts] = useState<Record<Amt, string>>({ available: '120,000,000.00', applied: '110,000,000.00', approved: '100,000,000.00', received: '100,000,000.00', serviceFee: '0.00' });
  const [lines, setLines] = useState<AllocationLineInput[]>(DEFAULT_TEMPLATE.filter((l) => canConfidential || l.category !== 'internal_facilitator'));
  const [loaded, setLoaded] = useState('');
  const a = useMemo(() => Object.fromEntries(AMT_LABELS.map(([k]) => [k, parseNaira(amounts[k]) ?? 0])) as Record<Amt, number>, [amounts]);
  const result = useMemo(() => computeAllocations(a, lines), [a, lines]);
  const upd = (i: number, patch: Partial<AllocationLineInput>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const load = (id: string) => {
    setLoaded(id);
    const app = apps.find((x) => x.id === id);
    if (!app) return;
    setAmounts(Object.fromEntries(AMT_LABELS.map(([k]) => [k, koboToDecimalString(app.amounts[k])])) as Record<Amt, string>);
    setLines(app.lines.length ? app.lines : DEFAULT_TEMPLATE);
  };

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <section className="card card-pad space-y-3">
        <h2 className="text-sm font-semibold">Inputs</h2>
        <label className="block text-sm"><span className="label">Load an application (optional)</span>
          <select value={loaded} onChange={(e) => load(e.target.value)} className="input"><option value="">— scenario —</option>{apps.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
        {AMT_LABELS.map(([k, lab]) => (
          <label key={k} className="block text-sm"><span className="label">{lab} (₦)</span>
            <input value={amounts[k]} onChange={(e) => setAmounts((m) => ({ ...m, [k]: e.target.value }))} inputMode="decimal" className={cn('input text-right', parseNaira(amounts[k]) === null && amounts[k] && 'border-danger')} /></label>))}
        <button type="button" className="btn-ghost btn-sm" onClick={() => { setLines(DEFAULT_TEMPLATE.filter((l) => canConfidential || l.category !== 'internal_facilitator')); setLoaded(''); }}><RotateCcw className="h-3.5 w-3.5" /> Reset to proposed template</button>
        <p className="text-xs text-slate-500">What-if calculator. It uses the same rules as the database (exact kobo arithmetic, half-up rounding). Nothing is saved; apply real changes on the application’s Financial tab where they are audited.</p>
      </section>

      <section className="card card-pad space-y-3 xl:col-span-2">
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Allocation lines</h2>
          <button type="button" className="btn-outline btn-sm" onClick={() => setLines((ls) => [...ls, { category: 'operational', label: 'New line', method: 'percentage', percentage: 0, basis: 'received_amount' }])}><Plus className="h-3.5 w-3.5" /> Add line</button></div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>Category / label</th><th>Method</th><th>Rate / amount</th><th>Basis</th><th className="num">Basis amount</th><th className="num">Calculated</th><th>Override (₦)</th><th className="num">Effective</th><th /></tr></thead>
            <tbody>{result.lines.map((l, i) => (
              <tr key={i}>
                <td><select value={l.category} onChange={(e) => upd(i, { category: e.target.value as AllocationCategory })} className="input py-1 text-xs">{Object.entries(ALLOCATION_CATEGORIES).filter(([k]) => canConfidential || k !== 'internal_facilitator').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                  <input value={l.label} onChange={(e) => upd(i, { label: e.target.value })} className="input mt-1 py-1 text-xs" /></td>
                <td><select value={l.method} onChange={(e) => upd(i, { method: e.target.value as 'percentage' | 'fixed' })} className="input py-1 text-xs"><option value="percentage">%</option><option value="fixed">Fixed</option></select></td>
                <td>{l.method === 'percentage'
                  ? <input value={String(l.percentage ?? '')} onChange={(e) => upd(i, { percentage: e.target.value })} className="input w-20 py-1 text-right text-xs" aria-label="Percentage" />
                  : <input defaultValue={koboToDecimalString(l.fixedKobo ?? 0)} onChange={(e) => upd(i, { fixedKobo: parseNaira(e.target.value) ?? 0 })} className="input w-32 py-1 text-right text-xs" aria-label="Fixed amount" />}</td>
                <td>{l.method === 'percentage' ? <select value={l.basis} onChange={(e) => upd(i, { basis: e.target.value as AllocationBasis })} className="input py-1 text-xs">{Object.entries(ALLOCATION_BASES).filter(([k]) => !['fixed', 'custom'].includes(k)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select> : <span className="text-xs text-slate-500">Fixed amount</span>}</td>
                <td className="num text-xs">{l.method === 'percentage' ? <span className="money">{formatNaira(l.basisKobo)}</span> : '—'}</td>
                <td className="num"><span className="money">{formatNaira(l.computedKobo)}</span></td>
                <td><input value={l.overrideKobo == null ? '' : koboToDecimalString(l.overrideKobo)} onChange={(e) => upd(i, { overrideKobo: e.target.value.trim() ? parseNaira(e.target.value) : null })} placeholder="—" className="input w-32 py-1 text-right text-xs" /></td>
                <td className="num font-semibold"><span className="money">{formatNaira(l.effectiveKobo)}</span></td>
                <td><button type="button" aria-label="Remove line" className="btn-ghost btn-sm" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></button></td>
              </tr>))}</tbody>
            <tfoot><tr className="font-semibold"><td className="px-3 py-2" colSpan={7}>Total allocated</td><td className="num px-3 py-2"><span className="money">{formatNaira(result.total)}</span></td><td /></tr></tfoot>
          </table>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {([['Fund base', result.fundBase], ['Client entitlement', result.client], ['Unallocated', result.unallocated], ['Company revenue', result.revenue], ['Net profit (retained)', result.netProfit]] as [string, number][]).map(([k, v]) => (
            <div key={k} className="rounded-lg bg-slate-50 p-3 dark:bg-navy-800"><div className="text-xs text-slate-500">{k}</div><div className={cn('money font-semibold', v < 0 && 'text-danger')}>{formatNaira(v)}</div></div>))}
        </div>
        <ul className="space-y-1">{result.alerts.map((x, i) => <li key={i} className={cn('rounded-lg px-3 py-1.5 text-sm', x.severity === 'danger' ? 'bg-red-50 text-red-700' : x.severity === 'warning' ? 'bg-amber-50 text-amber-800' : 'bg-blue-50 text-blue-700')}>{x.message}</li>)}
          {!result.alerts.length && <li className="rounded-lg bg-emerald/10 px-3 py-1.5 text-sm text-emerald">Allocations balance with no alerts.</li>}</ul>
      </section>
    </div>
  );
}
