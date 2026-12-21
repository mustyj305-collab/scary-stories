import Link from 'next/link';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Badge, Money, TableWrap, EmptyState, Pagination } from '@/components/ui';
import { FilterBar, Modal, ActionForm } from '@/components/client-ui';
import { ApplicationFields } from '@/components/forms/application-form';
import { companyOptions, staffOptions } from '@/lib/lookups';
import { formatDate } from '@/lib/dates';
import { createApplication } from '../companies/actions';

export const metadata = { title: 'Refund Applications' };
const PAGE = 30;

export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ perm: 'view' });
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1));
  const supabase = await createClient();
  let q = supabase.from('v_applications_basic').select('*', { count: 'exact' });
  q = sp.archived === '1' ? q.not('archived_at', 'is', null) : q.is('archived_at', null);
  if (sp.q) { const t = sp.q.replace(/[%,()]/g, ''); q = q.or(`reference.ilike.%${t}%,company_name.ilike.%${t}%`); }
  if (sp.status) q = q.eq('status', sp.status);
  if (sp.stage) q = q.eq('current_stage_no', Number(sp.stage));
  if (sp.year) q = q.eq('tax_year', Number(sp.year));
  if (sp.officer) q = q.eq('assigned_officer_id', sp.officer);
  const { data, count } = await q.order('created_at', { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  const ids = (data ?? []).map((a) => a.id);
  const { data: fin } = ids.length ? await supabase.from('v_application_financials').select('id, approved_kobo, received_kobo, outstanding_kobo, payment_status').in('id', ids) : { data: [] };
  const finMap = new Map((fin ?? []).map((f) => [f.id, f]));
  const [companies, officers] = await Promise.all([companyOptions(), staffOptions()]);
  const base = `/applications?${new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== 'page') as [string, string][]).toString()}`;

  return (
    <div>
      <PageHeader title="Refund Applications" description={`${count ?? 0} applications`}
        actions={s.can('create') && <Modal trigger="New application" title="New refund application" wide><ActionForm action={createApplication}><ApplicationFields companies={companies} officers={officers} /></ActionForm></Modal>} />
      <FilterBar>
        <input name="q" defaultValue={sp.q} placeholder="Reference or company…" className="input w-56" />
        <select name="status" defaultValue={sp.status ?? ''} className="input w-auto"><option value="">Any status</option>{['active', 'on_hold', 'closed', 'rejected', 'withdrawn'].map((x) => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}</select>
        <select name="stage" defaultValue={sp.stage ?? ''} className="input w-auto"><option value="">Any stage</option>{Array.from({ length: 17 }, (_, i) => <option key={i} value={i + 1}>Stage {i + 1}</option>)}</select>
        <input name="year" type="number" defaultValue={sp.year} placeholder="Tax year" className="input w-28" />
        <select name="officer" defaultValue={sp.officer ?? ''} className="input w-auto"><option value="">All officers</option>{officers.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
        <select name="archived" defaultValue={sp.archived ?? ''} className="input w-auto"><option value="">Current</option><option value="1">Archived</option></select>
        <button className="btn-outline">Filter</button>
      </FilterBar>
      {!data?.length ? <EmptyState title="No applications found" /> : (
        <TableWrap><table className="table">
          <thead><tr><th>Reference</th><th>Company</th><th>Year</th><th>Stage</th><th>Status</th><th className="num">Approved</th><th className="num">Received</th><th className="num">Outstanding</th><th>Payment</th><th>Next action</th></tr></thead>
          <tbody>{data.map((a) => { const f = finMap.get(a.id); return (
            <tr key={a.id}>
              <td><Link className="link font-mono text-xs" href={`/applications/${a.id}`}>{a.reference}</Link></td>
              <td><Link href={`/companies/${a.company_id}`} className="hover:underline">{a.company_name}</Link></td>
              <td>{a.tax_year}<div className="text-xs text-slate-500">{a.tax_type}</div></td>
              <td className="min-w-[10rem]">{a.current_stage_no}. {a.current_stage_name}</td>
              <td><Badge status={a.status} /></td>
              <td className="num">{f ? <Money kobo={f.approved_kobo} /> : '•••'}</td>
              <td className="num">{f ? <Money kobo={f.received_kobo} /> : '•••'}</td>
              <td className="num">{f ? <Money kobo={f.outstanding_kobo} /> : '•••'}</td>
              <td>{f && <Badge status={f.payment_status} />}</td>
              <td>{a.expected_next_action ?? '—'}<div className="text-xs text-slate-500">{formatDate(a.next_action_date)}</div></td>
            </tr>); })}</tbody>
        </table></TableWrap>
      )}
      <Pagination page={page} pageSize={PAGE} total={count ?? 0} base={base} />
    </div>
  );
}
