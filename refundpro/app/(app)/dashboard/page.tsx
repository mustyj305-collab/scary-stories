import Link from 'next/link';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, StatCard, Card, Badge, Money } from '@/components/ui';
import { FilterBar } from '@/components/client-ui';
import { MoneyBars, MoneyLines, Breakdown, CountBars } from '@/components/charts/charts';
import { LiveRefresh } from '@/components/live-refresh';
import { resolvePeriod } from '@/lib/filters';
import { formatDate } from '@/lib/dates';
import { label, ALLOCATION_CATEGORIES, STAGE_STATUSES } from '@/lib/constants';

export const metadata = { title: 'Dashboard' };
type SP = Record<string, string | undefined>;

export default async function DashboardPage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireSession({ perm: 'view' });
  const sp = await searchParams;
  const executive = s.can('view_confidential_finance') && s.profile.dashboard === 'executive' && sp.view !== 'operations';
  return executive ? <Executive sp={sp} /> : <Operations name={s.profile.full_name ?? ''} canExec={s.can('view_confidential_finance')} />;
}

async function Executive({ sp }: { sp: SP }) {
  const supabase = await createClient();
  const filters = { company_id: sp.company_id, officer_id: sp.officer_id, status: sp.status, stage: sp.stage, payment_status: sp.payment_status, ...resolvePeriod(sp) };
  const [{ data: d }, { data: c }, { data: companies }, { data: officers }, { data: alerts }] = await Promise.all([
    supabase.rpc('dashboard_summary', { p: filters }),
    supabase.rpc('dashboard_charts', { p: filters }),
    supabase.from('companies').select('id, name').is('archived_at', null).order('name'),
    supabase.from('profiles').select('id, full_name, email').eq('user_type', 'staff').eq('status', 'active').order('full_name'),
    supabase.from('v_financial_alerts').select('*').limit(12),
  ]);
  const sum = (d ?? {}) as Record<string, number>;
  const ch = (c ?? {}) as Record<string, unknown>;
  const year = new Date().getFullYear();

  return (
    <div>
      <LiveRefresh channel="dash" tables={['transactions', 'refund_applications', 'financial_allocations', 'companies', 'reconciliations']} />
      <PageHeader title="Executive dashboard" description="Confidential — figures update automatically as transactions and records change."
        actions={<Link href="/dashboard?view=operations" className="btn-outline btn-sm">Operations view</Link>} />
      <FilterBar>
        <select name="company_id" defaultValue={sp.company_id ?? ''} className="input w-auto"><option value="">All companies</option>{companies?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <select name="year" defaultValue={sp.year ?? ''} className="input w-auto"><option value="">Any year</option>{Array.from({ length: 6 }, (_, i) => year - i).map((y) => <option key={y}>{y}</option>)}</select>
        <select name="quarter" defaultValue={sp.quarter ?? ''} className="input w-auto"><option value="">Any quarter</option>{[year, year - 1].flatMap((y) => [1, 2, 3, 4].map((q) => `${y}-Q${q}`)).map((q) => <option key={q}>{q}</option>)}</select>
        <input type="month" name="month" defaultValue={sp.month ?? ''} className="input w-auto" aria-label="Month" />
        <input type="date" name="date_from" defaultValue={sp.date_from ?? ''} className="input w-auto" aria-label="From" />
        <input type="date" name="date_to" defaultValue={sp.date_to ?? ''} className="input w-auto" aria-label="To" />
        <select name="officer_id" defaultValue={sp.officer_id ?? ''} className="input w-auto"><option value="">All officers</option>{officers?.map((o) => <option key={o.id} value={o.id}>{o.full_name ?? o.email}</option>)}</select>
        <select name="status" defaultValue={sp.status ?? ''} className="input w-auto"><option value="">Any refund status</option>{['active', 'on_hold', 'closed', 'rejected', 'withdrawn'].map((x) => <option key={x} value={x}>{label({}, x)}</option>)}</select>
        <select name="payment_status" defaultValue={sp.payment_status ?? ''} className="input w-auto"><option value="">Any payment status</option>{['not_approved', 'awaiting_payment', 'received', 'part_paid', 'fully_paid'].map((x) => <option key={x} value={x}>{label({}, x)}</option>)}</select>
        <select name="stage" defaultValue={sp.stage ?? ''} className="input w-auto"><option value="">Any stage</option>{Array.from({ length: 17 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>Stage {n}</option>)}</select>
        <Link href="/dashboard" className="btn-ghost btn-sm">Reset</Link>
      </FilterBar>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Registered companies" value={sum.companies ?? 0} href="/companies" />
        <StatCard label="Active refund cases" value={sum.active_cases ?? 0} href="/applications" />
        <StatCard label="Available tax credit" kobo={sum.available_credit} />
        <StatCard label="Amount applied for" kobo={sum.applied} />
        <StatCard label="Approved refunds" kobo={sum.approved} />
        <StatCard label="Amount received" kobo={sum.received} tone="good" />
        <StatCard label="Client entitlement" kobo={sum.client_entitlement} />
        <StatCard label="Authorised RARD" kobo={sum.rard_authorised} />
        <StatCard label="Authorised auditor fees" kobo={sum.auditor_authorised} />
        <StatCard label="External facilitator fees" kobo={sum.external_fac} />
        <StatCard label="Internal facilitator fees" kobo={sum.internal_fac} hint="Confidential" />
        <StatCard label="Operational expenses" kobo={sum.operational_expenses} />
        <StatCard label="Total disbursed" kobo={sum.disbursed} />
        <StatCard label="Outstanding payments" kobo={sum.outstanding_payments} tone={sum.outstanding_payments ? 'warn' : 'default'} />
        <StatCard label="Unallocated funds" kobo={sum.unallocated} tone={sum.unallocated ? 'warn' : 'default'} hint="Never counted as profit" />
        <StatCard label="Bank balance (ledger)" kobo={sum.bank_balance} href="/bank" />
        <StatCard label="Reconciled bank balance" kobo={sum.reconciled_balance} href="/bank" />
        <StatCard label="Outstanding receivables" kobo={sum.outstanding_receivables} hint="Approved, not yet received" />
        <StatCard label="Company revenue" kobo={sum.revenue} />
        <StatCard label="Net profit after expenses" kobo={sum.net_profit} tone={(sum.net_profit ?? 0) < 0 ? 'bad' : 'good'} />
      </div>

      {alerts && alerts.length > 0 && (
        <Card title={`Alerts (${alerts.length})`} className="mt-4">
          <ul className="space-y-1.5 text-sm">
            {alerts.map((a, i) => (
              <li key={i} className="flex items-start gap-2"><Badge status={a.severity} />
                {a.application_id ? <Link href={`/applications/${a.application_id}`} className="link">{a.reference}</Link> : <span>{a.reference}</span>}
                <span className="text-slate-600 dark:text-slate-300">{a.message}</span></li>
            ))}
          </ul>
        </Card>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <MoneyLines title="Monthly refund performance" xKey="month" rows={(ch.monthly_refunds as never[]) ?? []}
          series={[{ key: 'applied', label: 'Applied', money: true }, { key: 'received', label: 'Received', money: true }]} />
        <MoneyBars title="Monthly cash inflow vs outflow" xKey="month" rows={(ch.cash_flow as never[]) ?? []}
          series={[{ key: 'inflow', label: 'Inflow', money: true }, { key: 'outflow', label: 'Outflow', money: true }]} />
        <Breakdown title="Financial allocation breakdown" items={(ch.allocation_breakdown as { name: string; value: number }[]) ?? []} />
        <MoneyBars title="Refunds received vs pending" xKey="name" horizontal height={180}
          rows={(() => { const r = (ch.received_vs_pending ?? {}) as Record<string, number>; return [
            { name: 'Received', amount: r.received ?? 0 }, { name: 'Approved, pending', amount: r.pending ?? 0 }, { name: 'Not yet approved', amount: r.not_yet_approved ?? 0 }]; })()}
          series={[{ key: 'amount', label: 'Amount', money: true }]} />
        <MoneyBars title="Company performance (top 10)" xKey="company" horizontal height={320} rows={(ch.company_performance as never[]) ?? []}
          series={[{ key: 'approved', label: 'Approved', money: true }, { key: 'received', label: 'Received', money: true }]} />
        <MoneyBars title="Outstanding obligations" xKey="category" horizontal height={240}
          rows={((ch.outstanding_obligations as { category: string; outstanding: number }[]) ?? []).map((o) => ({ ...o, category: label(ALLOCATION_CATEGORIES, o.category) }))}
          series={[{ key: 'outstanding', label: 'Outstanding', money: true }]} />
        <CountBars title="Refund processing stages (active cases)" xKey="stage" yKey="count" label="Cases" rows={(ch.stages as never[]) ?? []} />
        <CountBars title="Average processing time per stage (days)" xKey="stage" yKey="avg_days" label="Avg days"
          rows={((ch.avg_processing_days as { stage: number; avg_days: number | null }[]) ?? []).map((r) => ({ ...r, avg_days: r.avg_days ?? 0 }))} />
        <Card title="Cases awaiting action">
          <div className="mb-3 text-sm">Overdue stages: <Badge tone={(ch.overdue_stages as number) > 0 ? 'red' : 'green'}>{String(ch.overdue_stages ?? 0)}</Badge></div>
          <table className="table"><tbody>
            {((ch.awaiting_action as { status: string; count: number }[]) ?? []).map((a) => <tr key={a.status}><td>{label(STAGE_STATUSES, a.status)}</td><td className="num">{a.count}</td></tr>)}
            {((ch.awaiting_action as unknown[]) ?? []).length === 0 && <tr><td className="text-slate-500">Nothing awaiting action.</td></tr>}
          </tbody></table>
        </Card>
        <Card title="Bank reconciliation status">
          <table className="table"><thead><tr><th>Account</th><th className="num">Ledger</th><th className="num">Reconciled</th><th>Reconciled to</th><th className="num">Unmatched</th></tr></thead><tbody>
            {((ch.bank_reconciliation as { account: string; calculated: number; reconciled: number | null; reconciled_to: string | null; unmatched: number }[]) ?? []).map((b) => (
              <tr key={b.account}><td>{b.account}</td><td className="num"><Money kobo={b.calculated} /></td><td className="num"><Money kobo={b.reconciled} /></td>
                <td>{formatDate(b.reconciled_to)}</td><td className="num">{b.unmatched > 0 ? <Badge tone="amber">{b.unmatched}</Badge> : 0}</td></tr>))}
          </tbody></table>
        </Card>
      </div>
    </div>
  );
}

async function Operations({ name, canExec }: { name: string; canExec: boolean }) {
  const supabase = await createClient();
  const [{ data }, { data: tasks }, { data: news }] = await Promise.all([
    supabase.rpc('operations_summary'),
    supabase.from('tasks').select('id, title, due_date, priority, status, companies(name)').not('status', 'in', '(done,cancelled)').order('due_date', { ascending: true, nullsFirst: false }).limit(8),
    supabase.from('announcements').select('id, title, priority, published_at').order('is_pinned', { ascending: false }).order('published_at', { ascending: false }).limit(4),
  ]);
  const o = (data ?? {}) as Record<string, unknown>;
  return (
    <div>
      <LiveRefresh channel="ops" tables={['refund_applications', 'application_stages', 'tasks']} />
      <PageHeader title={`Welcome${name ? `, ${name.split(' ')[0]}` : ''}`} description="Operations overview"
        actions={canExec ? <Link href="/dashboard" className="btn-outline btn-sm">Executive view</Link> : null} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Companies" value={String(o.companies ?? 0)} href="/companies" />
        <StatCard label="Active cases" value={String(o.active_cases ?? 0)} href="/applications" />
        <StatCard label="Overdue stages" value={String(o.overdue_stages ?? 0)} tone={Number(o.overdue_stages) > 0 ? 'bad' : 'good'} href="/process-tracker" />
        <StatCard label="My open tasks" value={String(o.my_open_tasks ?? 0)} href="/tasks" />
        <StatCard label="My overdue tasks" value={String(o.my_overdue_tasks ?? 0)} tone={Number(o.my_overdue_tasks) > 0 ? 'bad' : 'default'} href="/tasks" />
        <StatCard label="Pending approvals" value={String(o.pending_approvals ?? 0)} href="/payments?status=awaiting_approval" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <CountBars title="Cases per stage" xKey="stage" yKey="count" label="Cases" rows={(o.stages as never[]) ?? []} />
        <Card title="Upcoming next actions">
          <table className="table"><tbody>
            {((o.next_actions as { id: string; reference: string; company: string; next_action: string; date: string }[]) ?? []).map((a) => (
              <tr key={a.id}><td><Link className="link" href={`/applications/${a.id}`}>{a.reference}</Link><div className="text-xs text-slate-500">{a.company}</div></td><td>{a.next_action ?? '—'}</td><td className="whitespace-nowrap">{formatDate(a.date)}</td></tr>))}
          </tbody></table>
        </Card>
        <Card title="My tasks" actions={<Link href="/tasks" className="link text-xs">All tasks</Link>}>
          <table className="table"><tbody>
            {tasks?.map((t) => <tr key={t.id}><td><Link className="link" href={`/tasks?task=${t.id}`}>{t.title}</Link><div className="text-xs text-slate-500">{(t.companies as unknown as { name: string } | null)?.name ?? 'General'}</div></td><td><Badge status={t.priority} /></td><td className="whitespace-nowrap">{formatDate(t.due_date)}</td></tr>)}
            {!tasks?.length && <tr><td className="text-slate-500">No open tasks.</td></tr>}
          </tbody></table>
        </Card>
        <Card title="House Updates" actions={<Link href="/house-updates" className="link text-xs">All updates</Link>}>
          <ul className="space-y-2 text-sm">{news?.map((n) => <li key={n.id} className="flex justify-between gap-2"><span>{n.title}</span><Badge status={n.priority === 'normal' ? 'info' : n.priority === 'urgent' ? 'danger' : 'warning'}>{n.priority}</Badge></li>)}
            {!news?.length && <li className="text-slate-500">No announcements.</li>}</ul>
        </Card>
      </div>
    </div>
  );
}
