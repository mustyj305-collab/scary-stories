import Link from 'next/link';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Badge, TableWrap, Tabs, Card } from '@/components/ui';
import { FilterBar, ActionForm, SubmitButton } from '@/components/client-ui';
import { STAGE_STATUSES } from '@/lib/constants';
import { formatDate } from '@/lib/dates';
import { staffOptions, profileNames, companyOptions } from '@/lib/lookups';
import { cn } from '@/lib/utils';
import { moveStage } from '../applications/actions';

export const metadata = { title: 'Process Tracker' };
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function ProcessTrackerPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ perm: 'view', staff: true });
  const sp = await searchParams;
  const view = sp.tab ?? 'kanban';
  const supabase = await createClient();
  let aq = supabase.from('v_applications_basic').select('*').is('archived_at', null);
  aq = sp.status ? aq.eq('status', sp.status) : aq.eq('status', 'active');
  if (sp.company) aq = aq.eq('company_id', sp.company);
  if (sp.officer) aq = aq.eq('assigned_officer_id', sp.officer);
  if (sp.stage) aq = aq.eq('current_stage_no', Number(sp.stage));
  const [{ data: apps }, { data: defs }, staff, names, companies] = await Promise.all([
    aq.order('reference'), supabase.from('workflow_stage_definitions').select('*').order('stage_no'), staffOptions(), profileNames(), companyOptions()]);
  const ids = (apps ?? []).map((a) => a.id);
  const { data: stages } = ids.length ? await supabase.from('v_application_stages').select('application_id, stage_no, status, start_date, expected_completion_date, actual_completion_date, days_spent, is_overdue, assigned_officer_id, next_action, sla_days').in('application_id', ids) : { data: [] as Row[] };
  const stageOf = (appId: string, no: number) => stages?.find((x) => x.application_id === appId && x.stage_no === no);
  let list = (apps ?? []).map((a) => ({ ...a, cur: stageOf(a.id, a.current_stage_no) as Row | undefined }));
  if (sp.overdue === '1') list = list.filter((a) => a.cur?.is_overdue);
  if (sp.stage_status) list = list.filter((a) => a.cur?.status === sp.stage_status);
  const canMove = s.can('manage_workflow');
  const qs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== 'tab') as [string, string][]).toString();

  const Mover = ({ a }: { a: Row }) => canMove ? (
    <ActionForm action={moveStage} className="mt-2 flex gap-1">
      <input type="hidden" name="application_id" value={a.id} />
      <select name="to_stage" defaultValue={Math.min(a.current_stage_no + 1, 17)} className="input py-0.5 text-xs" aria-label="Move to stage">
        {defs?.map((d) => <option key={d.stage_no} value={d.stage_no}>{d.stage_no}. {d.name}</option>)}</select>
      <input name="reason" placeholder="Reason (if back)" className="input w-24 py-0.5 text-xs" />
      <SubmitButton variant="outline" className="btn-sm">Go</SubmitButton>
    </ActionForm>) : null;

  return (
    <div>
      <PageHeader title="Process Tracker" description={`${list.length} application(s) · 17-stage refund workflow from onboarding to closure`} />
      <Tabs base={`/process-tracker?${qs}`} active={view} tabs={[{ key: 'kanban', label: 'Kanban board' }, { key: 'table', label: 'Table view' }, { key: 'timeline', label: 'Progress timeline' }]} />
      <FilterBar>
        <input type="hidden" name="tab" value={view} />
        <select name="company" defaultValue={sp.company ?? ''} className="input w-auto"><option value="">All companies</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        <select name="officer" defaultValue={sp.officer ?? ''} className="input w-auto"><option value="">All officers</option>{staff.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
        <select name="stage" defaultValue={sp.stage ?? ''} className="input w-auto"><option value="">All stages</option>{defs?.map((d) => <option key={d.stage_no} value={d.stage_no}>{d.stage_no}. {d.name}</option>)}</select>
        <select name="stage_status" defaultValue={sp.stage_status ?? ''} className="input w-auto"><option value="">Any stage status</option>{Object.entries(STAGE_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select name="status" defaultValue={sp.status ?? ''} className="input w-auto"><option value="">Active</option><option value="on_hold">On hold</option><option value="closed">Closed</option><option value="withdrawn">Withdrawn</option></select>
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="overdue" value="1" defaultChecked={sp.overdue === '1'} /> Overdue only</label>
        <button className="btn-outline">Apply</button>
      </FilterBar>

      {view === 'kanban' && (
        <div className="flex gap-3 overflow-x-auto pb-4">
          {defs?.map((d) => {
            const col = list.filter((a) => a.current_stage_no === d.stage_no);
            return (
              <section key={d.stage_no} className="w-72 shrink-0 rounded-xl bg-slate-100 p-2 dark:bg-navy-800">
                <header className="mb-2 flex items-center justify-between px-1"><h2 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">{d.stage_no}. {d.name}</h2><Badge tone="gray">{col.length}</Badge></header>
                <div className="space-y-2">
                  {col.map((a) => (
                    <article key={a.id} className={cn('card p-3 text-sm', a.cur?.is_overdue && 'ring-2 ring-red-400')}>
                      <Link className="link font-semibold" href={`/applications/${a.id}?tab=workflow`}>{a.company_name}</Link>
                      <div className="font-mono text-xs text-slate-500">{a.reference} · {a.tax_year}</div>
                      <div className="mt-1 flex flex-wrap gap-1"><Badge status={a.cur?.status ?? 'not_started'}>{STAGE_STATUSES[(a.cur?.status ?? 'not_started') as keyof typeof STAGE_STATUSES]}</Badge>{a.cur?.is_overdue && <Badge tone="red">overdue</Badge>}</div>
                      <div className="mt-1 text-xs text-slate-500">{names.get(a.cur?.assigned_officer_id ?? a.assigned_officer_id) ?? 'Unassigned'}{a.cur?.days_spent != null && ` · ${a.cur.days_spent}d / SLA ${d.sla_days}d`}</div>
                      {a.cur?.next_action && <div className="mt-1 text-xs">Next: {a.cur.next_action}</div>}
                      <Mover a={a} />
                    </article>))}
                </div>
              </section>);
          })}
        </div>)}

      {view === 'table' && (
        <TableWrap><table className="table">
          <thead><tr><th>Application</th><th>Company</th><th>Stage</th><th>Stage status</th><th>Officer</th><th>Started</th><th>Expected</th><th className="num">Days</th><th>Next action</th>{canMove && <th>Move</th>}</tr></thead>
          <tbody>{list.map((a) => (
            <tr key={a.id} className={a.cur?.is_overdue ? 'bg-red-50/60 dark:bg-red-500/5' : ''}>
              <td><Link className="link font-mono text-xs" href={`/applications/${a.id}?tab=workflow`}>{a.reference}</Link></td><td>{a.company_name}</td>
              <td className="text-sm">{a.current_stage_no}. {a.current_stage_name}</td><td><Badge status={a.cur?.status} />{a.cur?.is_overdue && <Badge tone="red" className="ml-1">overdue</Badge>}</td>
              <td className="text-xs">{names.get(a.cur?.assigned_officer_id ?? a.assigned_officer_id) ?? '—'}</td><td className="text-xs">{formatDate(a.cur?.start_date)}</td><td className="text-xs">{formatDate(a.cur?.expected_completion_date)}</td>
              <td className="num">{a.cur?.days_spent ?? '—'}</td><td className="max-w-[14rem] text-xs">{a.cur?.next_action ?? a.expected_next_action}</td>
              {canMove && <td><Mover a={a} /></td>}</tr>))}
            {!list.length && <tr><td colSpan={10} className="text-slate-500">No applications.</td></tr>}</tbody>
        </table></TableWrap>)}

      {view === 'timeline' && (
        <div className="space-y-3">
          {list.map((a) => (
            <Card key={a.id}>
              <div className="mb-2 flex flex-wrap items-baseline gap-2"><Link className="link font-semibold" href={`/applications/${a.id}?tab=workflow`}>{a.company_name}</Link><span className="font-mono text-xs text-slate-500">{a.reference}</span>
                <span className="ml-auto text-xs text-slate-500">Stage {a.current_stage_no} of 17 · {Math.round(((stages ?? []).filter((x) => x.application_id === a.id && ['completed', 'skipped'].includes(x.status)).length / 17) * 100)}% complete</span></div>
              <ol className="grid grid-cols-17 gap-0.5" style={{ gridTemplateColumns: 'repeat(17, minmax(0, 1fr))' }}>
                {defs?.map((d) => { const st = stageOf(a.id, d.stage_no); return (
                  <li key={d.stage_no} title={`${d.stage_no}. ${d.name} — ${STAGE_STATUSES[(st?.status ?? 'not_started') as keyof typeof STAGE_STATUSES]}${st?.start_date ? ` · from ${formatDate(st.start_date)}` : ''}${st?.actual_completion_date ? ` to ${formatDate(st.actual_completion_date)}` : ''}`}
                    className={cn('h-3 rounded-sm', st?.status === 'completed' ? 'bg-emerald' : st?.status === 'skipped' ? 'bg-slate-300 dark:bg-navy-600' : d.stage_no === a.current_stage_no ? (st?.is_overdue ? 'bg-red-500' : 'bg-amber-400') : 'bg-slate-200 dark:bg-navy-700')} />); })}
              </ol>
              <div className="mt-1 flex justify-between text-[10px] text-slate-500"><span>Onboarding</span><span>{a.current_stage_name}</span><span>Closure</span></div>
            </Card>))}
          <p className="flex flex-wrap gap-3 text-xs text-slate-500"><span><span className="mr-1 inline-block h-2 w-3 rounded-sm bg-emerald" />Completed</span><span><span className="mr-1 inline-block h-2 w-3 rounded-sm bg-amber-400" />Current</span><span><span className="mr-1 inline-block h-2 w-3 rounded-sm bg-red-500" />Current – overdue</span><span><span className="mr-1 inline-block h-2 w-3 rounded-sm bg-slate-300" />Skipped</span><span><span className="mr-1 inline-block h-2 w-3 rounded-sm bg-slate-200" />Not reached</span></p>
        </div>)}
    </div>
  );
}
