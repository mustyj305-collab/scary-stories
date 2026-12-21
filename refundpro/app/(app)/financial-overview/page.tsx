import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Tabs, Alert } from '@/components/ui';
import { FilterBar } from '@/components/client-ui';
import { ALLOCATION_BASES, label } from '@/lib/constants';
import { companyOptions } from '@/lib/lookups';
import { Schedule, type SchedRow } from './schedule';

export const metadata = { title: 'Financial Overview' };

export default async function FinancialOverviewPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ perm: 'view', staff: true });
  const sp = await searchParams;
  const view = sp.tab === 'external' ? 'external' : 'internal';
  const supabase = await createClient();
  let q = supabase.from('v_application_financials').select('*').is('archived_at', null);
  if (sp.year) q = q.eq('tax_year', Number(sp.year));
  if (sp.company) q = q.eq('company_id', sp.company);
  if (sp.status) q = q.eq('status', sp.status);
  const [{ data }, companies] = await Promise.all([q.order('company_name'), companyOptions()]);
  const ids = (data ?? []).map((r) => r.id);
  const { data: lines } = ids.length && view === 'internal' ? await supabase.from('v_allocations').select('application_id, label, category, basis, effective_kobo, paid_kobo, status, sort').in('application_id', ids).neq('status', 'cancelled').order('sort') : { data: [] as never[] };
  const rows: SchedRow[] = (data ?? []).map((r) => ({
    id: r.id, reference: r.reference, company_id: r.company_id, company_name: r.company_name, tax_year: r.tax_year, status: r.status, payment_status: r.payment_status,
    available_kobo: r.available_kobo, applied_kobo: r.applied_kobo, approved_kobo: r.approved_kobo, received_kobo: r.received_kobo, client_percentage: Number(r.client_percentage),
    client_kobo: r.client_kobo, rard_kobo: r.rard_kobo, auditor_kobo: r.auditor_kobo, external_fac_kobo: r.external_fac_kobo, internal_fac_kobo: r.internal_fac_kobo,
    other_kobo: r.operational_kobo + r.other_deduction_kobo, total_allocated_kobo: r.total_allocated_kobo, total_paid_kobo: r.total_paid_kobo,
    outstanding_kobo: r.outstanding_kobo, unallocated_kobo: r.unallocated_kobo, client_paid_kobo: r.client_paid_kobo, client_outstanding_kobo: r.client_outstanding_kobo,
    service_charges_kobo: r.total_allocated_kobo - r.client_kobo,
    lines: (lines ?? []).filter((l: { application_id: string }) => l.application_id === r.id).map((l: { label: string; category: string; basis: string; effective_kobo: number; paid_kobo: number; status: string }) =>
      ({ label: l.label, category: l.category, basis: label(ALLOCATION_BASES, l.basis), effective_kobo: l.effective_kobo, paid_kobo: l.paid_kobo, status: l.status })),
  }));
  const years = [...new Set((data ?? []).map((r) => r.tax_year))].sort();
  const filt = new URLSearchParams(Object.entries({ year: sp.year, company_id: sp.company, status: sp.status }).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <div>
      <PageHeader title="Consolidated Refund Schedule" description="One ledger, two views: the internal view shows every allocation; the external view shows client entitlements, agreed charges and payments without internal distribution detail." />
      <Tabs base={`/financial-overview?${new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== 'tab') as [string, string][]).toString()}`} active={view}
        tabs={[{ key: 'internal', label: 'Internal view' }, { key: 'external', label: 'External (client-safe) view' }]} />
      <FilterBar>
        <input type="hidden" name="tab" value={view} />
        <select name="year" defaultValue={sp.year ?? ''} className="input w-auto"><option value="">All years</option>{years.map((y) => <option key={y}>{y}</option>)}</select>
        <select name="company" defaultValue={sp.company ?? ''} className="input w-auto"><option value="">All companies</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        <select name="status" defaultValue={sp.status ?? ''} className="input w-auto"><option value="">Any case status</option>{['active', 'on_hold', 'closed', 'rejected', 'withdrawn'].map((x) => <option key={x}>{x}</option>)}</select>
        <button className="btn-outline">Apply</button>
      </FilterBar>
      {view === 'internal' && rows.some((r) => r.internal_fac_kobo === null) && <Alert tone="info">Internal facilitator amounts are hidden for your access level; totals still include every allocation.</Alert>}
      <Schedule rows={rows} view={view} canEdit={s.can('edit') && s.can('manage_allocations')} exportBase={`/api/reports?template=consolidated_schedule&view=${view}${filt ? `&${filt}` : ''}`} />
    </div>
  );
}
