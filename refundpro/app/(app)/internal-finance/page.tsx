import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Card, Money, Badge, TableWrap, StatCard, Tabs, Field, Alert } from '@/components/ui';
import { ActionForm, SubmitButton } from '@/components/client-ui';
import { TXN_CATEGORIES, label } from '@/lib/constants';
import { formatDate, formatDateTime } from '@/lib/dates';
import { profileNames, companyOptions } from '@/lib/lookups';
import { addInternalNote } from './actions';

export const metadata = { title: 'Internal Finance' };

export default async function InternalFinancePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ perm: 'view_confidential_finance', staff: true });
  const sp = await searchParams;
  const tab = sp.tab ?? 'overview';
  const supabase = await createClient();
  await supabase.rpc('log_event', { p_action: 'internal_finance.view', p_details: { tab } });
  const [{ data: sum }, { data: fin }, names, companies] = await Promise.all([
    supabase.rpc('dashboard_summary', { p: {} }),
    supabase.from('v_application_financials').select('id, reference, company_name, tax_year, received_kobo, client_kobo, internal_fac_kobo, retained_kobo, revenue_kobo, net_profit_kobo, unallocated_kobo, total_allocated_kobo').is('archived_at', null).order('company_name'),
    profileNames(), companyOptions(),
  ]);
  const S = (sum ?? {}) as Record<string, number>;

  let body: React.ReactNode = null;
  if (tab === 'overview') {
    body = (
      <TableWrap><table className="table">
        <thead><tr><th>Application</th><th className="num">Received</th><th className="num">Client entitlement</th><th className="num">Internal facilitators</th><th className="num">Company retained</th><th className="num">Revenue (non-client allocations)</th><th className="num">Unallocated (held)</th></tr></thead>
        <tbody>{fin?.map((r) => (
          <tr key={r.id}><td><Link className="link" href={`/applications/${r.id}?tab=finance`}>{r.company_name}</Link><div className="font-mono text-xs text-slate-500">{r.reference} · {r.tax_year}</div></td>
            <td className="num"><Money kobo={r.received_kobo} /></td><td className="num"><Money kobo={r.client_kobo} /></td><td className="num"><Money kobo={r.internal_fac_kobo} /></td>
            <td className="num"><Money kobo={r.retained_kobo} /></td><td className="num"><Money kobo={r.revenue_kobo} /></td><td className="num"><Money kobo={r.unallocated_kobo} className={r.unallocated_kobo ? 'text-amber-700' : ''} /></td></tr>))}</tbody>
        <tfoot><tr className="font-semibold">{['Total', 'received_kobo', 'client_kobo', 'internal_fac_kobo', 'retained_kobo', 'revenue_kobo', 'unallocated_kobo'].map((k, i) => <td key={k} className={i ? 'num px-3 py-2' : 'px-3 py-2'}>{i ? <Money kobo={(fin ?? []).reduce((a, r) => a + ((r as Record<string, number>)[k] ?? 0), 0)} /> : k}</td>)}</tr></tfoot>
      </table></TableWrap>);
  } else if (tab === 'internal') {
    const [{ data: lines }, { data: shares }] = await Promise.all([
      supabase.from('v_allocations').select('id, application_id, label, category, method, percentage, basis, effective_kobo, paid_kobo, outstanding_kobo, distributed_kobo, status, agreement_reference').in('category', ['internal_facilitator', 'company_retained']).neq('status', 'cancelled'),
      supabase.from('v_facilitator_statement').select('*').eq('is_confidential', true)]);
    const appRef = (id: string) => fin?.find((f) => f.id === id);
    body = <div className="space-y-4">
      <Card title="Confidential allocations (internal facilitators & management commissions)">
        <TableWrap><table className="table"><thead><tr><th>Application</th><th>Line</th><th>Rate / basis</th><th>Agreement</th><th className="num">Amount</th><th className="num">Distributed</th><th className="num">Paid</th><th className="num">Outstanding</th><th>Status</th></tr></thead>
          <tbody>{lines?.map((l) => <tr key={l.id}><td><Link className="link" href={`/applications/${l.application_id}?tab=finance`}>{appRef(l.application_id)?.company_name}</Link><div className="font-mono text-xs">{appRef(l.application_id)?.reference}</div></td>
            <td>{l.label}</td><td className="text-xs">{l.method === 'percentage' ? `${Number(l.percentage)}% of ${l.basis.replace(/_/g, ' ')}` : 'Fixed'}</td><td className="text-xs">{l.agreement_reference ?? <span className="text-amber-700">none recorded</span>}</td>
            <td className="num"><Money kobo={l.effective_kobo} /></td><td className="num">{l.category === 'internal_facilitator' ? <Money kobo={l.distributed_kobo} /> : '—'}</td><td className="num"><Money kobo={l.paid_kobo} /></td><td className="num"><Money kobo={l.outstanding_kobo} /></td><td><Badge status={l.status} /></td></tr>)}
            {!lines?.length && <tr><td colSpan={9} className="text-slate-500">None.</td></tr>}</tbody></table></TableWrap>
      </Card>
      <Card title="Internal beneficiaries">
        <TableWrap><table className="table"><thead><tr><th>Beneficiary</th><th>Company</th><th>Application</th><th className="num">Earned</th><th className="num">Paid</th><th className="num">Outstanding</th></tr></thead>
          <tbody>{shares?.map((x) => <tr key={x.assignment_id}><td><Link className="link" href={`/facilitators/${x.facilitator_id}`}>{x.full_name}</Link></td><td>{x.company_name}</td><td className="font-mono text-xs">{x.application_reference}</td>
            <td className="num"><Money kobo={x.earned_kobo} /></td><td className="num"><Money kobo={x.paid_kobo} /></td><td className="num"><Money kobo={x.outstanding_kobo} /></td></tr>)}
            {!shares?.length && <tr><td colSpan={6} className="text-slate-500">None.</td></tr>}</tbody></table></TableWrap>
      </Card></div>;
  } else if (tab === 'transactions') {
    const { data: tx } = await supabase.from('v_cashbook').select('id, reference, txn_date, category, amount_kobo, effect_kobo, recipient_name, sender_name, purpose, status, account_id, bank_account_id, is_confidential')
      .or('is_confidential.eq.true,category.in.(operational_expenses,transportation,documentation,bank_charges,reimbursement,other_expenses,professional_fees)').order('txn_date', { ascending: false }).limit(300);
    const rows = (tx ?? []).filter((t) => t.account_id === t.bank_account_id);
    body = <TableWrap><table className="table"><thead><tr><th>Date</th><th>Reference</th><th>Category</th><th>Counterparty</th><th>Purpose</th><th className="num">Amount</th><th>Status</th></tr></thead>
      <tbody>{rows.map((t) => <tr key={t.id}><td className="text-xs">{formatDateTime(t.txn_date)}</td><td><Link className="link font-mono text-xs" href={`/bank/transactions/${t.id}`}>{t.reference}</Link>{t.is_confidential && <Badge tone="purple" className="ml-1">conf.</Badge>}</td>
        <td className="text-xs">{label(TXN_CATEGORIES, t.category)}</td><td className="text-sm">{t.effect_kobo > 0 ? t.sender_name : t.recipient_name}</td><td className="max-w-[16rem] truncate text-xs">{t.purpose}</td><td className="num"><Money kobo={t.amount_kobo} /></td><td><Badge status={t.status} /></td></tr>)}
        {!rows.length && <tr><td colSpan={7} className="text-slate-500">None.</td></tr>}</tbody></table></TableWrap>;
  } else if (tab === 'approvals') {
    const { data: reqs } = await supabase.from('payment_requests').select('id, reference, beneficiary_name, amount_kobo, purpose, status, requested_by, created_at').eq('is_confidential', true).order('created_at', { ascending: false }).limit(200);
    body = <TableWrap><table className="table"><thead><tr><th>Reference</th><th>Beneficiary</th><th>Purpose</th><th className="num">Amount</th><th>Requested by</th><th>Status</th></tr></thead>
      <tbody>{reqs?.map((r) => <tr key={r.id}><td><Link className="link font-mono text-xs" href={`/payments/${r.id}`}>{r.reference}</Link></td><td>{r.beneficiary_name}</td><td className="text-xs">{r.purpose}</td><td className="num"><Money kobo={r.amount_kobo} /></td><td className="text-xs">{names.get(r.requested_by)}</td><td><Badge status={r.status} /></td></tr>)}
        {!reqs?.length && <tr><td colSpan={6} className="text-slate-500">None.</td></tr>}</tbody></table></TableWrap>;
  } else if (tab === 'documents') {
    const { data: docs } = await supabase.from('documents').select('id, name, description, company_id, created_at, uploaded_by, companies(name)').eq('is_confidential', true).is('deleted_at', null).order('created_at', { ascending: false }).limit(200);
    body = <TableWrap><table className="table"><thead><tr><th>Document</th><th>Company</th><th>Uploaded</th><th /></tr></thead>
      <tbody>{docs?.map((d) => <tr key={d.id}><td>{d.name}<div className="text-xs text-slate-500">{d.description}</div></td><td className="text-sm">{(d.companies as unknown as { name: string } | null)?.name ?? 'General'}</td><td className="text-xs">{names.get(d.uploaded_by)} · {formatDate(d.created_at)}</td>
        <td><a className="link text-xs" href={`/documents?doc=${d.id}`}>Open</a></td></tr>)}
        {!docs?.length && <tr><td colSpan={4} className="text-slate-500">No confidential documents.</td></tr>}</tbody></table></TableWrap>;
  } else if (tab === 'notes') {
    const { data: notes } = await supabase.from('internal_finance_notes').select('*, companies(name), refund_applications(reference)').order('created_at', { ascending: false }).limit(200);
    body = <div className="grid gap-4 lg:grid-cols-3">
      <Card title="Add note"><ActionForm action={addInternalNote} resetOnSuccess className="space-y-3">
        <Field label="Company"><select name="company_id" className="input"><option value="">General</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
        <Field label="Note" required><textarea name="body" rows={5} required className="input" /></Field>
        <p className="text-xs text-slate-500">Notes are append-only and visible only to users with confidential financial clearance.</p>
        <SubmitButton>Add note</SubmitButton></ActionForm></Card>
      <Card title="Internal financial notes" className="lg:col-span-2">
        <ul className="space-y-3">{notes?.map((n) => <li key={n.id} className="border-l-2 border-purple-400 pl-3 text-sm"><div className="text-xs text-slate-500">{names.get(n.created_by)} · {formatDateTime(n.created_at)}{(n.companies as unknown as { name: string } | null)?.name && ` · ${(n.companies as unknown as { name: string }).name}`}</div><p className="whitespace-pre-wrap">{n.body}</p></li>)}
          {!notes?.length && <li className="text-sm text-slate-500">No notes yet.</li>}</ul></Card></div>;
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Internal Finance" description={<span className="inline-flex items-center gap-1"><ShieldAlert className="h-4 w-4 text-purple-600" /> Restricted to confidential financial clearance. Every view of this module is subject to the audit trail.</span>}
        actions={s.can('export') && <><Link className="btn-outline" href="/reports/preview?template=internal_financial">Internal report</Link><Link className="btn-outline" href="/reports/preview?template=profit_and_loss">Profit &amp; loss</Link></>} />
      <Alert tone="info">This module draws on the single financial ledger. External statements show contractual entitlements, agreed charges and actual payments; they never contain figures that differ from these records.</Alert>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total received" kobo={S.received} />
        <StatCard label="Internal facilitator allocations" kobo={S.internal_fac} />
        <StatCard label="Company revenue" kobo={S.revenue} hint="Non-client allocations on received refunds" />
        <StatCard label="Net profit after expenses" kobo={S.net_profit} tone={(S.net_profit ?? 0) >= 0 ? 'good' : 'bad'} hint="Unallocated funds are never counted as profit" />
        <StatCard label="Operational expenses" kobo={S.operational_expenses} />
        <StatCard label="Unallocated funds (held)" kobo={S.unallocated} tone={(S.unallocated ?? 0) > 0 ? 'warn' : 'default'} />
        <StatCard label="Outstanding obligations" kobo={S.outstanding_payments} />
        <StatCard label="Bank balance (calculated)" kobo={S.bank_balance} />
      </div>
      <Tabs base="/internal-finance" active={tab} tabs={[{ key: 'overview', label: 'Profit by application' }, { key: 'internal', label: 'Internal allocations & beneficiaries' }, { key: 'transactions', label: 'Internal transactions & expenses' }, { key: 'approvals', label: 'Confidential payment approvals' }, { key: 'documents', label: 'Agreements & documents' }, { key: 'notes', label: 'Internal notes' }]} />
      {body}
    </div>
  );
}
