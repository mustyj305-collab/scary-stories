import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Card, Tabs, DL, Badge, Money, StatCard, EmptyState, Field } from '@/components/ui';
import { ActionForm, Modal, ActionButton, SubmitButton } from '@/components/client-ui';
import { TaskQuickForm } from '@/components/forms/task-form';
import { LiveRefresh } from '@/components/live-refresh';
import { staffOptions, profileNames } from '@/lib/lookups';
import { formatDate, formatDateTime } from '@/lib/dates';
import { koboToDecimalString } from '@/lib/money';
import { label, TXN_CATEGORIES } from '@/lib/constants';
import { updateApplication, archiveApplication, closeApplication } from '../actions';
import { FinanceTab } from './finance-tab';
import { WorkflowTab } from './workflow-tab';

export const metadata = { title: 'Refund application' };

export default async function ApplicationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const s = await requireSession({ perm: 'view' });
  const { id } = await params;
  const tab = (await searchParams).tab ?? 'overview';
  const supabase = await createClient();
  const { data: basic } = await supabase.from('v_applications_basic').select('*').eq('id', id).maybeSingle();
  if (!basic) notFound();
  const { data: app } = await supabase.from('refund_applications').select('*').eq('id', id).maybeSingle();
  const { data: fin } = await supabase.from('v_application_financials').select('*').eq('id', id).maybeSingle();
  const [names, staff] = await Promise.all([profileNames(), staffOptions()]);
  const hasFinance = !!fin && !!app;
  const base = `/applications/${id}`;

  return (
    <div>
      <LiveRefresh channel={`app-${id}`} tables={['refund_applications', 'financial_allocations', 'application_stages', 'transactions', 'facilitator_assignments']} />
      <PageHeader title={`${basic.reference} · ${basic.company_name}`} back={{ href: '/applications', label: 'Refund Applications' }}
        description={<span className="flex flex-wrap items-center gap-2">Tax year {basic.tax_year}{basic.tax_period && ` · ${basic.tax_period}`}{basic.tax_type && ` · ${basic.tax_type}`}
          <Badge status={basic.status} /><Badge tone="blue">Stage {basic.current_stage_no}: {basic.current_stage_name}</Badge>{fin && <Badge status={fin.payment_status} />}</span>}
        actions={<>
          <Link href={`/companies/${basic.company_id}`} className="btn-outline btn-sm">Company</Link>
          {s.can('export') && <Link href={`/reports/preview?template=company_breakdown&application_id=${id}`} className="btn-outline btn-sm">Statement</Link>}
          {s.can('approve') && basic.status === 'active' && <ActionButton action={closeApplication} fields={{ application_id: id }} reasonPrompt="Closure note (every naira accounted for):">Close application</ActionButton>}
          {s.can('archive') && (basic.archived_at
            ? <ActionButton action={archiveApplication} fields={{ id, restore: '1' }} reasonPrompt="Reason for restoring:">Restore</ActionButton>
            : <ActionButton action={archiveApplication} fields={{ id }} reasonPrompt="Reason for archiving:">Archive</ActionButton>)}
        </>} />
      <Tabs active={tab} base={base} tabs={[
        { key: 'overview', label: 'Overview' }, { key: 'finance', label: 'Financial Allocations', hidden: !hasFinance },
        { key: 'workflow', label: 'Workflow (17 stages)' }, { key: 'payments', label: 'Payments & Transactions', hidden: !hasFinance },
        { key: 'tasks', label: 'Tasks' }]} />

      {tab === 'overview' && (
        <div className="grid gap-4 xl:grid-cols-3">
          {hasFinance ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:col-span-3">
              <StatCard label="A · Available tax credit" kobo={fin.available_kobo} hint={app.verified_amount_kobo !== null ? <>Verified: <span className="money">₦{koboToDecimalString(app.verified_amount_kobo)}</span></> : 'Not yet verified'} />
              <StatCard label="B · Applied for" kobo={fin.applied_kobo} />
              <StatCard label="C · Approved refund" kobo={fin.approved_kobo} />
              <StatCard label="D · Actually received" kobo={fin.received_kobo} tone="good" hint="From posted bank receipts" />
              <StatCard label="F · Client entitlement" kobo={fin.client_kobo} hint={`E · ${fin.client_percentage}% agreed`} />
              <StatCard label="M · Outstanding balance" kobo={fin.outstanding_kobo} tone={fin.outstanding_kobo > 0 ? 'warn' : 'default'} />
              <StatCard label="N · Unallocated" kobo={fin.unallocated_kobo} tone={fin.unallocated_kobo !== 0 ? 'warn' : 'default'} />
              <StatCard label="P · Net profit" kobo={fin.net_profit_kobo} hint={fin.net_profit_kobo === null ? 'Confidential' : undefined} />
            </div>
          ) : <div className="xl:col-span-3"><EmptyState title="Financial details hidden">Your access to this company does not include financial information.</EmptyState></div>}
          <Card title="Application details" className="xl:col-span-2" actions={hasFinance && s.can('edit') && (
            <Modal trigger="Edit" triggerClassName="btn-outline btn-sm" title="Edit application" wide>
              <ActionForm action={updateApplication} className="grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="id" value={id} />
                <Field label="Tax year"><input name="tax_year" type="number" defaultValue={app.tax_year} className="input" /></Field>
                <Field label="Tax period"><input name="tax_period" defaultValue={app.tax_period ?? ''} className="input" /></Field>
                <Field label="Tax type"><input name="tax_type" defaultValue={app.tax_type ?? ''} className="input" /></Field>
                <Field label="Client agreed percentage (%)"><input name="client_percentage" defaultValue={app.client_percentage} className="input" /></Field>
                <Field label="Available tax credit (₦)"><input name="available_credit" defaultValue={koboToDecimalString(app.available_credit_kobo)} className="input" /></Field>
                <Field label="Applied for (₦)"><input name="applied_amount" defaultValue={koboToDecimalString(app.applied_amount_kobo)} className="input" /></Field>
                <Field label="Approved refund (₦)"><input name="approved_amount" defaultValue={koboToDecimalString(app.approved_amount_kobo)} className="input" /></Field>
                <Field label="Agreed service fee (₦)"><input name="service_fee" defaultValue={koboToDecimalString(app.service_fee_kobo)} className="input" /></Field>
                <Field label="Status"><select name="status" defaultValue={app.status} className="input">{['active', 'on_hold', 'closed', 'rejected', 'withdrawn'].map((x) => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}</select></Field>
                <Field label="Assigned officer"><select name="assigned_officer_id" defaultValue={app.assigned_officer_id ?? ''} className="input"><option value="">—</option>{staff.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></Field>
                <Field label="Submission date"><input name="submission_date" type="date" defaultValue={app.submission_date ?? ''} className="input" /></Field>
                <Field label="Next action date"><input name="next_action_date" type="date" defaultValue={app.next_action_date ?? ''} className="input" /></Field>
                <Field label="Expected next action" className="sm:col-span-2"><input name="expected_next_action" defaultValue={app.expected_next_action ?? ''} className="input" /></Field>
                <Field label="Notes" className="sm:col-span-2"><textarea name="notes" rows={2} defaultValue={app.notes ?? ''} className="input" /></Field>
                <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="client_visible" defaultChecked={app.client_visible} /> Visible on client portal</label>
                <Field label="Reason for change (recorded in audit trail)" className="sm:col-span-2" required><input name="reason" required minLength={3} className="input" /></Field>
                <div className="sm:col-span-2"><SubmitButton>Save</SubmitButton></div>
              </ActionForm>
            </Modal>)}>
            <DL cols={3} items={[
              ['Reference', <span key="r" className="font-mono">{basic.reference}</span>], ['Company', basic.company_name], ['Tax year / period', `${basic.tax_year} ${basic.tax_period ?? ''}`],
              ['Assigned officer', names.get(basic.assigned_officer_id) ?? '—'], ['Submitted', formatDate(basic.submission_date)], ['Created', formatDate(basic.created_at)],
              ['Expected next action', basic.expected_next_action], ['Next action date', formatDate(basic.next_action_date)],
              ['Client portal', app ? (app.client_visible ? 'Visible' : 'Hidden') : '—'],
            ]} />
            {app?.notes && <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{app.notes}</p>}
          </Card>
          {hasFinance && <Alerts appId={id} />}
        </div>
      )}
      {tab === 'finance' && hasFinance && <FinanceTab appId={id} companyId={basic.company_id} app={app} fin={fin} />}
      {tab === 'workflow' && <WorkflowTab appId={id} currentStage={basic.current_stage_no} staff={staff} names={names} />}
      {tab === 'payments' && hasFinance && <Payments appId={id} canBank={s.can('view_bank_transactions')} />}
      {tab === 'tasks' && <TasksTab appId={id} companyId={basic.company_id} staff={staff} names={names} />}
    </div>
  );
}

async function Alerts({ appId }: { appId: string }) {
  const supabase = await createClient();
  const { data } = await supabase.from('v_financial_alerts').select('*').eq('application_id', appId);
  return (
    <Card title="Checks & alerts">
      {!data?.length ? <p className="text-sm text-emerald">No issues detected.</p> : (
        <ul className="space-y-2 text-sm">{data.map((a, i) => <li key={i} className="flex gap-2"><Badge status={a.severity} /><span>{a.message}</span></li>)}</ul>)}
    </Card>
  );
}

async function Payments({ appId, canBank }: { appId: string; canBank: boolean }) {
  const supabase = await createClient();
  const { data: reqs } = await supabase.from('payment_requests').select('id, reference, beneficiary_name, amount_kobo, status, category, created_at').eq('application_id', appId).order('created_at', { ascending: false });
  const { data: txns } = canBank ? await supabase.from('transactions').select('id, reference, txn_date, category, direction, amount_kobo, status, recipient_name, sender_name').eq('application_id', appId).order('txn_date', { ascending: false }) : { data: null };
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card title="Payment requests" actions={<Link href={`/payments/new?application_id=${appId}`} className="btn-primary btn-sm">New payment request</Link>}>
        {!reqs?.length ? <p className="text-sm text-slate-500">None yet.</p> : (
          <table className="table"><tbody>{reqs.map((r) => <tr key={r.id}><td><Link className="link font-mono text-xs" href={`/payments/${r.id}`}>{r.reference}</Link><div className="text-xs text-slate-500">{label(TXN_CATEGORIES, r.category)}</div></td>
            <td>{r.beneficiary_name}</td><td className="num"><Money kobo={r.amount_kobo} /></td><td><Badge status={r.status} /></td></tr>)}</tbody></table>)}
      </Card>
      {canBank && (
        <Card title="Ledger transactions" actions={<Link href={`/bank/new?application_id=${appId}&category=refund_received`} className="btn-outline btn-sm">Record refund receipt</Link>}>
          {!txns?.length ? <p className="text-sm text-slate-500">No transactions linked.</p> : (
            <table className="table"><tbody>{txns.map((t) => <tr key={t.id}><td className="whitespace-nowrap">{formatDateTime(t.txn_date)}</td><td><Link className="link font-mono text-xs" href={`/bank/transactions/${t.id}`}>{t.reference}</Link><div className="text-xs">{label(TXN_CATEGORIES, t.category)}</div></td>
              <td>{t.direction === 'credit' ? t.sender_name : t.recipient_name}</td><td className="num"><Money kobo={t.direction === 'credit' ? t.amount_kobo : -t.amount_kobo} /></td><td><Badge status={t.status} /></td></tr>)}</tbody></table>)}
        </Card>
      )}
    </div>
  );
}

async function TasksTab({ appId, companyId, staff, names }: { appId: string; companyId: string; staff: { id: string; label: string }[]; names: Map<string, string> }) {
  const supabase = await createClient();
  const { data } = await supabase.from('tasks').select('*').eq('application_id', appId).order('due_date');
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card title="Tasks" className="lg:col-span-2">
        {!data?.length ? <p className="text-sm text-slate-500">No tasks.</p> : (
          <table className="table"><tbody>{data.map((t) => <tr key={t.id}><td><Link className="link" href={`/tasks?task=${t.id}`}>{t.title}</Link></td><td>{names.get(t.assigned_to) ?? '—'}</td><td><Badge status={t.priority} /></td><td>{formatDate(t.due_date)}</td><td><Badge status={t.status} /></td></tr>)}</tbody></table>)}
      </Card>
      <Card title="New task"><TaskQuickForm companyId={companyId} applicationId={appId} staff={staff} /></Card>
    </div>
  );
}
