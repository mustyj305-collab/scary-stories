import Link from 'next/link';
import { Plus } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Money, Badge, TableWrap } from '@/components/ui';
import { FilterBar, Modal, ActionForm, SubmitButton } from '@/components/client-ui';
import { companyOptions } from '@/lib/lookups';
import { BeneficiaryFields } from './fields';
import { saveBeneficiary } from './actions';

export const metadata = { title: 'Beneficiaries' };

export default async function BeneficiariesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ perm: 'view', staff: true });
  const sp = await searchParams;
  const supabase = await createClient();
  let q = supabase.from('v_beneficiary_balances').select('*').order('name');
  if (sp.type) q = q.eq('beneficiary_type', sp.type);
  if (sp.q) q = q.ilike('name', `%${sp.q.replace(/[%,()]/g, '')}%`);
  const [{ data }, companies] = await Promise.all([q, companyOptions()]);
  const rows = (data ?? []).filter((b) => sp.balance !== 'outstanding' || b.earned_kobo - b.paid_kobo > 0);
  return (
    <div>
      <PageHeader title="Beneficiaries" description="Everyone the organisation pays. Search by recipient to see entitlements, payments and balances."
        actions={s.can('create') && <Modal trigger={<><Plus className="h-4 w-4" /> Add beneficiary</>} title="Add beneficiary" wide><ActionForm action={saveBeneficiary} className="space-y-3"><BeneficiaryFields companies={companies} canConf={s.can('view_confidential_finance')} /><SubmitButton>Save</SubmitButton></ActionForm></Modal>} />
      <FilterBar>
        <input name="q" defaultValue={sp.q} placeholder="Search recipient name…" className="input w-64" />
        <select name="type" defaultValue={sp.type ?? ''} className="input w-auto"><option value="">All types</option>{['client', 'facilitator', 'auditor', 'professional', 'government', 'staff', 'vendor', 'other'].map((t) => <option key={t}>{t}</option>)}</select>
        <select name="balance" defaultValue={sp.balance ?? ''} className="input w-auto"><option value="">Any balance</option><option value="outstanding">With outstanding balance</option></select>
        <button className="btn-outline">Apply</button>
      </FilterBar>
      <TableWrap><table className="table">
        <thead><tr><th>Name</th><th>Type</th><th>Bank</th><th className="num">Entitled / earned</th><th className="num">Paid</th><th className="num">Outstanding</th></tr></thead>
        <tbody>{rows.map((b) => (
          <tr key={b.id}><td><Link className="link font-medium" href={`/beneficiaries/${b.id}`}>{b.name}</Link> {b.is_confidential && <Badge tone="purple">confidential</Badge>} {b.is_government && <Badge tone="amber">government</Badge>}</td>
            <td>{b.beneficiary_type}</td><td className="text-xs">{b.bank_name}{b.account_number_last4 && ` ••${b.account_number_last4}`}</td>
            <td className="num"><Money kobo={b.earned_kobo} /></td><td className="num"><Money kobo={b.paid_kobo} /></td><td className="num font-medium"><Money kobo={b.earned_kobo - b.paid_kobo} /></td></tr>))}
          {!rows.length && <tr><td colSpan={6} className="text-slate-500">No beneficiaries match.</td></tr>}</tbody>
      </table></TableWrap>
    </div>
  );
}
