import Link from 'next/link';
import { FileBarChart, Lock } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { TXN_CATEGORIES } from '@/lib/constants';
import { formatDateTime, todayLagos } from '@/lib/dates';
import { companyOptions, bankAccountOptions, facilitatorOptions, staffOptions, profileNames } from '@/lib/lookups';
import { TEMPLATE_PARAMS, type ParamKind } from '@/lib/reports/params';
import type { Permission } from '@/lib/constants';
import { PageHeader, Badge, Card, TableWrap, Tabs } from '@/components/ui';
import { formatNaira } from '@/lib/money';

export const metadata = { title: 'Reports' };
type Opt = { id: string; label: string };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ staff: true, perm: 'export' });
  const sp = await searchParams;
  const tab = sp.tab === 'history' ? 'history' : 'templates';
  const supabase = await createClient();
  const { data: templates } = await supabase.from('report_templates').select('*').eq('enabled', true).order('sort');
  const allowed = (templates ?? []).filter((t) => s.can(t.requires_perm as Permission) && (!t.confidential || s.can('view_confidential_finance') || t.requires_perm === 'view_audit_logs'));
  const need = new Set(allowed.flatMap((t) => TEMPLATE_PARAMS[t.key]?.params ?? []));

  const [companies, banks, facilitators, staff, names, apps, providers, beneficiaries, requests, txns, history] = await Promise.all([
    companyOptions(),
    need.has('bank_account_id') ? bankAccountOptions() : Promise.resolve([] as Opt[]),
    need.has('facilitator_id') ? facilitatorOptions() : Promise.resolve([] as Opt[]),
    need.has('actor_id') ? staffOptions() : Promise.resolve([] as Opt[]),
    profileNames(),
    supabase.from('v_applications_basic').select('id, reference, company_name, tax_year').is('archived_at', null).order('company_name').limit(1000),
    need.has('provider_id') ? supabase.from('service_providers').select('id, name, reference').is('archived_at', null).order('name') : Promise.resolve({ data: [] }),
    need.has('beneficiary_id') ? supabase.from('v_beneficiary_balances').select('id, name, beneficiary_type').order('name') : Promise.resolve({ data: [] }),
    need.has('payment_request_id') ? supabase.from('payment_requests').select('id, reference, beneficiary_name, amount_kobo').in('status', ['approved', 'processing', 'paid', 'reconciled']).order('created_at', { ascending: false }).limit(300) : Promise.resolve({ data: [] }),
    need.has('transaction_id') ? supabase.from('v_cashbook').select('id, reference, txn_date, amount_kobo, category, account_id, bank_account_id').order('txn_date', { ascending: false }).limit(600) : Promise.resolve({ data: [] }),
    tab === 'history' ? supabase.from('reports').select('*').order('created_at', { ascending: false }).limit(300) : Promise.resolve({ data: [] }),
  ]);
  const opts: Partial<Record<ParamKind, Opt[]>> = {
    company_id: companies, bank_account_id: banks, facilitator_id: facilitators, actor_id: staff,
    application_id: (apps.data ?? []).map((a) => ({ id: a.id, label: `${a.reference} · ${a.company_name} (${a.tax_year})` })),
    provider_id: ((providers.data ?? []) as { id: string; name: string; reference: string }[]).map((p) => ({ id: p.id, label: `${p.name} (${p.reference})` })),
    beneficiary_id: ((beneficiaries.data ?? []) as { id: string; name: string; beneficiary_type: string }[]).map((b) => ({ id: b.id, label: `${b.name} · ${b.beneficiary_type}` })),
    payment_request_id: ((requests.data ?? []) as { id: string; reference: string; beneficiary_name: string; amount_kobo: number }[]).map((r) => ({ id: r.id, label: `${r.reference} · ${r.beneficiary_name} · ${formatNaira(r.amount_kobo)}` })),
    transaction_id: ((txns.data ?? []) as { id: string; reference: string; txn_date: string; amount_kobo: number; category: string; account_id: string; bank_account_id: string }[])
      .filter((t) => t.account_id === t.bank_account_id).map((t) => ({ id: t.id, label: `${t.reference} · ${formatDateTime(t.txn_date).slice(0, 10)} · ${t.category.replace(/_/g, ' ')} · ${formatNaira(t.amount_kobo)}` })),
  };
  const today = todayLagos();

  return (
    <div>
      <PageHeader title="Reports Centre" description="Choose a report, set its parameters and preview it before downloading as PDF, Excel or CSV, or printing. Confidential content is excluded on the server according to your access." />
      <Tabs base="/reports" active={tab} tabs={[{ key: 'templates', label: `Report templates (${allowed.length})` }, { key: 'history', label: 'Generated reports register' }]} />
      {tab === 'templates' ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {allowed.map((t) => {
            const spec = TEMPLATE_PARAMS[t.key] ?? { params: [] };
            return (
              <Card key={t.key} title={<span className="flex items-center gap-2"><FileBarChart className="h-4 w-4 text-emerald" />{t.name}</span>} actions={t.confidential && <Badge tone="red"><Lock className="mr-1 inline h-3 w-3" />confidential</Badge>}>
                <p className="mb-3 text-sm text-slate-500">{t.description}</p>
                <form action="/reports/preview" className="space-y-2">
                  <input type="hidden" name="template" value={t.key} />
                  {spec.params.map((p) => <ParamInput key={p} kind={p} required={spec.required?.includes(p)} opts={opts[p]} today={today} canInternal={s.can('view_confidential_finance')} />)}
                  <button className="btn-primary w-full justify-center">Preview</button>
                </form>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card pad={false}>
          <TableWrap><table className="table">
            <thead><tr><th>Reference</th><th>Report</th><th>Format</th><th>Rows</th><th>Generated by</th><th>When</th><th /></tr></thead>
            <tbody>{((history.data ?? []) as { id: string; reference: string; title: string; template_key: string; params: Record<string, string>; format: string; row_count: number | null; is_confidential: boolean; generated_by: string; created_at: string }[]).map((r) => (
              <tr key={r.id}><td className="font-mono text-xs">{r.reference}</td><td>{r.title} {r.is_confidential && <Badge tone="red">confidential</Badge>}</td><td className="uppercase">{r.format}</td><td>{r.row_count ?? '—'}</td>
                <td>{names.get(r.generated_by) ?? '—'}</td><td>{formatDateTime(r.created_at)}</td>
                <td><Link className="link text-xs" href={`/reports/preview?${new URLSearchParams({ template: r.template_key, ...r.params })}`}>Run again</Link></td></tr>))}
              {!history.data?.length && <tr><td colSpan={7} className="text-slate-500">No reports generated yet.</td></tr>}</tbody>
          </table></TableWrap>
        </Card>
      )}
    </div>
  );
}

const LABELS: Record<ParamKind, string> = {
  from: 'From', to: 'To', date: 'Date', month: 'Month', year: 'Tax year', company_id: 'Company', application_id: 'Application', facilitator_id: 'Facilitator',
  provider_id: 'Auditor / provider', bank_account_id: 'Bank account', beneficiary_id: 'Beneficiary', payment_request_id: 'Payment request', transaction_id: 'Transaction',
  category: 'Category', status: 'Case status', view: 'View', table: 'Record type', actor_id: 'User',
};

function ParamInput({ kind, required, opts, today, canInternal }: { kind: ParamKind; required?: boolean; opts?: Opt[]; today: string; canInternal: boolean }) {
  const id = `p-${kind}-${Math.random().toString(36).slice(2, 7)}`;
  const lbl = <label htmlFor={id} className="mb-0.5 block text-xs font-medium text-slate-600 dark:text-slate-300">{LABELS[kind]}{required && ' *'}</label>;
  const name = kind === 'date' ? 'from' : kind;
  let input;
  if (kind === 'from' || kind === 'to' || kind === 'date') input = <input id={id} name={name} type="date" defaultValue={kind === 'date' ? today : undefined} className="input" />;
  else if (kind === 'month') input = <input id={id} name="month" type="month" defaultValue={today.slice(0, 7)} className="input" />;
  else if (kind === 'year') input = <input id={id} name="year" type="number" min={2000} max={2100} placeholder="All years" className="input" />;
  else if (kind === 'category') input = <select id={id} name="category" className="input"><option value="">All categories</option>{Object.entries(TXN_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>;
  else if (kind === 'status') input = <select id={id} name="status" className="input"><option value="">Any status</option>{['active', 'on_hold', 'closed', 'rejected', 'withdrawn'].map((x) => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}</select>;
  else if (kind === 'view') input = <select id={id} name="view" className="input" defaultValue={canInternal ? 'internal' : 'external'}><option value="internal">Internal (all allocations)</option><option value="external">External (client-safe)</option></select>;
  else if (kind === 'table') input = <select id={id} name="table" className="input"><option value="">All record types</option>{['transactions', 'financial_allocations', 'payment_requests', 'payment_approvals', 'companies', 'refund_applications', 'documents', 'profiles', 'user_permissions', 'role_permissions', 'bank_accounts', 'facilitator_assignments', 'provider_engagements', 'system_settings'].map((x) => <option key={x} value={x}>{x.replace(/_/g, ' ')}</option>)}</select>;
  else input = (
    <select id={id} name={kind} required={required} className="input" defaultValue="">
      <option value="">{required ? `Select ${LABELS[kind].toLowerCase()}…` : `All`}</option>
      {(opts ?? []).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>);
  return <div>{lbl}{input}</div>;
}
