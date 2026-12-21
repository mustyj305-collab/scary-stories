import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Card, Money, Badge, DL, Field, TableWrap } from '@/components/ui';
import { ActionForm, ActionButton, Modal, SubmitButton } from '@/components/client-ui';
import { FACILITATOR_CATEGORIES, TXN_CATEGORIES, label } from '@/lib/constants';
import { formatDate, formatDateTime } from '@/lib/dates';
import { accountDisplay } from '@/lib/bank';
import { FacilitatorFields } from '../facilitator-fields';
import { saveFacilitator, archiveFacilitator, assignToPool } from '../actions';

export const metadata = { title: 'Facilitator statement' };

export default async function FacilitatorPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession({ perm: 'view', staff: true });
  const { id } = await params;
  const supabase = await createClient();
  const { data: f } = await supabase.from('facilitators').select('*').eq('id', id).single();
  if (!f) notFound();
  const [{ data: rows }, { data: pools }, { data: payments }] = await Promise.all([
    supabase.from('v_facilitator_statement').select('*').eq('facilitator_id', id).order('company_name'),
    supabase.from('v_allocations').select('id, label, application_id, effective_kobo, distributed_kobo, category, status').in('category', f.category === 'internal' ? ['internal_facilitator'] : ['external_facilitator', 'internal_facilitator']).neq('status', 'cancelled'),
    f.beneficiary_id && s.can('view_bank_transactions') ? supabase.from('v_cashbook').select('id, reference, txn_date, amount_kobo, category, status, company_id, bank_reference, facilitator_assignment_id, account_id, bank_account_id').eq('beneficiary_id', f.beneficiary_id).order('txn_date', { ascending: false }) : Promise.resolve({ data: [] as any[] }), // eslint-disable-line @typescript-eslint/no-explicit-any
  ]);
  const paid = (payments ?? []).filter((p) => p.account_id === p.bank_account_id);
  const { data: apps } = pools?.length ? await supabase.from('v_applications_basic').select('id, reference, company_name').in('id', [...new Set(pools.map((p) => p.application_id))]) : { data: [] as { id: string; reference: string; company_name: string }[] };
  const appName = (aid: string) => { const a = apps?.find((x) => x.id === aid); return a ? `${a.reference} · ${a.company_name}` : ''; };
  const tot = (rows ?? []).reduce((a, r) => ({ e: a.e + r.earned_kobo, p: a.p + r.paid_kobo, o: a.o + r.outstanding_kobo }), { e: 0, p: 0, o: 0 });
  const canSeeAcct = s.can('view_bank_transactions') && (!f.is_confidential || s.can('view_confidential_finance'));

  return (
    <div className="space-y-4">
      <PageHeader title={f.full_name} back={{ href: '/facilitators', label: 'Facilitators' }}
        description={<span className="flex flex-wrap items-center gap-1"><span className="font-mono text-xs">{f.reference}</span><Badge tone="navy">{label(FACILITATOR_CATEGORIES, f.category)}</Badge>{f.is_confidential && <Badge tone="purple">confidential</Badge>}{f.archived_at && <Badge tone="gray">archived</Badge>}</span>}
        actions={<>
          {s.can('export') && <Link className="btn-outline" href={`/reports/preview?template=facilitator_statement&facilitator_id=${id}`}>Statement PDF</Link>}
          {s.can('create') && rows?.some((r) => r.outstanding_kobo > 0) && <Link className="btn-outline" href={`/payments/new?category=facilitator_payment&beneficiary_id=${f.beneficiary_id}`}>Request payment</Link>}
          {s.can('edit') && <Modal trigger="Edit" triggerClassName="btn-outline" title="Edit facilitator" wide><ActionForm action={saveFacilitator} className="space-y-3"><FacilitatorFields f={f} canInternal={s.can('view_confidential_finance')} /><SubmitButton>Save</SubmitButton></ActionForm></Modal>}
          {s.can('archive') && <ActionButton action={archiveFacilitator} fields={{ id, restore: f.archived_at ? '1' : '' }} reasonPrompt={f.archived_at ? 'Reason for restoring:' : 'Reason for archiving:'} className="btn-ghost">{f.archived_at ? 'Restore' : 'Archive'}</ActionButton>}
        </>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Profile" className="lg:col-span-2">
          <DL cols={3} items={[['Phone', f.phone], ['Email', f.email], ['Company represented', f.company_represented], ['Service', f.service_description],
            ['Bank', f.bank_name], ['Account', `${f.account_name ?? ''} ${accountDisplay(f.account_number_enc, f.account_number_last4, canSeeAcct)}`],
            ['Agreed percentage', f.agreed_percentage != null ? `${Number(f.agreed_percentage)}%` : '—'], ['Agreed fixed amount', f.agreed_fixed_kobo != null ? <Money key="x" kobo={f.agreed_fixed_kobo} /> : '—'],
            ['Agreement', f.agreement_document_id ? <a key="ag" className="link" href={`/api/documents/${f.agreement_document_id}/download`}>View agreement</a> : '—']]} />
          {f.notes && <p className="mt-3 whitespace-pre-wrap text-sm">{f.notes}</p>}
        </Card>
        <Card title="Statement summary"><DL items={[['Companies', String(new Set((rows ?? []).map((r) => r.company_id)).size)], ['Amount earned', <Money key="e" kobo={tot.e} />], ['Amount paid', <Money key="p" kobo={tot.p} />], ['Outstanding', <Money key="o" kobo={tot.o} className="font-semibold" />]]} /></Card>
      </div>

      <Card title="Earnings by company and case" actions={s.can('manage_allocations') && !!pools?.length && (
        <Modal trigger="Assign to a pool" triggerClassName="btn-primary btn-sm" title="Assign to facilitator pool">
          <ActionForm action={assignToPool} className="space-y-3"><input type="hidden" name="facilitator_id" value={id} />
            <Field label="Facilitator pool"><select name="allocation_id" required className="input">{pools.map((p) => <option key={p.id} value={p.id}>{appName(p.application_id)} · {p.label} · remaining ₦{((p.effective_kobo - p.distributed_kobo) / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 })}</option>)}</select></Field>
            <Field label="Distribution method"><select name="distribution_method" className="input"><option value="fixed">Fixed amount</option><option value="percentage">Percentage of pool</option><option value="equal">Equal sharing</option><option value="custom">Custom</option></select></Field>
            <Field label="Amount (₦) or percentage"><input name="amount" className="input" /></Field>
            <Field label="Notes"><input name="notes" className="input" /></Field>
            <SubmitButton>Assign</SubmitButton>
          </ActionForm></Modal>)}>
        <TableWrap><table className="table">
          <thead><tr><th>Company</th><th>Application</th><th>Pool</th><th>Method</th><th className="num">Earned</th><th className="num">Paid</th><th className="num">Outstanding</th><th>Status</th><th>Last payment</th></tr></thead>
          <tbody>{rows?.map((r) => (
            <tr key={r.assignment_id}><td><Link className="link" href={`/companies/${r.company_id}`}>{r.company_name}</Link></td>
              <td>{r.application_id ? <Link className="link" href={`/applications/${r.application_id}?tab=finance`}>{r.application_reference}</Link> : '—'}</td>
              <td className="text-xs">{r.allocation_label ?? '—'}</td><td className="text-xs">{r.distribution_method}{r.share_percentage ? ` (${Number(r.share_percentage)}%)` : ''}</td>
              <td className="num"><Money kobo={r.earned_kobo} /></td><td className="num"><Money kobo={r.paid_kobo} /></td><td className="num font-medium"><Money kobo={r.outstanding_kobo} /></td>
              <td><Badge status={r.outstanding_kobo <= 0 && r.earned_kobo > 0 ? 'fully_paid' : r.paid_kobo > 0 ? 'part_paid' : 'pending'} /></td>
              <td className="text-xs">{formatDate(r.last_payment_date)}<div className="font-mono">{r.last_payment_reference}</div></td></tr>))}
            {!rows?.length && <tr><td colSpan={9} className="text-slate-500">Not yet assigned to any case.</td></tr>}</tbody>
          <tfoot><tr className="font-semibold"><td className="px-3 py-2" colSpan={4}>Total</td><td className="num px-3 py-2"><Money kobo={tot.e} /></td><td className="num px-3 py-2"><Money kobo={tot.p} /></td><td className="num px-3 py-2"><Money kobo={tot.o} /></td><td colSpan={2} /></tr></tfoot>
        </table></TableWrap>
      </Card>

      {s.can('view_bank_transactions') && (
        <Card title="Payments (instalments)">
          <TableWrap><table className="table"><thead><tr><th>Date</th><th>Reference</th><th>Bank ref.</th><th>Category</th><th className="num">Amount</th><th>Status</th></tr></thead>
            <tbody>{paid.map((p) => <tr key={p.id}><td>{formatDateTime(p.txn_date)}</td><td><Link className="link font-mono text-xs" href={`/bank/transactions/${p.id}`}>{p.reference}</Link></td><td className="text-xs">{p.bank_reference}</td><td className="text-xs">{label(TXN_CATEGORIES, p.category)}</td><td className="num"><Money kobo={p.amount_kobo} /></td><td><Badge status={p.status} /></td></tr>)}
              {!paid.length && <tr><td colSpan={6} className="text-slate-500">No payments recorded.</td></tr>}</tbody></table></TableWrap>
        </Card>)}
    </div>
  );
}
