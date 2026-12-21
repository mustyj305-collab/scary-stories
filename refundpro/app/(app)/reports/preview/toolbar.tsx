'use client';
import { useState } from 'react';
import { FileSpreadsheet, FileText, Printer, Sheet } from 'lucide-react';
import { registerPrint } from '../actions';

export function ReportToolbar({ query, canExport }: { query: string; canExport: boolean }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const print = async () => {
    setBusy(true); setMsg(null);
    const r = await registerPrint(query);
    setBusy(false);
    if (!r.ok) { setMsg(r.error ?? 'Not permitted'); return; }
    const ref = document.querySelector('[data-report-ref]');
    if (ref && r.reference) ref.textContent = r.reference;
    window.print();
  };
  if (!canExport) return <p className="text-sm text-slate-500">You can preview this report but your account cannot export it.</p>;
  return (
    <div className="no-print flex flex-wrap items-center gap-2">
      <a className="btn-primary" href={`/api/reports?${query}&format=pdf`}><FileText className="h-4 w-4" /> PDF</a>
      <a className="btn-outline" href={`/api/reports?${query}&format=xlsx`}><FileSpreadsheet className="h-4 w-4" /> Excel</a>
      <a className="btn-outline" href={`/api/reports?${query}&format=csv`}><Sheet className="h-4 w-4" /> CSV</a>
      <button type="button" className="btn-outline" onClick={print} disabled={busy}><Printer className="h-4 w-4" /> {busy ? 'Preparing…' : 'Print'}</button>
      {msg && <span role="alert" className="text-sm text-danger">{msg}</span>}
    </div>
  );
}
