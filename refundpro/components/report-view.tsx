import { fmtCell, totalsRow } from '@/lib/reports/format';
import { formatDateTime } from '@/lib/dates';
import type { Branding, ReportData } from '@/lib/reports/types';

const NUMERIC = new Set(['money', 'pct', 'int']);

/** On-screen / print rendering of a report (same data as the PDF). */
export function ReportView({ r, b }: { r: ReportData; b: Branding }) {
  return (
    <article className="report-sheet relative mx-auto max-w-[1200px] overflow-hidden rounded-xl bg-white text-slate-900 shadow-sm print:max-w-none print:rounded-none print:shadow-none">
      {r.orientation === 'landscape' && <style>{'@page { size: A4 landscape; margin: 12mm; }'}</style>}
      {r.watermark && <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center"><span className="-rotate-[30deg] select-none text-7xl font-black tracking-widest text-red-600/[0.07]">{r.watermark}</span></div>}
      <header className="flex items-center justify-between gap-4 px-6 py-4 text-white" style={{ background: b.primary }}>
        <div>
          <div className="text-lg font-bold">{b.orgName}</div>
          <div className="text-xs opacity-80">{[b.legalName, b.address].filter(Boolean).join(' · ')}</div>
        </div>
        {(r.header ?? b.header) && <div className="text-right text-xs opacity-80">{r.header ?? b.header}</div>}
      </header>
      <div className="px-6 py-5">
        <h1 className="text-xl font-bold">{r.title}</h1>
        <dl className="mt-2 grid gap-x-6 gap-y-1 text-xs text-slate-600 sm:grid-cols-2">
          <div>Reference: <b data-report-ref>{r.reference ?? 'assigned on export'}</b></div><div>Generated: {formatDateTime(r.generatedAt)} (WAT)</div>
          <div>Reporting period: {r.period}</div><div>Prepared by: {r.preparedBy}</div>
        </dl>
        {r.subtitle && <p className="mt-2 text-sm text-slate-700">{r.subtitle}</p>}
        <hr className="my-4 border-t-2" style={{ borderColor: b.secondary }} />
        {r.sections.map((s, i) => (
          <section key={i} className="mb-6 break-inside-avoid-page">
            {s.heading && <h2 className="mb-2 text-sm font-semibold" style={{ color: b.primary }}>{s.heading}</h2>}
            {s.type === 'text' && <p className="whitespace-pre-wrap text-sm">{s.text}</p>}
            {s.type === 'kv' && (
              <table className="w-full max-w-2xl text-sm"><tbody>{s.items.map(([k, v]) => <tr key={k} className="border-b border-slate-100"><td className="py-1 pr-4 text-slate-500">{k}</td><td className="py-1 text-right font-medium tabular-nums">{v}</td></tr>)}</tbody></table>
            )}
            {s.type === 'table' && (() => {
              const tot = totalsRow(s);
              return (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead><tr>{s.columns.map((c) => <th key={c.key} scope="col" className={`border border-slate-200 px-2 py-1.5 font-semibold text-white ${NUMERIC.has(c.kind ?? '') ? 'text-right' : 'text-left'}`} style={{ background: b.primary }}>{c.label}</th>)}</tr></thead>
                    <tbody>
                      {s.rows.map((row, ri) => <tr key={ri} className="even:bg-slate-50">{s.columns.map((c) => <td key={c.key} className={`border border-slate-200 px-2 py-1 ${NUMERIC.has(c.kind ?? '') ? 'whitespace-nowrap text-right tabular-nums' : ''}`}>{fmtCell(row[c.key], c.kind)}</td>)}</tr>)}
                      {!s.rows.length && <tr><td colSpan={s.columns.length} className="border border-slate-200 px-2 py-2 text-slate-500">No records for this selection.</td></tr>}
                    </tbody>
                    {tot && <tfoot><tr className="bg-emerald-50 font-semibold">{s.columns.map((c, ci) => <td key={c.key} className={`border border-slate-200 px-2 py-1.5 ${NUMERIC.has(c.kind ?? '') ? 'whitespace-nowrap text-right tabular-nums' : ''}`}>{ci === 0 ? 'TOTAL' : tot[c.key] === undefined ? '' : fmtCell(tot[c.key], c.kind)}</td>)}</tr></tfoot>}
                  </table>
                  {s.note && <p className="mt-1 text-xs text-slate-500">{s.note}</p>}
                </div>
              );
            })()}
          </section>
        ))}
        {r.showSignatures && (
          <div className="mt-10 grid gap-8 text-xs sm:grid-cols-3 print:grid-cols-3">
            {[['Prepared by', r.preparedBy], ['Reviewed by', ''], ['Approved by', r.approvedBy ?? '']].map(([l, n]) => (
              <div key={l}><div className="mb-1 h-10 border-b border-slate-400" /><div className="font-semibold">{l}</div><div>Name: {n || '____________________'}</div><div>Signature &amp; date: ____________</div></div>
            ))}
          </div>
        )}
      </div>
      <footer className="flex justify-between border-t border-slate-200 px-6 py-2 text-[10px] text-slate-500">
        <span>{[r.footer ?? b.footer, r.confidential ? 'CONFIDENTIAL — not for onward distribution' : null].filter(Boolean).join(' · ')}</span>
        <span>{r.reference}</span>
      </footer>
    </article>
  );
}
