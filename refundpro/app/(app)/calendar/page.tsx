import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { formatDate, formatDateTime, todayLagos } from '@/lib/dates';
import { PageHeader, Badge } from '@/components/ui';
import { FilterBar } from '@/components/client-ui';
import { cn } from '@/lib/utils';

export const metadata = { title: 'Calendar' };

type Kind = 'task' | 'reminder' | 'stage' | 'action' | 'document';
interface Item { date: string; kind: Kind; title: string; href: string; sub?: string; urgent?: boolean; done?: boolean }

const KIND: Record<Kind, { label: string; dot: string }> = {
  task: { label: 'Task due', dot: 'bg-[var(--s1)]' },
  reminder: { label: 'Reminder', dot: 'bg-[var(--s2)]' },
  stage: { label: 'Stage expected completion', dot: 'bg-[var(--s3)]' },
  action: { label: 'Next action', dot: 'bg-[var(--s4)]' },
  document: { label: 'Document expiry', dot: 'bg-[var(--s5)]' },
};
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const lagosDay = (ts: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date(ts));

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ staff: true });
  const sp = await searchParams;
  const today = todayLagos();
  const [y, m] = (/^\d{4}-\d{2}$/.test(sp.month ?? '') ? sp.month! : today.slice(0, 7)).split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(y, m, 0));
  const gridStart = new Date(first); gridStart.setUTCDate(1 - ((first.getUTCDay() + 6) % 7));
  const gridEnd = new Date(last); gridEnd.setUTCDate(last.getUTCDate() + (6 - ((last.getUTCDay() + 6) % 7)));
  const from = iso(gridStart), to = iso(gridEnd);
  const mine = sp.scope !== 'all' || !s.can('view');
  const show = new Set((sp.kinds ?? 'task,reminder,stage,action,document').split(','));

  const supabase = await createClient();
  let tq = supabase.from('tasks').select('id, title, due_date, priority, status, companies(name)').gte('due_date', from).lte('due_date', to).neq('status', 'cancelled');
  if (mine) tq = tq.eq('assigned_to', s.userId);
  let stq = supabase.from('v_application_stages').select('id, application_id, stage_no, stage_name, expected_completion_date, reminder_date, status, application_reference, company_name, is_overdue, assigned_officer_id')
    .gte('expected_completion_date', from).lte('expected_completion_date', to).not('status', 'in', '(completed,skipped)');
  if (mine) stq = stq.eq('assigned_officer_id', s.userId);
  let aq = supabase.from('refund_applications').select('id, reference, expected_next_action, next_action_date, assigned_officer_id, companies(name)').gte('next_action_date', from).lte('next_action_date', to).eq('status', 'active');
  if (mine) aq = aq.eq('assigned_officer_id', s.userId);
  const [{ data: tasks }, { data: reminders }, { data: stages }, { data: actions }, { data: docs }] = await Promise.all([
    show.has('task') ? tq : Promise.resolve({ data: [] }),
    show.has('reminder') ? supabase.from('reminders').select('id, title, remind_at, task_id').eq('user_id', s.userId).eq('is_active', true)
      .gte('remind_at', `${from}T00:00:00+01:00`).lte('remind_at', `${to}T23:59:59+01:00`) : Promise.resolve({ data: [] }),
    show.has('stage') ? stq : Promise.resolve({ data: [] }),
    show.has('action') ? aq : Promise.resolve({ data: [] }),
    show.has('document') && s.can('view') ? supabase.from('documents').select('id, name, expires_on').is('deleted_at', null).gte('expires_on', from).lte('expires_on', to) : Promise.resolve({ data: [] }),
  ]);

  const items: Item[] = [];
  const one = <T,>(v: T | T[] | null | undefined): T | undefined => (Array.isArray(v) ? v[0] : v ?? undefined);
  for (const t of (tasks ?? []) as { id: string; title: string; due_date: string; priority: string; status: string; companies: { name: string } | { name: string }[] | null }[])
    items.push({ date: t.due_date, kind: 'task', title: t.title, href: `/tasks?tab=all&task=${t.id}`, sub: one(t.companies)?.name, urgent: t.priority === 'urgent' || (t.due_date < today && t.status !== 'done'), done: t.status === 'done' });
  for (const r of (reminders ?? []) as { id: string; title: string; remind_at: string; task_id: string | null }[])
    items.push({ date: lagosDay(r.remind_at), kind: 'reminder', title: r.title, href: r.task_id ? `/tasks?task=${r.task_id}` : '/tasks?tab=reminders', sub: formatDateTime(r.remind_at).slice(11) });
  for (const st of (stages ?? []) as { application_id: string; stage_no: number; stage_name: string; expected_completion_date: string; application_reference: string; company_name: string; is_overdue: boolean }[])
    items.push({ date: st.expected_completion_date, kind: 'stage', title: `${st.application_reference} · Stage ${st.stage_no}`, href: `/applications/${st.application_id}?tab=workflow`, sub: `${st.company_name} — ${st.stage_name}`, urgent: st.is_overdue });
  for (const a of (actions ?? []) as { id: string; reference: string; expected_next_action: string | null; next_action_date: string; companies: { name: string } | { name: string }[] | null }[])
    items.push({ date: a.next_action_date, kind: 'action', title: `${a.reference}: ${a.expected_next_action ?? 'Next action'}`, href: `/applications/${a.id}`, sub: one(a.companies)?.name });
  for (const d of (docs ?? []) as { id: string; name: string; expires_on: string }[])
    items.push({ date: d.expires_on, kind: 'document', title: d.name, href: `/documents?doc=${d.id}`, urgent: d.expires_on <= today });
  const byDay = new Map<string, Item[]>();
  for (const it of items) { const l = byDay.get(it.date) ?? []; l.push(it); byDay.set(it.date, l); }

  const days: string[] = [];
  for (let d = new Date(gridStart); d <= gridEnd; d.setUTCDate(d.getUTCDate() + 1)) days.push(iso(d));
  const monthKey = (dy: number, dm: number) => { const d = new Date(Date.UTC(dy, dm - 1, 1)); return iso(d).slice(0, 7); };
  const qs = (month: string) => { const u = new URLSearchParams(); u.set('month', month); if (sp.scope) u.set('scope', sp.scope); if (sp.kinds) u.set('kinds', sp.kinds); return `/calendar?${u}`; };
  const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);
  const agenda = days.filter((d) => d >= today).flatMap((d) => (byDay.get(d) ?? []).map((it) => ({ ...it, d }))).slice(0, 25);

  return (
    <div>
      <PageHeader title="Calendar" description="Task deadlines, reminders, workflow stage targets, next actions and document expiries." actions={<Link href="/tasks" className="btn-outline">Tasks & Reminders</Link>} />
      <FilterBar>
        <input type="hidden" name="month" value={`${y}-${String(m).padStart(2, '0')}`} />
        <select name="scope" defaultValue={mine ? 'mine' : 'all'} className="input w-auto"><option value="mine">My items</option>{s.can('view') && <option value="all">Everything I can see</option>}</select>
        <select name="kinds" defaultValue={sp.kinds ?? ''} className="input w-auto">
          <option value="">All item types</option>{(Object.keys(KIND) as Kind[]).map((k) => <option key={k} value={k}>{KIND[k].label}</option>)}
        </select>
      </FilterBar>
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <section className="card p-4" aria-label={`Calendar for ${monthName}`}>
          <div className="mb-3 flex items-center justify-between">
            <Link href={qs(monthKey(y, m - 1))} className="btn-outline btn-sm" aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></Link>
            <h2 className="font-semibold">{monthName} <Link href={qs(today.slice(0, 7))} className="link ml-2 text-xs font-normal">Today</Link></h2>
            <Link href={qs(monthKey(y, m + 1))} className="btn-outline btn-sm" aria-label="Next month"><ChevronRight className="h-4 w-4" /></Link>
          </div>
          <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 text-xs dark:border-navy-600 dark:bg-navy-600">
            {WEEKDAYS.map((w) => <div key={w} className="bg-slate-50 px-2 py-1 font-medium text-slate-500 dark:bg-navy-800">{w}</div>)}
            {days.map((d) => {
              const list = byDay.get(d) ?? [];
              return (
                <div key={d} className={cn('min-h-24 bg-white p-1.5 dark:bg-navy-800', d.slice(0, 7) !== `${y}-${String(m).padStart(2, '0')}` && 'opacity-50')}>
                  <div className={cn('mb-1 inline-flex h-6 w-6 items-center justify-center rounded-full', d === today && 'bg-emerald font-semibold text-white')}>{Number(d.slice(8))}</div>
                  <ul className="space-y-0.5">
                    {list.slice(0, 4).map((it, i) => (
                      <li key={i}><Link href={it.href} title={`${KIND[it.kind].label}: ${it.title}${it.sub ? ` — ${it.sub}` : ''}`}
                        className={cn('flex items-center gap-1 truncate rounded px-1 hover:bg-slate-100 dark:hover:bg-navy-700', it.urgent && 'font-medium text-danger', it.done && 'line-through opacity-60')}>
                        <span className={cn('h-2 w-2 shrink-0 rounded-full', KIND[it.kind].dot)} aria-hidden /><span className="truncate">{it.title}</span></Link></li>))}
                    {list.length > 4 && <li className="px-1 text-slate-500">+{list.length - 4} more</li>}
                  </ul>
                </div>
              );
            })}
          </div>
          <ul className="mt-3 flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-300">
            {(Object.keys(KIND) as Kind[]).map((k) => <li key={k} className="flex items-center gap-1.5"><span className={cn('h-2.5 w-2.5 rounded-full', KIND[k].dot)} aria-hidden />{KIND[k].label}</li>)}
            <li className="flex items-center gap-1.5 text-danger">Red text = overdue / urgent</li>
          </ul>
        </section>
        <aside className="card p-4">
          <h2 className="mb-3 font-semibold">Upcoming</h2>
          {!agenda.length && <p className="text-sm text-slate-500">Nothing scheduled from today in this view.</p>}
          <ol className="space-y-2">{agenda.map((it, i) => (
            <li key={i} className="text-sm"><Link href={it.href} className="block rounded-lg p-2 hover:bg-slate-50 dark:hover:bg-navy-700">
              <div className="flex items-center gap-2 text-xs text-slate-500"><span className={cn('h-2 w-2 rounded-full', KIND[it.kind].dot)} aria-hidden />{formatDate(it.d)} · {KIND[it.kind].label}{it.urgent && <Badge tone="red">attention</Badge>}</div>
              <div className="font-medium">{it.title}</div>{it.sub && <div className="text-xs text-slate-500">{it.sub}</div>}</Link></li>))}
          </ol>
        </aside>
      </div>
    </div>
  );
}
