import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Card, Money, Badge, DL, TableWrap } from '@/components/ui';
import { ActionForm, Modal, SubmitButton } from '@/components/client-ui';
import { TXN_CATEGORIES, label } from '@/lib/constants';
import { formatDateTime } from '@/lib/dates';
import { accountDisplay } from '@/lib/bank';
import { companyOptions } from '@/lib/lookups';
import { BeneficiaryFields } from '../fields';
import { saveBeneficiary } from '../actions';

export const metadata = { title: 'Beneficiary statement' };

export default async function BeneficiaryPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession({ perm: 'view', staff: true });
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: b }, { data: bal }] = await Promise.all([
    supabase.from('beneficiaries').select('*').eq('id', id).single(),
    supabase.from('v_beneficiary_balances').select('earned_kobo, paid_kobo').eq('id', id).single()]);
  if (!b) notFound();
  const [{ data: txns }, { data: reqs }, companies] = await Promise.all([
    s.can('view_bank_transactions') ? supabase.from('v_cashbook').select('id, reference, txn_date, amount_kobo, direction, category, status, purpose, account_id, bank_account_id, bank_reference').eq('beneficiary_id', id).order('txn_date', { ascending: false }) : Promise.resolve({ data: [] as any[] }), // eslint-disable-line @typescript-eslint/no-explicit-any
    supabase.from('payment_requests').select('id, reference, amount_kobo, status, purpose, created_at').eq('beneficiary_id', id).order('created_at', { ascending: false }),
    companyOptions(),
  ]);
  const rows = (txns ?? []).filter((t) => t.account_id === t.bank_account_id);
  return (
    <div className="space-y-4">
      <PageHeader title={b.name} back={{ href: '/beneficiaries', label: 'Beneficiaries' }} description={<span className="flex gap-1"><Badge tone="navy">{b.beneficiary_type}</Badge>{b.is_government && <Badge tone="amber">government</Badge>}{b.is_confidential && <Badge tone="purple">confidential</Badge>}</span>}
        actions={<>
          {b.facilitator_id && <Link className="btn-outline" href={`/facilitators/${b.facilitator_id}`}>Facilitator profile</Link>}
          {b.provider_id && <Link className="btn-outline" href={`/auditors/${b.provider_id}`}>Provider profile</Link>}
          {s.can('export') && <Link className="btn-outline" href={`/reports/preview?template=beneficiary_statement&beneficiary_id=${id}`}>Statement PDF</Link>}
          {s.can('create') && <Link className="btn-outline" href={`/payments/new?beneficiary_id=${id}`}>Request payment</Link>}
          {s.can('edit') && !b.facilitator_id && !b.provider_id && <Modal trigger="Edit" triggerClassName="btn-outline" title="Edit beneficiary" wide><ActionForm action={saveBeneficiary} className="space-y-3"><BeneficiaryFields b={b} companies={companies} canConf={s.can('view_confidential_finance')} /><SubmitButton>Save</SubmitButton></ActionForm></Modal>}
        </>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Details" className="lg:col-span-2"><DL cols={3} items={[['Bank', b.bank_name], ['Account name', b.account_name], ['Account number', accountDisplay(b.account_number_enc, b.account_number_last4, s.can('view_bank_transactions'))], ['Phone', b.phone], ['Email', b.email], ['Notes', b.notes]]} /></Card>
        <Card title="Balance"><DL items={[['Entitled / earned', <Money key="e" kobo={bal?.earned_kobo ?? 0} />], ['Paid', <Money key="p" kobo={bal?.paid_kobo ?? 0} />], ['Outstanding', <Money key="o" kobo={(bal?.earned_kobo ?? 0) - (bal?.paid_kobo ?? 0)} className="font-semibold" />]]} /></Card>
      </div>
      {s.can('view_bank_transactions') && <Card title="Payments received">
        <TableWrap><table className="table"><thead><tr><th>Date</th><th>Reference</th><th>Category</th><th>Purpose</th><th className="num">Amount</th><th>Status</th></tr></thead>
          <tbody>{rows.map((t) => <tr key={t.id}><td>{formatDateTime(t.txn_date)}</td><td><Link className="link font-mono text-xs" href={`/bank/transactions/${t.id}`}>{t.reference}</Link></td><td className="text-xs">{label(TXN_CATEGORIES, t.category)}</td><td className="text-xs">{t.purpose}</td>
            <td className="num">{t.direction === 'credit' ? '−' : ''}<Money kobo={t.amount_kobo} /></td><td><Badge status={t.status} /></td></tr>)}
            {!rows.length && <tr><td colSpan={6} className="text-slate-500">No payments.</td></tr>}</tbody></table></TableWrap></Card>}
      <Card title="Payment requests">
        <TableWrap><table className="table"><thead><tr><th>Reference</th><th>Purpose</th><th className="num">Amount</th><th>Status</th></tr></thead>
          <tbody>{reqs?.map((r) => <tr key={r.id}><td><Link className="link font-mono text-xs" href={`/payments/${r.id}`}>{r.reference}</Link></td><td className="text-sm">{r.purpose}</td><td className="num"><Money kobo={r.amount_kobo} /></td><td><Badge status={r.status} /></td></tr>)}
            {!reqs?.length && <tr><td colSpan={4} className="text-slate-500">None.</td></tr>}</tbody></table></TableWrap></Card>
    </div>
  );
}
