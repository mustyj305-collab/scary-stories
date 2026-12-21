import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader } from '@/components/ui';
import type { AllocationBasis, AllocationCategory } from '@/lib/constants';
import { Calculator, type CalcApp } from './calculator';

export const metadata = { title: 'Allocation Calculator' };

export default async function CalculatorPage() {
  const s = await requireSession({ perm: 'manage_allocations', staff: true });
  const supabase = await createClient();
  const [{ data: fin }, { data: lines }] = await Promise.all([
    supabase.from('v_application_financials').select('id, reference, company_name, tax_year, available_kobo, applied_kobo, approved_kobo, received_kobo').is('archived_at', null).order('company_name'),
    supabase.from('v_allocations').select('application_id, category, label, method, percentage, fixed_kobo, basis, custom_basis_kobo, override_kobo, sort').neq('status', 'cancelled').order('sort'),
  ]);
  const { data: fees } = fin?.length ? await supabase.from('refund_applications').select('id, service_fee_kobo').in('id', fin.map((f) => f.id)) : { data: [] as { id: string; service_fee_kobo: number }[] };
  const apps: CalcApp[] = (fin ?? []).map((f) => ({
    id: f.id, label: `${f.company_name} · ${f.reference} (${f.tax_year})`,
    amounts: { available: f.available_kobo, applied: f.applied_kobo, approved: f.approved_kobo, received: f.received_kobo, serviceFee: fees?.find((x) => x.id === f.id)?.service_fee_kobo ?? 0 },
    lines: (lines ?? []).filter((l) => l.application_id === f.id).map((l) => ({ category: l.category as AllocationCategory, label: l.label, method: l.method, percentage: l.percentage, fixedKobo: l.fixed_kobo, basis: l.basis as AllocationBasis, customBasisKobo: l.custom_basis_kobo, overrideKobo: l.override_kobo })),
  }));
  return (
    <div>
      <PageHeader title="Allocation Calculator" description="Model percentage-based and fixed-amount allocations on any calculation basis before applying them to a case." />
      <Calculator apps={apps} canConfidential={s.can('view_confidential_finance')} />
    </div>
  );
}
