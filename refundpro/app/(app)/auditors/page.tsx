import Link from 'next/link';
import { Plus } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Badge, TableWrap, Tabs, Alert, Money } from '@/components/ui';
import { FilterBar, Modal, ActionForm, SubmitButton } from '@/components/client-ui';
import { PROVIDER_TYPES, label } from '@/lib/constants';
import { ProviderFields } from './provider-fields';
import { EngagementActions, EngagementCells } from './engagement-row';
import { saveProvider } from './actions';

export const metadata = { title: 'Auditors & Professional Payments' };

export default async function AuditorsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ perm: 'view', staff: true });
  const sp = await searchParams;
  const tab = sp.tab ?? 'providers';
  const supabase = await createClient();
  let pq = supabase.from('service_providers').select('id, reference, name, provider_type, service_type, contact_name, phone, is_government, archived_at').is('archived_at', null).order('name');
  if (sp.q) { const t = sp.q.replace(/[%,()]/g, ''); pq = pq.or(`name.ilike.%${t}%,service_type.ilike.%${t}%,reference.ilike.%${t}%`); }
  const [{ data: providers }, { data: engs }] = await Promise.all([pq,
    supabase.from('v_engagement_statement').select('*').order('created_at', { ascending: false })]);
  const shown = tab === 'review' ? (engs ?? []).filter((e) => ['pending_review', 'flagged'].includes(e.compliance_status) || e.approval_status === 'pending') : (engs ?? []);
  const flagged = (engs ?? []).filter((e) => e.compliance_status === 'flagged').length;
  return (
    <div>
      <PageHeader title="Auditors & Other Payments" description="Auditors, professional fees and authorised statutory payments, with compliance review for any payment to a government body."
        actions={s.can('create') && <Modal trigger={<><Plus className="h-4 w-4" /> Add provider</>} title="Add auditor / service provider" wide><ActionForm action={saveProvider} className="space-y-3"><ProviderFields /><SubmitButton>Save</SubmitButton></ActionForm></Modal>} />
      {flagged > 0 && <Alert tone="danger">{flagged} engagement(s) flagged by compliance review. Flagged engagements cannot be approved or paid.</Alert>}
      <Tabs base="/auditors" active={tab} tabs={[{ key: 'providers', label: 'Providers' }, { key: 'engagements', label: 'Engagements & fees' }, { key: 'review', label: 'Awaiting review' }]} />
      {tab === 'providers' ? <>
        <FilterBar><input type="hidden" name="tab" value={tab} /><input name="q" defaultValue={sp.q} placeholder="Search providers…" className="input w-64" /><button className="btn-outline">Search</button></FilterBar>
        <TableWrap><table className="table"><thead><tr><th>Name</th><th>Type</th><th>Service</th><th>Contact</th><th className="num">Engagements</th><th className="num">Outstanding</th></tr></thead>
          <tbody>{providers?.map((p) => { const mine = (engs ?? []).filter((e) => e.provider_id === p.id); return (
            <tr key={p.id}><td><Link className="link font-medium" href={`/auditors/${p.id}`}>{p.name}</Link><div className="font-mono text-xs text-slate-500">{p.reference}</div></td>
              <td>{label(PROVIDER_TYPES, p.provider_type)}{p.is_government && <Badge tone="amber" className="ml-1">compliance</Badge>}</td><td className="text-sm">{p.service_type}</td>
              <td className="text-xs">{p.contact_name}<div>{p.phone}</div></td><td className="num">{mine.length}</td><td className="num"><Money kobo={mine.reduce((a, e) => a + e.outstanding_kobo, 0)} /></td></tr>); })}
            {!providers?.length && <tr><td colSpan={6} className="text-slate-500">No providers yet.</td></tr>}</tbody></table></TableWrap>
      </> : (
        <TableWrap><table className="table"><thead><tr><th>Engagement</th><th>Provider</th><th>Company</th><th>Service</th><th>Invoice</th><th className="num">Agreed fee</th><th className="num">Paid</th><th className="num">Outstanding</th><th>Approval</th><th>Compliance</th><th /></tr></thead>
          <tbody>{shown.map((e) => (
            <tr key={e.id}><td className="font-mono text-xs">{e.reference}</td><td><Link className="link" href={`/auditors/${e.provider_id}`}>{e.provider_name}</Link></td><td className="text-sm">{e.company_name}</td>
              <td className="max-w-[14rem] text-xs">{e.service_description}{e.calculation_basis && <div className="text-slate-500">Basis: {e.calculation_basis}</div>}</td>
              <td className="text-xs">{e.invoice_number}{e.invoice_document_id && <> · <a className="link" href={`/api/documents/${e.invoice_document_id}/download`}>file</a></>}</td>
              <EngagementCells e={e} /><td><EngagementActions e={e} s={s} /></td></tr>))}
            {!shown.length && <tr><td colSpan={11} className="text-slate-500">Nothing here.</td></tr>}</tbody></table></TableWrap>)}
    </div>
  );
}
