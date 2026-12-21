import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, EmptyState } from '@/components/ui';
import { bankAccountOptions, companyOptions, staffOptions } from '@/lib/lookups';
import { koboToDecimalString } from '@/lib/money';
import { todayLagos } from '@/lib/dates';
import { ALLOCATION_CATEGORIES, label } from '@/lib/constants';
import { TxnForm } from './txn-form';

export const metadata = { title: 'Record transaction' };

export default async function NewTxnPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ perm: ['manage_bank_transactions'], staff: true });
  const sp = await searchParams;
  const supabase = await createClient();
  const [accounts, companies, staff, { data: apps }, { data: allocs }, { data: assigns }, { data: engs }, { data: bens }] = await Promise.all([
    bankAccountOptions(), companyOptions(), staffOptions(),
    supabase.from('v_applications_basic').select('id, reference, company_id, company_name, tax_year').is('archived_at', null).order('reference'),
    supabase.from('v_allocations').select('id, application_id, label, category, outstanding_kobo, status').eq('status', 'authorised'),
    supabase.from('v_facilitator_statement').select('assignment_id, application_id, company_id, full_name, application_reference, outstanding_kobo'),
    supabase.from('v_engagement_statement').select('id, application_id, company_id, provider_name, reference, invoice_number, outstanding_kobo, approval_status, compliance_status'),
    supabase.from('beneficiaries').select('id, name, beneficiary_type, is_government').is('archived_at', null).order('name'),
  ]);
  if (sp.application_id && !sp.company_id) sp.company_id = apps?.find((a) => a.id === sp.application_id)?.company_id;
  if (!accounts.length) return <div><PageHeader title="Record transaction" back={{ href: '/bank', label: 'Bank & Cashbook' }} /><EmptyState title="No active bank accounts">Register a bank account first.</EmptyState></div>;
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Record bank transaction" back={{ href: '/bank', label: 'Bank & Cashbook' }} />
      <TxnForm accounts={accounts} companies={companies} staff={staff} today={todayLagos()} canConfidential={s.can('view_confidential_finance')} defaults={sp}
        applications={(apps ?? []).map((a) => ({ id: a.id, company_id: a.company_id, label: `${a.reference} · ${a.company_name} (${a.tax_year})` }))}
        allocations={(allocs ?? []).map((a) => ({ id: a.id, application_id: a.application_id, category: a.category, label: `${a.label} (${label(ALLOCATION_CATEGORIES, a.category)})`, outstanding: koboToDecimalString(a.outstanding_kobo) }))}
        assignments={(assigns ?? []).map((a) => ({ id: a.assignment_id, application_id: a.application_id, company_id: a.company_id, label: `${a.full_name} · ${a.application_reference ?? ''}`, outstanding: koboToDecimalString(a.outstanding_kobo) }))}
        engagements={(engs ?? []).map((e) => ({ id: e.id, application_id: e.application_id, company_id: e.company_id, label: `${e.provider_name} · ${e.reference}${e.invoice_number ? ` · inv ${e.invoice_number}` : ''}`,
          outstanding: koboToDecimalString(e.outstanding_kobo), blocked: e.approval_status !== 'approved' || ['pending_review', 'flagged'].includes(e.compliance_status) }))}
        beneficiaries={(bens ?? []).map((b) => ({ id: b.id, label: `${b.name} (${b.beneficiary_type})`, is_government: b.is_government }))} />
    </div>
  );
}
