import Link from 'next/link';
import { AlarmClock, Plus, Trash2 } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { formatDate, formatDateTime, todayLagos } from '@/lib/dates';
import { staffOptions, companyOptions, profileNames } from '@/lib/lookups';
import { PageHeader, Card, Badge, TableWrap, Tabs, EmptyState, Field } from '@/components/ui';
import { Modal, ActionForm, SubmitButton, ActionButton, FilterBar } from '@/components/client-ui';
import { LiveRefresh } from '@/components/live-refresh';
import { TaskQuickForm } from '@/components/forms/task-form';
import { updateTaskStatus, addTaskComment, createReminder, deleteReminder } from './actions';

export const metadata = { title: 'Tasks & Reminders' };

const STATUSES = [['todo', 'To do'], ['in_progress', 'In progress'], ['blocked', 'Blocked'], ['done', 'Done'], ['cancelled', 'Cancelled']] as const;
const PRIORITY_TONE = { low: 'gray', medium: 'blue', high: 'amber', urgent: 'red' } as const;
const addDays = (d: string, n: number) => new Date(new Date(`${d}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);

type Task = {
  id: string; title: string; description: string | null; company_id: string | null; application_id: string | null; assigned_to: string | null;
  created_by: string | null; priority: keyof typeof PRIORITY_TONE; start_date: string | null; due_date: string | null; reminder_at: string | null;
  status: string; recurrence: string; supporting_document_ids: string[]; completion_evidence_document_id: string | null; completed_at: string | null;
  escalated_at: string | null; created_at: string; companies: { name: string } | null; refund_applications: { reference: string } | null;
};

export default async function TasksPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ staff: true });
  const sp = await searchParams;
  const tab = sp.tab ?? 'mine';
  const today = todayLagos();
  const supabase = await createClient();

  let q = supabase.from('tasks').select('*, companies(name), refund_applications(reference)').limit(500);
  const open = ['todo', 'in_progress', 'blocked'];
  if (tab === 'mine') q = q.eq('assigned_to', s.userId).in('status', open);
  if (tab === 'today') q = q.in('status', open).or(`due_date.eq.${today},start_date.eq.${today}`);
  if (tab === 'upcoming') q = q.in('status', open).gt('due_date', today).lte('due_date', addDays(today, 14));
  if (tab === 'overdue') q = q.in('status', open).lt('due_date', today);
  if (tab === 'created') q = q.eq('created_by', s.userId);
  if (tab === 'done') q = q.in('status', ['done', 'cancelled']);
  if (sp.status) q = q.eq('status', sp.status);
  if (sp.priority) q = q.eq('priority', sp.priority);
  if (sp.company) q = q.eq('company_id', sp.company);
  if (sp.assignee) q = q.eq('assigned_to', sp.assignee);
  if (sp.q) q = q.ilike('title', `%${sp.q.replace(/[%,()]/g, '')}%`);
  q = tab === 'done' ? q.order('completed_at', { ascending: false, nullsFirst: false }) : q.order('due_date', { ascending: true, nullsFirst: false });

  const [{ data }, staff, companies, names, { data: reminders }] = await Promise.all([
    q, staffOptions(), companyOptions(), profileNames(),
    supabase.from('reminders').select('*').eq('user_id', s.userId).eq('is_active', true).order('remind_at'),
  ]);
  const rank = { urgent: 0, high: 1, medium: 2, low: 3 };
  const tasks = ((data ?? []) as unknown as Task[]).sort((a, b) =>
    tab === 'done' ? 0 : (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || rank[a.priority] - rank[b.priority]);

  // selected task detail
  let detail: { task: Task; comments: { id: string; body: string; author_id: string; created_at: string }[]; docs: { id: string; name: string }[] } | null = null;
  if (sp.task) {
    const { data: t } = await supabase.from('tasks').select('*, companies(name), refund_applications(reference)').eq('id', sp.task).maybeSingle();
    if (t) {
      const task = t as unknown as Task;
      const ids = [...task.supporting_document_ids, ...(task.completion_evidence_document_id ? [task.completion_evidence_document_id] : [])];
      const [{ data: comments }, { data: docs }] = await Promise.all([
        supabase.from('task_comments').select('*').eq('task_id', task.id).order('created_at'),
        ids.length ? supabase.from('documents').select('id, name').in('id', ids) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
      ]);
      detail = { task, comments: comments ?? [], docs: docs ?? [] };
    }
  }
  const base = (extra: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...extra })) if (v) u.set(k, v);
    return `/tasks?${u}`;
  };
  const overdue = (t: Task) => !!t.due_date && t.due_date < today && open.includes(t.status);

  return (
    <div>
      <LiveRefresh tables={['tasks', 'task_comments']} channel="tasks" />
      <PageHeader title="Tasks & Reminders" description="Company and operational tasks, follow-ups and personal reminders. Overdue tasks notify the assignee and escalate to management automatically."
        actions={<>
          <Link href="/calendar" className="btn-outline">Calendar</Link>
          <Modal triggerClassName="btn-outline" trigger={<><AlarmClock className="h-4 w-4" /> Reminder</>} title="New reminder"><ReminderForm companies={companies} /></Modal>
          {s.can('create') && <Modal wide trigger={<><Plus className="h-4 w-4" /> New task</>} title="New task"><TaskQuickForm staff={staff} companies={companies} /></Modal>}
        </>} />
      <Tabs base="/tasks" active={tab} tabs={[
        { key: 'mine', label: 'My open tasks' }, { key: 'today', label: "Today's activities" }, { key: 'upcoming', label: 'Upcoming (14 days)' },
        { key: 'overdue', label: 'Overdue' }, { key: 'created', label: 'Created by me' }, { key: 'all', label: 'All', hidden: !s.can('view') },
        { key: 'done', label: 'Completed' }, { key: 'reminders', label: `My reminders (${reminders?.length ?? 0})` },
      ]} />

      {tab === 'reminders' ? (
        <Card pad={false}>
          <TableWrap><table className="table">
            <thead><tr><th>When</th><th>Reminder</th><th>Repeats</th><th>Linked</th><th /></tr></thead>
            <tbody>{(reminders ?? []).map((r) => (
              <tr key={r.id}><td className="whitespace-nowrap">{formatDateTime(r.remind_at)}{new Date(r.remind_at) < new Date() && r.recurrence === 'none' && <Badge tone="amber" className="ml-1">due</Badge>}</td>
                <td><div className="font-medium">{r.title}</div>{r.note && <div className="text-xs text-slate-500">{r.note}</div>}</td>
                <td>{r.recurrence === 'none' ? 'Once' : r.recurrence}</td>
                <td className="text-xs">{r.task_id && <Link className="link" href={`/tasks?task=${r.task_id}`}>Task</Link>} {r.company_id && <Link className="link" href={`/companies/${r.company_id}`}>Company</Link>}</td>
                <td className="text-right"><ActionButton action={deleteReminder} fields={{ id: r.id }} confirm="Delete this reminder?"><Trash2 className="h-3.5 w-3.5" /> Delete</ActionButton></td></tr>))}
              {!reminders?.length && <tr><td colSpan={5} className="text-slate-500">No active reminders.</td></tr>}</tbody>
          </table></TableWrap>
        </Card>
      ) : (<>
        <FilterBar>
          <input type="hidden" name="tab" value={tab} />
          <input name="q" defaultValue={sp.q} placeholder="Search tasks…" className="input w-56" />
          <select name="status" defaultValue={sp.status ?? ''} className="input w-auto"><option value="">Any status</option>{STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <select name="priority" defaultValue={sp.priority ?? ''} className="input w-auto"><option value="">Any priority</option>{['urgent', 'high', 'medium', 'low'].map((p) => <option key={p}>{p}</option>)}</select>
          <select name="company" defaultValue={sp.company ?? ''} className="input w-auto max-w-56"><option value="">All companies</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
          {tab !== 'mine' && <select name="assignee" defaultValue={sp.assignee ?? ''} className="input w-auto"><option value="">Anyone</option>{staff.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>}
          <button className="btn-outline">Apply</button>
        </FilterBar>
        {!tasks.length ? <EmptyState title="Nothing here">No tasks match this view.</EmptyState> : (
          <TableWrap><table className="table">
            <thead><tr><th>Task</th><th>Company / case</th><th>Assigned to</th><th>Priority</th><th>Due</th><th>Status</th><th className="no-print">Update</th></tr></thead>
            <tbody>{tasks.map((t) => (
              <tr key={t.id} className={sp.task === t.id ? 'bg-emerald/5' : undefined}>
                <td><Link className="link font-medium" href={base({ task: t.id })} scroll={false}>{t.title}</Link>
                  {t.recurrence !== 'none' && <Badge tone="gray" className="ml-1">{t.recurrence}</Badge>}
                  {t.escalated_at && <Badge tone="red" className="ml-1">escalated</Badge>}</td>
                <td className="text-xs">{t.company_id ? <Link className="link" href={`/companies/${t.company_id}`}>{t.companies?.name}</Link> : 'General'}
                  {t.application_id && <> · <Link className="link" href={`/applications/${t.application_id}`}>{t.refund_applications?.reference}</Link></>}</td>
                <td>{names.get(t.assigned_to ?? '') ?? '—'}</td>
                <td><Badge tone={PRIORITY_TONE[t.priority]}>{t.priority}</Badge></td>
                <td className={overdue(t) ? 'font-medium text-danger' : ''}>{formatDate(t.due_date)}{overdue(t) && ' · overdue'}</td>
                <td><Badge status={t.status}>{t.status.replace('_', ' ')}</Badge></td>
                <td className="no-print"><StatusButtons t={t} /></td>
              </tr>))}</tbody>
          </table></TableWrap>)}
      </>)}

      {detail && <TaskDetail d={detail} names={names} staff={staff} close={base({ task: undefined })} canEditAll={s.can('edit')} />}
    </div>
  );
}

function StatusButtons({ t }: { t: Task }) {
  const next: [string, string][] = t.status === 'todo' ? [['in_progress', 'Start']] : t.status === 'in_progress' ? [['done', 'Complete'], ['blocked', 'Blocked']]
    : t.status === 'blocked' ? [['in_progress', 'Resume']] : t.status === 'done' || t.status === 'cancelled' ? [['todo', 'Reopen']] : [];
  return <div className="flex gap-1">{next.map(([st, l]) => <ActionButton key={st} action={updateTaskStatus} fields={{ id: t.id, status: st }}>{l}</ActionButton>)}</div>;
}

function ReminderForm({ companies, taskId }: { companies?: { id: string; label: string }[]; taskId?: string }) {
  return (
    <ActionForm action={createReminder} resetOnSuccess className="grid gap-3 sm:grid-cols-2">
      {taskId && <input type="hidden" name="task_id" value={taskId} />}
      <Field label="Title" name="title" required className="sm:col-span-2"><input id="title" name="title" required className="input" /></Field>
      <Field label="Note" name="note" className="sm:col-span-2"><textarea id="note" name="note" rows={2} className="input" /></Field>
      <Field label="Remind at (Lagos time)" name="remind_at" required><input id="remind_at" name="remind_at" type="datetime-local" required className="input" /></Field>
      <Field label="Repeats" name="recurrence"><select id="recurrence" name="recurrence" className="input"><option value="none">Once (follow-up)</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></Field>
      {companies && <Field label="Company" name="company_id" className="sm:col-span-2"><select id="company_id" name="company_id" className="input"><option value="">—</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>}
      <p className="text-xs text-slate-500 sm:col-span-2">Delivered as an in-app notification, by email and as a browser notification when enabled.</p>
      <div className="sm:col-span-2"><SubmitButton>Set reminder</SubmitButton></div>
    </ActionForm>
  );
}

function TaskDetail({ d, names, staff, close, canEditAll }: {
  d: { task: Task; comments: { id: string; body: string; author_id: string; created_at: string }[]; docs: { id: string; name: string }[] };
  names: Map<string, string>; staff: { id: string; label: string }[]; close: string; canEditAll: boolean;
}) {
  const t = d.task;
  const doc = (id: string) => d.docs.find((x) => x.id === id);
  return (
    <section className="card mt-6 p-5" aria-label="Task detail">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{t.title}</h2>
          <p className="text-xs text-slate-500">Created by {names.get(t.created_by ?? '') ?? '—'} on {formatDateTime(t.created_at)}
            {t.completed_at && ` · completed ${formatDateTime(t.completed_at)}`}</p>
        </div>
        <Link href={close} scroll={false} className="btn-outline btn-sm">Close</Link>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          {t.description && <p className="whitespace-pre-wrap text-sm">{t.description}</p>}
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-slate-500">Status</dt><dd><Badge status={t.status}>{t.status.replace('_', ' ')}</Badge></dd>
            <dt className="text-slate-500">Priority</dt><dd><Badge tone={PRIORITY_TONE[t.priority]}>{t.priority}</Badge></dd>
            <dt className="text-slate-500">Assigned to</dt><dd>{names.get(t.assigned_to ?? '') ?? '—'}</dd>
            <dt className="text-slate-500">Start / due</dt><dd>{formatDate(t.start_date)} → {formatDate(t.due_date)}</dd>
            <dt className="text-slate-500">Reminder</dt><dd>{formatDateTime(t.reminder_at)}</dd>
            <dt className="text-slate-500">Repeats</dt><dd>{t.recurrence}</dd>
          </dl>
          <div>
            <h3 className="mb-1 text-sm font-semibold">Supporting documents</h3>
            {t.supporting_document_ids.length ? <ul className="text-sm">{t.supporting_document_ids.map((id) => <li key={id}><a className="link" href={`/api/documents/${id}/download`}>{doc(id)?.name ?? 'Restricted document'}</a></li>)}</ul> : <p className="text-sm text-slate-500">None.</p>}
            <h3 className="mb-1 mt-3 text-sm font-semibold">Completion evidence</h3>
            {t.completion_evidence_document_id ? <a className="link text-sm" href={`/api/documents/${t.completion_evidence_document_id}/download`}>{doc(t.completion_evidence_document_id)?.name ?? 'Restricted document'}</a> : <p className="text-sm text-slate-500">Not provided.</p>}
          </div>
          <ActionForm action={updateTaskStatus} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-2 dark:border-navy-600">
            <input type="hidden" name="id" value={t.id} />
            <Field label="Status" name="status"><select id="status" name="status" defaultValue={t.status} className="input">{STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="Due date" name="due_date"><input id="due_date" name="due_date" type="date" defaultValue={t.due_date ?? ''} className="input" /></Field>
            {canEditAll && <Field label="Reassign" name="assigned_to"><select id="assigned_to" name="assigned_to" defaultValue="" className="input"><option value="">— keep —</option>{staff.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>}
            <Field label="Completion evidence" name="evidence"><input id="evidence" name="evidence" type="file" className="input" /></Field>
            <div className="sm:col-span-2"><SubmitButton>Update task</SubmitButton></div>
          </ActionForm>
          <details><summary className="cursor-pointer text-sm font-medium text-emerald">Add a follow-up reminder for this task</summary><div className="mt-3"><ReminderForm taskId={t.id} /></div></details>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Comments ({d.comments.length})</h3>
          <ol className="mb-3 space-y-2">{d.comments.map((c) => (
            <li key={c.id} className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-navy-700"><div className="mb-1 text-xs text-slate-500">{names.get(c.author_id) ?? '—'} · {formatDateTime(c.created_at)}</div><p className="whitespace-pre-wrap">{c.body}</p></li>))}
          </ol>
          <ActionForm action={addTaskComment} resetOnSuccess className="space-y-2">
            <input type="hidden" name="task_id" value={t.id} />
            <textarea name="body" required rows={3} className="input" placeholder="Write a comment…" aria-label="Comment" />
            <SubmitButton>Comment</SubmitButton>
          </ActionForm>
        </div>
      </div>
    </section>
  );
}
