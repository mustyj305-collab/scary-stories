import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Card, Badge, DL, Field, TableWrap, Money, Alert } from '@/components/ui';
import { ActionForm, Modal, SubmitButton } from '@/components/client-ui';
import { PROVIDER_TYPES, label } from '@/lib/constants';
import { accountDisplay } from '@/lib/bank';
import { companyOptions } from '@/lib/lookups';
import { ProviderFields } from '../provider-fields';
import { EngagementActions, EngagementCells } from '../engagement-row';
import { saveProvider, createEngagement } from '../actions';

export const metadata = { title: 'Provider' };

export default async function ProviderPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession({ perm: 'view', staff: true });
  const { id } = await params;
  const supabase = await createClient();
  const { data: p } = await supabase.from('service_providers').select('*').eq('id', id).single();
  if (!p) notFound();
  const [{ data: engs }, companies, { data: apps }, { data: allocs }] = await Promise.all([
    supabase.from('v_engagement_statement').select('*').eq('provider_id', id).order('created_at', { ascending: false }),
    companyOptions(),
    supabase.from('v_applications_basic').select('id, reference, company_name').is('archived_at', null).order('reference'),
    supabase.from('v_allocations').select('id, label, application_id, category').in('category', ['auditor', 'rard', 'other_deduction', 'operational']).neq('status', 'cancelled'),
  ]);
  const tot = (engs ?? []).reduce((a, e) => ({ f: a.f + e.agreed_fee_kobo, p: a.p + e.paid_kobo, o: a.o + e.outstanding_kobo }), { f: 0, p: 0, o: 0 });
  return (
    <div className="space-y-4">
      <PageHeader title={p.name} back={{ href: '/auditors', label: 'Auditors' }}
        description={<span className="flex gap-1"><Badge tone="navy">{label(PROVIDER_TYPES, p.provider_type)}</Badge>{p.is_government && <Badge tone="amber">government – compliance review required</Badge>}</span>}
        actions={<>
          {s.can('export') && <Link className="btn-outline" href={`/reports/preview?template=auditor_statement&provider_id=${id}`}>Statement PDF</Link>}
          {s.can('edit') && <Modal trigger="Edit" triggerClassName="btn-outline" title="Edit provider" wide><ActionForm action={saveProvider} className="space-y-3"><ProviderFields p={p} /><SubmitButton>Save</SubmitButton></ActionForm></Modal>}
          {s.can('create') && <Modal trigger="New engagement" triggerClassName="btn-primary" title="New engagement / fee" wide>
            <ActionForm action={createEngagement} className="space-y-3"><input type="hidden" name="provider_id" value={id} />
              {p.is_government && <Alert tone="warning">This engagement will require compliance review (legal basis, official invoice or assessment, verified beneficiary and official payment channel) before it can be approved or paid.</Alert>}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Company" required><select name="company_id" className="input" required>{companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
                <Field label="Refund application"><select name="application_id" className="input"><option value="">—</option>{apps?.map((a) => <option key={a.id} value={a.id}>{a.reference} · {a.company_name}</option>)}</select></Field>
                <Field label="Allocation funding this fee"><select name="allocation_id" className="input"><option value="">—</option>{allocs?.map((a) => <option key={a.id} value={a.id}>{apps?.find((x) => x.id === a.application_id)?.reference} · {a.label}</option>)}</select></Field>
                <Field label="Agreed fee (₦)" required><input name="agreed_fee" required className="input" /></Field>
                <Field label="Service" required className="sm:col-span-2"><input name="service_description" required className="input" /></Field>
                <Field label="Calculation basis"><input name="calculation_basis" placeholder="e.g. 10% of approved refund" className="input" /></Field>
                <Field label="Invoice number"><input name="invoice_number" className="input" /></Field>
                <Field label="Invoice / assessment document" className="sm:col-span-2"><input type="file" name="invoice" className="input" /></Field>
                {p.is_government && <>
                  <Field label="Legal payment basis" className="sm:col-span-2"><input name="legal_basis" className="input" /></Field>
                  <Field label="Official invoice / assessment ref."><input name="official_invoice_ref" className="input" /></Field>
                  <Field label="Official payment channel"><input name="official_payment_channel" className="input" /></Field></>}
              </div>
              <SubmitButton>Create engagement</SubmitButton>
            </ActionForm></Modal>}
        </>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Details" className="lg:col-span-2"><DL cols={3} items={[['Reference', p.reference], ['Service', p.service_type], ['Contact', p.contact_name], ['Phone', p.phone], ['Email', p.email],
          ['Bank', p.bank_name], ['Account', `${p.account_name ?? ''} ${accountDisplay(p.account_number_enc, p.account_number_last4, s.can('view_bank_transactions'))}`]]} />{p.notes && <p className="mt-3 text-sm">{p.notes}</p>}</Card>
        <Card title="Totals"><DL items={[['Agreed fees', <Money key="f" kobo={tot.f} />], ['Paid', <Money key="p" kobo={tot.p} />], ['Outstanding', <Money key="o" kobo={tot.o} className="font-semibold" />]]} /></Card>
      </div>
      <Card title="Engagements">
        <TableWrap><table className="table"><thead><tr><th>Ref.</th><th>Company</th><th>Service</th><th>Invoice</th><th className="num">Fee</th><th className="num">Paid</th><th className="num">Outstanding</th><th>Approval</th><th>Compliance</th><th /></tr></thead>
          <tbody>{engs?.map((e) => <tr key={e.id}><td className="font-mono text-xs">{e.reference}</td><td>{e.company_name}</td><td className="text-xs">{e.service_description}</td><td className="text-xs">{e.invoice_number}</td><EngagementCells e={e} /><td><EngagementActions e={e} s={s} /></td></tr>)}
            {!engs?.length && <tr><td colSpan={10} className="text-slate-500">No engagements yet.</td></tr>}</tbody></table></TableWrap>
      </Card>
    </div>
  );
}
