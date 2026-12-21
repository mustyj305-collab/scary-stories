import Link from 'next/link';
import { Download, FileText } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { formatDate } from '@/lib/dates';
import { formatNaira } from '@/lib/money';
import { ALLOCATION_BASES, label } from '@/lib/constants';
import { Badge, Card, EmptyState } from './ui';

type App = {
  application_id: string; company_id: string; company_name: string; reference: string; tax_year: number; tax_period: string | null;
  verified_credit_kobo: number | null; applied_kobo: number | null; approved_kobo: number | null; received_kobo: number | null;
  service_charges_kobo: number | null; disclosed_deductions: { label: string; amount_kobo: number; basis: string; percentage: number | null }[] | null;
  net_client_entitlement_kobo: number | null; paid_to_client_kobo: number | null; outstanding_client_kobo: number | null;
  current_stage: string; stage_no: number; submission_date: string | null; expected_next_action: string | null; next_action_date: string | null; status: string; show_finance: boolean;
};

/**
 * The client / third-party portal. Every figure comes from SECURITY DEFINER
 * functions that return only the minimal, disclosed columns for companies
 * assigned to the user. `previewUser` lets an administrator with manage_users
 * see exactly what that client sees (links are disabled in preview).
 */
export async function ClientPortal({ previewUser, selected }: { previewUser?: string; selected?: string }) {
  const supabase = await createClient();
  const p = previewUser ? { p_user: previewUser } : {};
  const [{ data: appsData, error }, { data: docs }] = await Promise.all([supabase.rpc('client_applications', p), supabase.rpc('client_documents', p)]);
  if (error) return <EmptyState title="Unable to load your information">{error.message}</EmptyState>;
  const apps = (appsData ?? []) as App[];
  if (!apps.length) return <EmptyState title="No applications shared yet">Your case officer has not yet shared any refund applications with this account.</EmptyState>;
  const cur = apps.find((a) => a.application_id === selected) ?? apps[0];
  const [{ data: pays }, { data: timeline }] = await Promise.all([
    supabase.rpc('client_payments', { p_application: cur.application_id, ...p }),
    supabase.rpc('client_timeline', { p_application: cur.application_id, ...p }),
  ]);
  const href = (id: string) => (previewUser ? `/users/${previewUser}/preview?app=${id}` : `/client?app=${id}`);
  const link = (url: string, children: React.ReactNode, cls: string) => previewUser
    ? <span className={`${cls} cursor-not-allowed opacity-60`} title="Disabled in preview">{children}</span>
    : <a className={cls} href={url}>{children}</a>;
  const disclosed = (cur.disclosed_deductions ?? []).reduce((s, d) => s + Number(d.amount_kobo), 0);
  const other = (cur.service_charges_kobo ?? 0) - disclosed;
  const stages = (timeline ?? []) as { stage_no: number; stage_name: string; status: string; start_date: string | null; completed_on: string | null }[];

  return (
    <div className="space-y-6">
      {apps.length > 1 && (
        <nav aria-label="Applications" className="flex flex-wrap gap-2">
          {apps.map((a) => <Link key={a.application_id} href={href(a.application_id)} className={`rounded-full border px-3 py-1 text-sm ${a.application_id === cur.application_id ? 'border-emerald bg-emerald/10 text-emerald' : 'border-slate-200 dark:border-navy-600'}`}>{a.company_name} · {a.reference} ({a.tax_year})</Link>)}
        </nav>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">{cur.company_name}</h2>
          <p className="text-sm text-slate-500">Application {cur.reference} · Tax year {cur.tax_year}{cur.tax_period ? ` (${cur.tax_period})` : ''} · Submitted {formatDate(cur.submission_date)}</p>
        </div>
        <div className="flex gap-2">
          {cur.show_finance && link(`/api/reports?template=client_statement&application_id=${cur.application_id}&format=pdf`, <><Download className="h-4 w-4" /> Statement (PDF)</>, 'btn-primary')}
          {link(`/api/reports?template=third_party_progress&application_id=${cur.application_id}&format=pdf`, <><FileText className="h-4 w-4" /> Progress report</>, 'btn-outline')}
        </div>
      </div>

      {cur.show_finance ? (<>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {([['Verified tax credit', cur.verified_credit_kobo], ['Amount applied for', cur.applied_kobo], ['Approved refund', cur.approved_kobo], ['Refund received', cur.received_kobo]] as const).map(([l, v]) => (
            <div key={l} className="card p-4"><div className="text-xs text-slate-500">{l}</div><div className="money mt-1 text-lg font-semibold tabular-nums">{formatNaira(v)}</div></div>))}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Agreed service charges & disclosed deductions">
            <table className="w-full text-sm"><tbody>
              {(cur.disclosed_deductions ?? []).map((d, i) => <tr key={i} className="border-b border-slate-100 dark:border-navy-700"><td className="py-1.5">{d.label}<div className="text-xs text-slate-500">{label(ALLOCATION_BASES, d.basis)}{d.percentage !== null ? ` · ${Number(d.percentage).toFixed(2)}%` : ''}</div></td><td className="money text-right tabular-nums">{formatNaira(d.amount_kobo)}</td></tr>)}
              {other !== 0 && <tr className="border-b border-slate-100 dark:border-navy-700"><td className="py-1.5">{other > 0 ? 'Other agreed service charges' : 'Funds not yet allocated'}<div className="text-xs text-slate-500">Per your service agreement</div></td><td className="money text-right tabular-nums">{formatNaira(other)}</td></tr>}
              <tr className="font-semibold"><td className="py-1.5">Total charges</td><td className="money text-right tabular-nums">{formatNaira(cur.service_charges_kobo)}</td></tr>
            </tbody></table>
          </Card>
          <Card title="Your entitlement">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt>Net client entitlement</dt><dd className="money font-semibold tabular-nums">{formatNaira(cur.net_client_entitlement_kobo)}</dd></div>
              <div className="flex justify-between"><dt>Paid to you</dt><dd className="money tabular-nums text-emerald">{formatNaira(cur.paid_to_client_kobo)}</dd></div>
              <div className="flex justify-between border-t border-slate-200 pt-2 dark:border-navy-600"><dt>Balance outstanding</dt><dd className="money font-semibold tabular-nums">{formatNaira(cur.outstanding_client_kobo)}</dd></div>
            </dl>
            <h3 className="mb-1 mt-4 text-sm font-semibold">Payment confirmations</h3>
            <ul className="text-sm">{((pays ?? []) as { txn_date: string; reference: string; amount_kobo: number; method: string | null; status: string }[]).map((x) => (
              <li key={x.reference} className="flex justify-between border-b border-slate-100 py-1 dark:border-navy-700"><span>{formatDate(x.txn_date)} · {x.reference}{x.status === 'reversed' && <Badge tone="red" className="ml-1">reversed</Badge>}</span><span className="money tabular-nums">{formatNaira(x.amount_kobo)}</span></li>))}
              {!pays?.length && <li className="text-slate-500">No payments yet.</li>}</ul>
          </Card>
        </div>
      </>) : <Card><p className="text-sm text-slate-500">Financial details for this application are not shared with your account. Contact your case officer if you need them.</p></Card>}

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card title={`Processing stage: ${cur.current_stage}`}>
          <ol className="grid gap-1 sm:grid-cols-2">{stages.map((st) => (
            <li key={st.stage_no} className="flex items-center gap-2 text-sm">
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs ${st.status === 'completed' || st.status === 'skipped' ? 'bg-emerald text-white' : st.stage_no === cur.stage_no ? 'bg-navy text-white dark:bg-white dark:text-navy' : 'bg-slate-100 text-slate-500 dark:bg-navy-700'}`}>{st.stage_no}</span>
              <span className={st.stage_no === cur.stage_no ? 'font-semibold' : ''}>{st.stage_name}</span>
              {st.completed_on && <span className="text-xs text-slate-400">{formatDate(st.completed_on)}</span>}
            </li>))}</ol>
          <p className="mt-3 text-sm"><b>Expected next action:</b> {cur.expected_next_action ?? '—'}{cur.next_action_date && ` (by ${formatDate(cur.next_action_date)})`}</p>
        </Card>
        <Card title="Shared documents">
          <ul className="space-y-1 text-sm">{((docs ?? []) as { id: string; company_id: string; name: string; created_at: string; can_download: boolean }[]).filter((d) => d.company_id === cur.company_id).map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-2"><span className="truncate">{d.name}<span className="ml-1 text-xs text-slate-400">{formatDate(d.created_at)}</span></span>
              {d.can_download ? link(`/api/documents/${d.id}/download`, 'Download', 'link text-xs') : link(`/api/documents/${d.id}/download?preview=1`, 'View', 'link text-xs')}</li>))}
            {!docs?.length && <li className="text-slate-500">No documents shared.</li>}</ul>
        </Card>
      </div>
    </div>
  );
}
