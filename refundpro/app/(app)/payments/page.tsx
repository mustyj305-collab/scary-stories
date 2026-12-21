import Link from 'next/link';
import { Plus } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Money, Badge, TableWrap, Pagination, Tabs } from '@/components/ui';
import { FilterBar } from '@/components/client-ui';
import { TXN_CATEGORIES, label } from '@/lib/constants';
import { formatDate } from '@/lib/dates';
import { profileNames, companyOptions } from '@/lib/lookups';

export const metadata = { title: 'Payment Requests' };
const PAGE = 30;

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ perm: 'view', staff: true });
  const sp = await searchParams;
  const tab = sp.tab ?? (s.can('approve') ? 'awaiting' : 'mine');
  const page = Math.max(1, Number(sp.page ?? 1));
  const supabase = await createClient();
  let q = supabase.from('payment_requests').select('id, reference, beneficiary_name, amount_kobo, category, purpose, status, current_level, required_levels, requested_by, submitted_at, created_at, company_id, is_confidential, companies(name)', { count: 'exact' });
  if (tab === 'awaiting') q = q.eq('status', 'awaiting_approval').neq('requested_by', s.userId);
  if (tab === 'mine') q = q.eq('requested_by', s.userId);
  if (tab === 'to_pay') q = q.in('status', ['approved', 'processing']);
  if (sp.status) q = q.eq('status', sp.status);
  if (sp.company) q = q.eq('company_id', sp.company);
  if (sp.q) { const t = sp.q.replace(/[%,()]/g, ''); q = q.or(`reference.ilike.%${t}%,beneficiary_name.ilike.%${t}%,purpose.ilike.%${t}%`); }
  const { data, count } = await q.order('created_at', { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  const [names, companies] = await Promise.all([profileNames(), companyOptions()]);
  const base = `/payments?${new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== 'page') as [string, string][]).toString()}`;

  return (
    <div>
      <PageHeader title="Payment Requests" description="Draft → Submitted → Awaiting approval → Approved → Processing → Paid → Reconciled. Requesters can never approve their own requests."
        actions={s.can('create') && <Link href="/payments/new" className="btn-primary"><Plus className="h-4 w-4" /> New request</Link>} />
      <Tabs base={`/payments?${new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && !['tab', 'page'].includes(k)) as [string, string][]).toString()}`} active={tab} tabs={[
        { key: 'awaiting', label: 'Awaiting my approval', hidden: !s.can('approve') }, { key: 'to_pay', label: 'Approved – to pay', hidden: !s.can('manage_bank_transactions') },
        { key: 'mine', label: 'My requests' }, { key: 'all', label: 'All requests' }]} />
      <FilterBar>
        <input type="hidden" name="tab" value={tab} />
        <input name="q" defaultValue={sp.q} placeholder="Reference, beneficiary, purpose…" className="input w-64" />
        <select name="status" defaultValue={sp.status ?? ''} className="input w-auto"><option value="">Any status</option>{['draft', 'awaiting_approval', 'approved', 'rejected', 'processing', 'paid', 'reconciled', 'reversed'].map((x) => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}</select>
        <select name="company" defaultValue={sp.company ?? ''} className="input w-auto"><option value="">All companies</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        <button className="btn-outline">Apply</button>
      </FilterBar>
      <TableWrap>
        <table className="table">
          <thead><tr><th>Reference</th><th>Beneficiary</th><th>Category</th><th>Company</th><th className="num">Amount</th><th>Requested by</th><th>Submitted</th><th>Status</th></tr></thead>
          <tbody>{data?.map((r) => (
            <tr key={r.id}>
              <td><Link className="link font-mono text-xs" href={`/payments/${r.id}`}>{r.reference}</Link></td>
              <td>{r.beneficiary_name}{r.is_confidential && <Badge tone="purple" className="ml-1">conf.</Badge>}<div className="max-w-[16rem] truncate text-xs text-slate-500">{r.purpose}</div></td>
              <td className="text-xs">{label(TXN_CATEGORIES, r.category)}</td>
              <td className="text-xs">{(r.companies as unknown as { name: string } | null)?.name ?? 'General'}</td>
              <td className="num font-medium"><Money kobo={r.amount_kobo} /></td>
              <td className="text-xs">{names.get(r.requested_by) ?? '—'}</td>
              <td className="text-xs">{formatDate(r.submitted_at)}</td>
              <td><Badge status={r.status} />{r.status === 'awaiting_approval' && <div className="text-xs text-slate-500">level {r.current_level + 1} of {r.required_levels}</div>}</td>
            </tr>))}
            {!data?.length && <tr><td colSpan={8} className="text-slate-500">No payment requests here.</td></tr>}</tbody>
        </table>
      </TableWrap>
      <Pagination page={page} pageSize={PAGE} total={count ?? 0} base={base} />
    </div>
  );
}
