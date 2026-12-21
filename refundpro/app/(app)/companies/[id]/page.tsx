import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Card, Tabs, DL, Badge, Money, TableWrap, EmptyState } from '@/components/ui';
import { ActionForm, Modal, ActionButton, SubmitButton } from '@/components/client-ui';
import { CompanyFields } from '@/components/forms/company-form';
import { ApplicationFields } from '@/components/forms/application-form';
import { TaskQuickForm } from '@/components/forms/task-form';
import { staffOptions, facilitatorOptions, profileNames } from '@/lib/lookups';
import { accountDisplay } from '@/lib/bank';
import { formatDate, formatDateTime } from '@/lib/dates';
import { label, TXN_CATEGORIES, STAGE_STATUSES } from '@/lib/constants';
import { updateCompany, createApplication, addAssignment, removeAssignment, setCompanyArchived } from '../actions';
import { openCompanyRoom } from '../../chat/actions';

export const metadata = { title: 'Company' };

export default async function CompanyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const s = await requireSession({ perm: 'view' });
  const { id } = await params;
  const tab = (await searchParams).tab ?? 'overview';
  const supabase = await createClient();
  const { data: c } = await supabase.from('companies').select('*, officer:case_officer_id(full_name, email), facilitator:facilitator_id(full_name)').eq('id', id).maybeSingle();
  if (!c) notFound();
  const [names, officerOpts] = await Promise.all([profileNames(), staffOptions()]);
  const base = `/companies/${id}`;
  const tabs = [
    { key: 'overview', label: 'Overview' }, { key: 'applications', label: 'Refund Applications' },
    { key: 'financials', label: 'Financial Breakdown' }, { key: 'facilitators', label: 'Facilitators' },
    { key: 'transactions', label: 'Transactions', hidden: !s.can('view_bank_transactions') },
    { key: 'documents', label: 'Documents' }, { key: 'timeline', label: 'Process Timeline' },
    { key: 'communication', label: 'Communication' }, { key: 'tasks', label: 'Tasks and Reminders' },
    { key: 'activity', label: 'Activity History', hidden: !s.can('view_audit_logs') },
  ];

  return (
    <div>
      <PageHeader title={c.name} back={{ href: '/companies', label: 'Companies' }}
        description={<span className="flex flex-wrap items-center gap-2"><span className="font-mono">{c.reference}</span>{c.tin && <span>· TIN {c.tin}</span>}
          {c.archived_at ? <Badge status="closed">Archived</Badge> : <Badge status="active" />}{c.current_stage && <Badge tone="blue">{c.current_stage}</Badge>}</span>}
        actions={<>
          {s.can('create') && <Modal trigger="New refund application" title="New refund application" wide>
            <ActionForm action={createApplication}><ApplicationFields companyId={id} officers={officerOpts} /></ActionForm></Modal>}
          {s.can('archive') && !c.archived_at && <ActionButton action={setCompanyArchived} fields={{ id, archive: '1' }} confirm="Archive this company?">Archive</ActionButton>}
        </>} />
      <Tabs tabs={tabs} active={tab} base={base} />
      {tab === 'overview' && <Overview c={c} canEdit={s.can('edit')} canUsers={s.can('manage_users')} canBank={s.can('view_bank_transactions')} />}
      {tab === 'applications' && <Applications companyId={id} />}
      {tab === 'financials' && <Financials companyId={id} />}
      {tab === 'facilitators' && <Facilitators companyId={id} />}
      {tab === 'transactions' && <Transactions companyId={id} />}
      {tab === 'documents' && <Documents companyId={id} />}
      {tab === 'timeline' && <Timeline companyId={id} names={names} />}
      {tab === 'communication' && <Communication companyId={id} />}
      {tab === 'tasks' && <Tasks companyId={id} names={names} />}
      {tab === 'activity' && <Activity companyId={id} />}
    </div>
  );
}

async function Overview({ c, canEdit, canUsers, canBank }: { c: Record<string, unknown> & { id: string }; canEdit: boolean; canUsers: boolean; canBank: boolean }) {
  const supabase = await createClient();
  const acct = accountDisplay(c.account_number_enc as string, c.account_number_last4 as string, canBank);
  const officer = c.officer as { full_name: string; email: string } | null;
  const { data: assigns } = canUsers ? await supabase.from('company_assignments').select('*, profiles:user_id(full_name, email, user_type)').eq('company_id', c.id) : { data: null };
  const { data: users } = canUsers ? await supabase.from('profiles').select('id, full_name, email, user_type').eq('status', 'active').order('full_name') : { data: null };
  const [officers, facilitators] = await Promise.all([staffOptions(), facilitatorOptions()]);
  const v = (k: string) => (c[k] as string | null) ?? null;
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card title="Company profile" className="xl:col-span-2" actions={canEdit && <Modal trigger="Edit" triggerClassName="btn-outline btn-sm" title="Edit company" wide>
        <ActionForm action={updateCompany}><input type="hidden" name="id" value={c.id} /><CompanyFields c={c as Record<string, string>} officers={officers} facilitators={facilitators} accountDisplay={acct} /></ActionForm></Modal>}>
        <DL cols={3} items={[
          ['Registration number', v('registration_number')], ['TIN', v('tin')], ['Onboarded', formatDate(v('onboarding_date'))],
          ['Address', v('address')], ['Contact', v('contact_name')], ['Phone / email', [v('phone'), v('email')].filter(Boolean).join(' · ') || null],
          ['Bank', v('bank_name')], ['Account name', v('account_name')], ['Account number', acct],
          ['Tax office', v('tax_office')], ['Jurisdiction', v('tax_jurisdiction')], ['Verification platform', v('verification_platform')],
          ['Case officer', officer?.full_name ?? officer?.email ?? null], ['Facilitator', (c.facilitator as { full_name: string } | null)?.full_name ?? null],
          ['Current stage', v('current_stage')], ['Next action', v('next_action')], ['Next action date', formatDate(v('next_action_date'))],
        ]} />
        {v('internal_notes') && <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm dark:bg-navy-700"><div className="label">Internal notes</div>{v('internal_notes')}</div>}
      </Card>
      {canUsers && (
        <Card title="Access to this company">
          <ul className="mb-3 space-y-2 text-sm">
            {assigns?.map((a) => { const p = a.profiles as unknown as { full_name: string; email: string; user_type: string }; return (
              <li key={a.user_id} className="flex items-center justify-between gap-2">
                <span>{p.full_name ?? p.email} {p.user_type === 'client' && <Badge tone="purple">client</Badge>}
                  <span className="block text-xs text-slate-500">{[a.can_view_finance && 'finance', a.can_view_documents && 'documents', a.can_download && 'download'].filter(Boolean).join(', ') || 'basic'}</span></span>
                <ActionButton action={removeAssignment} fields={{ user_id: a.user_id, company_id: c.id }} confirm="Remove access?">Remove</ActionButton>
              </li>); })}
            {!assigns?.length && <li className="text-slate-500">Only users with all-company access.</li>}
          </ul>
          <ActionForm action={addAssignment} className="space-y-2" resetOnSuccess>
            <input type="hidden" name="company_id" value={c.id} />
            <select name="user_id" required className="input"><option value="">Grant access to…</option>{users?.map((u) => <option key={u.id} value={u.id}>{u.full_name ?? u.email}{u.user_type === 'client' ? ' (client)' : ''}</option>)}</select>
            <div className="flex flex-wrap gap-3 text-xs"><label><input type="checkbox" name="can_view_finance" defaultChecked /> Financial info</label>
              <label><input type="checkbox" name="can_view_documents" defaultChecked /> Documents</label><label><input type="checkbox" name="can_download" defaultChecked /> Downloads</label></div>
            <SubmitButton variant="outline">Grant access</SubmitButton>
          </ActionForm>
        </Card>
      )}
    </div>
  );
}

async function Applications({ companyId }: { companyId: string }) {
  const supabase = await createClient();
  const { data } = await supabase.from('v_applications_basic').select('*').eq('company_id', companyId).order('tax_year', { ascending: false });
  if (!data?.length) return <EmptyState title="No refund applications yet">Use “New refund application” above. A company can have applications for several years and periods.</EmptyState>;
  return (
    <TableWrap><table className="table"><thead><tr><th>Reference</th><th>Year / period</th><th>Tax type</th><th>Stage</th><th>Status</th><th>Submitted</th><th>Next action</th></tr></thead>
      <tbody>{data.map((a) => <tr key={a.id}><td><Link className="link font-mono text-xs" href={`/applications/${a.id}`}>{a.reference}</Link></td><td>{a.tax_year} {a.tax_period && `· ${a.tax_period}`}</td><td>{a.tax_type ?? '—'}</td>
        <td>{a.current_stage_no}. {a.current_stage_name}</td><td><Badge status={a.status} /></td><td>{formatDate(a.submission_date)}</td><td>{a.expected_next_action ?? '—'}</td></tr>)}</tbody></table></TableWrap>
  );
}

async function Financials({ companyId }: { companyId: string }) {
  const supabase = await createClient();
  const { data } = await supabase.from('v_application_financials').select('*').eq('company_id', companyId).order('tax_year', { ascending: false });
  if (!data?.length) return <EmptyState title="No financial information available">Either no applications exist or your access excludes financial details for this company.</EmptyState>;
  const cols: [string, string][] = [['available_kobo', 'Available'], ['applied_kobo', 'Applied'], ['approved_kobo', 'Approved'], ['received_kobo', 'Received'], ['client_kobo', 'Client'],
    ['rard_kobo', 'RARD'], ['auditor_kobo', 'Auditors'], ['external_fac_kobo', 'Ext. fac.'], ['internal_fac_kobo', 'Int. fac.'], ['total_allocated_kobo', 'Allocated'],
    ['total_paid_kobo', 'Paid'], ['outstanding_kobo', 'Outstanding'], ['unallocated_kobo', 'Unallocated'], ['revenue_kobo', 'Revenue'], ['net_profit_kobo', 'Net profit']];
  const tot = (k: string) => data.reduce((s, r) => s + Number(r[k] ?? 0), 0);
  return (
    <TableWrap><table className="table"><thead><tr><th>Application</th>{cols.map(([, l]) => <th key={l} className="num">{l}</th>)}<th>Payment</th></tr></thead>
      <tbody>{data.map((r) => <tr key={r.id}><td><Link className="link font-mono text-xs" href={`/applications/${r.id}?tab=finance`}>{r.reference}</Link><div className="text-xs text-slate-500">{r.tax_year}</div></td>
        {cols.map(([k]) => <td key={k} className="num">{r[k] === null ? <span className="text-slate-400" title="Confidential">•••</span> : <Money kobo={r[k]} />}</td>)}<td><Badge status={r.payment_status} /></td></tr>)}</tbody>
      <tfoot><tr className="font-semibold"><td className="px-3 py-2">Total</td>{cols.map(([k]) => <td key={k} className="num px-3 py-2">{data.some((r) => r[k] === null) ? '•••' : <Money kobo={tot(k)} />}</td>)}<td /></tr></tfoot></table></TableWrap>
  );
}

async function Facilitators({ companyId }: { companyId: string }) {
  const supabase = await createClient();
  const { data } = await supabase.from('v_facilitator_statement').select('*').eq('company_id', companyId);
  if (!data?.length) return <EmptyState title="No facilitators assigned">Assign facilitators from an application’s allocation pool.</EmptyState>;
  return (
    <TableWrap><table className="table"><thead><tr><th>Facilitator</th><th>Category</th><th>Application</th><th>Method</th><th className="num">Earned</th><th className="num">Paid</th><th className="num">Outstanding</th><th>Last payment</th></tr></thead>
      <tbody>{data.map((f) => <tr key={f.assignment_id}><td><Link className="link" href={`/facilitators/${f.facilitator_id}`}>{f.full_name}</Link></td><td>{f.category}{f.is_confidential && <Badge tone="purple" className="ml-1">confidential</Badge>}</td>
        <td className="font-mono text-xs">{f.application_reference ?? '—'}</td><td>{f.distribution_method}</td><td className="num"><Money kobo={f.earned_kobo} /></td><td className="num"><Money kobo={f.paid_kobo} /></td>
        <td className="num"><Money kobo={f.outstanding_kobo} /></td><td>{formatDate(f.last_payment_date)} <span className="text-xs text-slate-500">{f.last_payment_reference}</span></td></tr>)}</tbody></table></TableWrap>
  );
}

async function Transactions({ companyId }: { companyId: string }) {
  const supabase = await createClient();
  const { data: rows } = await supabase.from('v_cashbook').select('*').eq('company_id', companyId).order('txn_date', { ascending: false }).limit(400);
  const unique = (rows ?? []).filter((r, i, a) => a.findIndex((x) => x.id === r.id) === i);
  if (!unique.length) return <EmptyState title="No transactions linked to this company" />;
  return (
    <TableWrap><table className="table"><thead><tr><th>Date</th><th>Reference</th><th>Category</th><th>Counterparty</th><th className="num">Amount</th><th>Status</th></tr></thead>
      <tbody>{unique.map((t) => <tr key={t.id}><td className="whitespace-nowrap">{formatDateTime(t.txn_date)}</td><td><Link className="link font-mono text-xs" href={`/bank/transactions/${t.id}`}>{t.reference}</Link></td>
        <td>{label(TXN_CATEGORIES, t.category)}</td><td>{t.direction === 'credit' ? t.sender_name : t.recipient_name}</td>
        <td className="num"><Money kobo={t.direction === 'credit' ? t.amount_kobo : -t.amount_kobo} /></td><td><Badge status={t.status} /></td></tr>)}</tbody></table></TableWrap>
  );
}

async function Documents({ companyId }: { companyId: string }) {
  const supabase = await createClient();
  const { data: root } = await supabase.from('folders').select('id').eq('company_id', companyId).is('parent_id', null).maybeSingle();
  const { data: docs } = await supabase.from('documents').select('id, name, mime_type, size_bytes, created_at, is_confidential, client_visible, folders(name)').eq('company_id', companyId).is('deleted_at', null).order('created_at', { ascending: false }).limit(50);
  return (
    <Card title="Company documents" actions={root && <Link href={`/documents?folder=${root.id}`} className="btn-primary btn-sm">Open document library</Link>}>
      {!docs?.length ? <p className="text-sm text-slate-500">No documents uploaded yet.</p> : (
        <table className="table"><thead><tr><th>Name</th><th>Folder</th><th>Uploaded</th><th /></tr></thead>
          <tbody>{docs.map((d) => <tr key={d.id}><td><Link className="link" href={`/documents?doc=${d.id}`}>{d.name}</Link></td><td className="text-xs">{(d.folders as unknown as { name: string } | null)?.name}</td>
            <td>{formatDate(d.created_at)}</td><td>{d.is_confidential && <Badge tone="purple">confidential</Badge>} {d.client_visible && <Badge tone="green">client</Badge>}</td></tr>)}</tbody></table>)}
    </Card>
  );
}

async function Timeline({ companyId, names }: { companyId: string; names: Map<string, string> }) {
  const supabase = await createClient();
  const { data } = await supabase.from('workflow_history').select('*, refund_applications(reference)').eq('company_id', companyId).order('created_at', { ascending: false }).limit(200);
  if (!data?.length) return <EmptyState title="No workflow activity yet" />;
  return (
    <Card title="Process timeline">
      <ol className="relative ml-2 border-l border-slate-200 dark:border-navy-600">
        {data.map((h) => (
          <li key={h.id} className="mb-4 ml-4">
            <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-emerald dark:border-navy-800" />
            <div className="text-xs text-slate-500">{formatDateTime(h.created_at)} · {names.get(h.actor_id) ?? 'System'}</div>
            <div className="text-sm"><span className="font-mono text-xs">{(h.refund_applications as unknown as { reference: string })?.reference}</span> — {h.from_stage ? `Stage ${h.from_stage} → ` : ''}Stage {h.to_stage} {h.to_status && <Badge status={h.to_status}>{label(STAGE_STATUSES, h.to_status)}</Badge>}</div>
            {h.reason && <div className="text-sm text-slate-600 dark:text-slate-300">{h.reason}</div>}
          </li>
        ))}
      </ol>
    </Card>
  );
}

async function Communication({ companyId }: { companyId: string }) {
  const supabase = await createClient();
  const { data: room } = await supabase.from('chat_rooms').select('id, name').eq('company_id', companyId).eq('room_type', 'company').maybeSingle();
  const { data: msgs } = room ? await supabase.from('messages').select('id, body, created_at, profiles:sender_id(full_name)').eq('room_id', room.id).is('deleted_at', null).order('created_at', { ascending: false }).limit(10) : { data: null };
  return (
    <Card title="Company discussion room" actions={room ? <Link className="btn-primary btn-sm" href={`/chat/${room.id}`}>Open room</Link>
      : <ActionButton action={openCompanyRoom} fields={{ company_id: companyId }} className="btn-primary btn-sm">Create discussion room</ActionButton>}>
      {!room ? <p className="text-sm text-slate-500">No discussion room exists for this company yet.</p> : !msgs?.length ? <p className="text-sm text-slate-500">No messages yet.</p> : (
        <ul className="space-y-2 text-sm">{msgs.map((m) => <li key={m.id}><span className="font-medium">{(m.profiles as unknown as { full_name: string })?.full_name}</span> <span className="text-xs text-slate-500">{formatDateTime(m.created_at)}</span><div>{m.body}</div></li>)}</ul>)}
    </Card>
  );
}

async function Tasks({ companyId, names }: { companyId: string; names: Map<string, string> }) {
  const supabase = await createClient();
  const { data } = await supabase.from('tasks').select('*').eq('company_id', companyId).order('due_date', { ascending: true, nullsFirst: false });
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card title="Tasks" className="lg:col-span-2">
        {!data?.length ? <p className="text-sm text-slate-500">No tasks for this company.</p> : (
          <table className="table"><thead><tr><th>Task</th><th>Assigned</th><th>Priority</th><th>Due</th><th>Status</th></tr></thead>
            <tbody>{data.map((t) => <tr key={t.id}><td><Link className="link" href={`/tasks?task=${t.id}`}>{t.title}</Link></td><td>{names.get(t.assigned_to) ?? '—'}</td><td><Badge status={t.priority} /></td><td>{formatDate(t.due_date)}</td><td><Badge status={t.status} /></td></tr>)}</tbody></table>)}
      </Card>
      <Card title="New task"><TaskQuickForm companyId={companyId} staff={await staffOptions()} /></Card>
    </div>
  );
}

async function Activity({ companyId }: { companyId: string }) {
  const supabase = await createClient();
  const { data } = await supabase.from('audit_logs').select('id, occurred_at, actor_email, action, table_name, changed_fields, reason').eq('company_id', companyId).order('id', { ascending: false }).limit(200);
  return (
    <TableWrap><table className="table"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Changed</th><th>Reason</th></tr></thead>
      <tbody>{data?.map((a) => <tr key={a.id}><td className="whitespace-nowrap">{formatDateTime(a.occurred_at)}</td><td>{a.actor_email ?? 'system'}</td><td><Badge tone="navy">{a.action}</Badge></td><td>{a.table_name}</td>
        <td className="max-w-xs truncate text-xs">{a.changed_fields?.join(', ')}</td><td className="text-xs">{a.reason}</td></tr>)}</tbody></table></TableWrap>
  );
}
