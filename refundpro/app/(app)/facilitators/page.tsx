import Link from 'next/link';
import { Plus } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Money, Badge, TableWrap, Tabs } from '@/components/ui';
import { FilterBar, Modal, ActionForm, SubmitButton } from '@/components/client-ui';
import { FACILITATOR_CATEGORIES, label } from '@/lib/constants';
import { FacilitatorFields } from './facilitator-fields';
import { saveFacilitator } from './actions';

export const metadata = { title: 'Facilitators' };

export default async function FacilitatorsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ perm: 'view', staff: true });
  const sp = await searchParams;
  const tab = sp.tab ?? 'all';
  const supabase = await createClient();
  let q = supabase.from('facilitators').select('id, reference, full_name, phone, email, category, company_represented, is_confidential, archived_at').order('full_name');
  q = sp.archived === '1' ? q.not('archived_at', 'is', null) : q.is('archived_at', null);
  if (tab !== 'all') q = q.eq('category', tab);
  if (sp.q) { const t = sp.q.replace(/[%,()]/g, ''); q = q.or(`full_name.ilike.%${t}%,reference.ilike.%${t}%,phone.ilike.%${t}%,email.ilike.%${t}%`); }
  const [{ data }, { data: stmt }] = await Promise.all([q, supabase.from('v_facilitator_statement').select('facilitator_id, company_id, earned_kobo, paid_kobo, outstanding_kobo')]);
  const totals = new Map<string, { companies: Set<string>; earned: number; paid: number; out: number }>();
  for (const r of stmt ?? []) {
    const t = totals.get(r.facilitator_id) ?? { companies: new Set(), earned: 0, paid: 0, out: 0 };
    t.companies.add(r.company_id); t.earned += r.earned_kobo; t.paid += r.paid_kobo; t.out += r.outstanding_kobo; totals.set(r.facilitator_id, t);
  }
  const canFin = s.can('view_confidential_finance') || s.can('manage_allocations') || s.can('view_bank_transactions');
  const sum = (k: 'earned' | 'paid' | 'out') => (data ?? []).reduce((a, f) => a + (totals.get(f.id)?.[k] ?? 0), 0);
  return (
    <div>
      <PageHeader title="Facilitators" description="External and internal facilitators, introducing agents, consultants and other authorised service providers."
        actions={s.can('create') && <Modal trigger={<><Plus className="h-4 w-4" /> Add Facilitator</>} title="Add facilitator" wide>
          <ActionForm action={saveFacilitator} className="space-y-3"><FacilitatorFields canInternal={s.can('view_confidential_finance')} /><SubmitButton>Save facilitator</SubmitButton></ActionForm></Modal>} />
      <Tabs base={`/facilitators?${new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== 'tab') as [string, string][]).toString()}`} active={tab}
        tabs={[{ key: 'all', label: 'All' }, ...Object.entries(FACILITATOR_CATEGORIES).map(([k, v]) => ({ key: k, label: v.replace(' (confidential)', ''), hidden: k === 'internal' && !s.can('view_confidential_finance') }))]} />
      <FilterBar><input type="hidden" name="tab" value={tab} /><input name="q" defaultValue={sp.q} placeholder="Search name, phone, email…" className="input w-64" />
        <select name="archived" defaultValue={sp.archived ?? ''} className="input w-auto"><option value="">Active</option><option value="1">Archived</option></select><button className="btn-outline">Apply</button></FilterBar>
      <TableWrap>
        <table className="table">
          <thead><tr><th>Name</th><th>Category</th><th>Contact</th><th className="num">Companies</th>{canFin && <><th className="num">Earned</th><th className="num">Paid</th><th className="num">Outstanding</th></>}</tr></thead>
          <tbody>{data?.map((f) => { const t = totals.get(f.id); return (
            <tr key={f.id}><td><Link className="link font-medium" href={`/facilitators/${f.id}`}>{f.full_name}</Link><div className="font-mono text-xs text-slate-500">{f.reference}</div></td>
              <td>{label(FACILITATOR_CATEGORIES, f.category)}{f.is_confidential && <Badge tone="purple" className="ml-1">confidential</Badge>}</td>
              <td className="text-xs">{f.phone}<div>{f.email}</div></td><td className="num">{t?.companies.size ?? 0}</td>
              {canFin && <><td className="num"><Money kobo={t?.earned ?? 0} /></td><td className="num"><Money kobo={t?.paid ?? 0} /></td><td className="num font-medium"><Money kobo={t?.out ?? 0} /></td></>}</tr>); })}
            {!data?.length && <tr><td colSpan={7} className="text-slate-500">No facilitators.</td></tr>}</tbody>
          {canFin && !!data?.length && <tfoot><tr className="font-semibold"><td className="px-3 py-2" colSpan={4}>Total</td><td className="num px-3 py-2"><Money kobo={sum('earned')} /></td><td className="num px-3 py-2"><Money kobo={sum('paid')} /></td><td className="num px-3 py-2"><Money kobo={sum('out')} /></td></tr></tfoot>}
        </table>
      </TableWrap>
    </div>
  );
}
