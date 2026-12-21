import Link from 'next/link';
import { Plus } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Badge, TableWrap, EmptyState, Pagination } from '@/components/ui';
import { FilterBar, ActionButton } from '@/components/client-ui';
import { staffOptions } from '@/lib/lookups';
import { formatDate } from '@/lib/dates';
import { setCompanyArchived } from './actions';

export const metadata = { title: 'Companies' };
const PAGE = 25;
const SORTS: Record<string, [string, boolean]> = {
  name: ['name', true], newest: ['created_at', false], onboarding: ['onboarding_date', false], next_action: ['next_action_date', true], reference: ['reference', true],
};

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ perm: 'view' });
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1));
  const supabase = await createClient();
  let q = supabase.from('companies').select('id, reference, name, tin, registration_number, verification_platform, current_stage, onboarding_date, next_action, next_action_date, case_officer_id, archived_at, profiles:case_officer_id(full_name, email)', { count: 'exact' });
  q = sp.archived === '1' ? q.not('archived_at', 'is', null) : q.is('archived_at', null);
  if (sp.q) { const t = sp.q.replace(/[%,()]/g, ''); q = q.or(`name.ilike.%${t}%,reference.ilike.%${t}%,tin.ilike.%${t}%,registration_number.ilike.%${t}%`); }
  if (sp.officer) q = q.eq('case_officer_id', sp.officer);
  if (sp.platform) q = q.eq('verification_platform', sp.platform);
  const [col, asc] = SORTS[sp.sort ?? 'name'] ?? SORTS.name;
  const { data, count } = await q.order(col, { ascending: asc, nullsFirst: false }).range((page - 1) * PAGE, page * PAGE - 1);
  const officers = await staffOptions();
  const base = `/companies?${new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== 'page') as [string, string][]).toString()}`;

  return (
    <div>
      <PageHeader title="Companies" description={`${count ?? 0} ${sp.archived === '1' ? 'archived' : 'active'} companies`}
        actions={s.can('create') && <Link href="/companies/new" className="btn-primary"><Plus className="h-4 w-4" /> Add New Company</Link>} />
      <FilterBar>
        <input name="q" defaultValue={sp.q} placeholder="Search name, reference, TIN, RC…" className="input w-64" />
        <select name="officer" defaultValue={sp.officer ?? ''} className="input w-auto"><option value="">All officers</option>{officers.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
        <select name="platform" defaultValue={sp.platform ?? ''} className="input w-auto"><option value="">Any platform</option><option>TaxProMax</option><option>REV360</option><option>Other</option></select>
        <select name="sort" defaultValue={sp.sort ?? 'name'} className="input w-auto">
          <option value="name">Sort: Name</option><option value="newest">Sort: Newest</option><option value="onboarding">Sort: Onboarding date</option>
          <option value="next_action">Sort: Next action date</option><option value="reference">Sort: Reference</option></select>
        <select name="archived" defaultValue={sp.archived ?? ''} className="input w-auto"><option value="">Active</option><option value="1">Archived</option></select>
        <button className="btn-outline">Search</button>
      </FilterBar>
      {!data?.length ? <EmptyState title="No companies found">Add a company or adjust the filters.</EmptyState> : (
        <TableWrap>
          <table className="table">
            <thead><tr><th>Reference</th><th>Company</th><th>TIN</th><th>Platform</th><th>Current stage</th><th>Case officer</th><th>Onboarded</th><th>Next action</th><th /></tr></thead>
            <tbody>
              {data.map((c) => (
                <tr key={c.id}>
                  <td className="whitespace-nowrap font-mono text-xs">{c.reference}</td>
                  <td><Link href={`/companies/${c.id}`} className="link">{c.name}</Link><div className="text-xs text-slate-500">{c.registration_number}</div></td>
                  <td className="whitespace-nowrap">{c.tin ?? '—'}</td>
                  <td>{c.verification_platform ?? '—'}</td>
                  <td>{c.current_stage ?? <span className="text-slate-400">Onboarding</span>}</td>
                  <td>{(c.profiles as unknown as { full_name: string } | null)?.full_name ?? '—'}</td>
                  <td className="whitespace-nowrap">{formatDate(c.onboarding_date)}</td>
                  <td>{c.next_action ?? '—'}{c.next_action_date && <div className="text-xs text-slate-500">{formatDate(c.next_action_date)}</div>}</td>
                  <td className="whitespace-nowrap">{s.can('archive') && (c.archived_at
                    ? <ActionButton action={setCompanyArchived} fields={{ id: c.id, archive: '0' }} reasonPrompt="Reason for restoring this company:">Restore</ActionButton>
                    : <ActionButton action={setCompanyArchived} fields={{ id: c.id, archive: '1' }} confirm={`Archive ${c.name}?`}>Archive</ActionButton>)}
                    {c.archived_at && <Badge status="closed" className="ml-1">Archived</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      <Pagination page={page} pageSize={PAGE} total={count ?? 0} base={base} />
    </div>
  );
}
