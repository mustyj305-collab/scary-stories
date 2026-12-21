import { Megaphone, Pin, Plus } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { formatDateTime } from '@/lib/dates';
import { profileNames } from '@/lib/lookups';
import { PageHeader, Badge, EmptyState, Tabs } from '@/components/ui';
import { Modal, ActionForm, SubmitButton, ActionButton } from '@/components/client-ui';
import { LiveRefresh } from '@/components/live-refresh';
import { AnnouncementFields, type AnnouncementRow } from './announcement-fields';
import { saveAnnouncement, togglePinAnnouncement, withdrawAnnouncement } from './actions';
import { MarkRead } from './mark-read';

export const metadata = { title: 'House Updates' };

export default async function HouseUpdatesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ staff: true });
  const sp = await searchParams;
  const canManage = s.can('approve');
  const tab = canManage && sp.tab === 'all' ? 'all' : 'current';
  const supabase = await createClient();
  const now = new Date().toISOString();
  let q = supabase.from('announcements').select('*').order('is_pinned', { ascending: false }).order('published_at', { ascending: false }).limit(200);
  if (tab === 'current') q = q.lte('published_at', now).or(`expires_at.is.null,expires_at.gt.${now}`);
  if (sp.q) q = q.or(`title.ilike.%${sp.q.replace(/[%,()]/g, '')}%,body.ilike.%${sp.q.replace(/[%,()]/g, '')}%`);
  const [{ data }, { data: reads }, { data: roles }, names] = await Promise.all([
    q,
    supabase.from('announcement_reads').select('announcement_id').eq('user_id', s.userId),
    supabase.from('roles').select('key, name').eq('user_type', 'staff').order('name'),
    profileNames(),
  ]);
  const rows = (data ?? []) as AnnouncementRow[];
  const readSet = new Set((reads ?? []).map((r) => r.announcement_id));
  const unread = rows.filter((a) => !readSet.has(a.id) && a.published_at <= now).map((a) => a.id);

  // read counts for managers
  const readCounts = new Map<string, number>();
  if (canManage && rows.length) {
    const { data: all } = await supabase.from('announcement_reads').select('announcement_id').in('announcement_id', rows.map((r) => r.id));
    for (const r of all ?? []) readCounts.set(r.announcement_id, (readCounts.get(r.announcement_id) ?? 0) + 1);
  }
  const roleName = new Map((roles ?? []).map((r) => [r.key, r.name]));

  return (
    <div>
      <LiveRefresh tables={['announcements']} channel="house-updates" />
      <MarkRead ids={unread} />
      <PageHeader title="House Updates" description="Announcements from management to authorised members."
        actions={canManage && <Modal wide trigger={<><Plus className="h-4 w-4" /> New update</>} title="Publish a House Update">
          <ActionForm action={saveAnnouncement} resetOnSuccess className="space-y-3"><AnnouncementFields roles={roles ?? []} /><SubmitButton>Publish</SubmitButton></ActionForm>
        </Modal>} />
      {canManage && <Tabs base="/house-updates" active={tab} tabs={[{ key: 'current', label: 'Current' }, { key: 'all', label: 'All, incl. scheduled & expired' }]} />}
      <form className="no-print mb-4 flex gap-2"><input type="hidden" name="tab" value={tab} /><input name="q" defaultValue={sp.q} placeholder="Search updates…" className="input w-64" /><button className="btn-outline">Search</button></form>
      {!rows.length && <EmptyState title="No House Updates">{canManage ? 'Publish the first update for the team.' : 'Management has not published any updates yet.'}</EmptyState>}
      <div className="space-y-3">
        {rows.map((a) => {
          const scheduled = a.published_at > now; const expired = !!a.expires_at && a.expires_at <= now;
          return (
            <article key={a.id} className={`card p-5 ${a.priority === 'urgent' ? 'border-l-4 border-l-danger' : a.priority === 'important' ? 'border-l-4 border-l-amber' : ''}`}>
              <header className="mb-2 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    {a.is_pinned ? <Pin className="h-4 w-4 text-emerald" aria-label="Pinned" /> : <Megaphone className="h-4 w-4 text-slate-400" aria-hidden />}
                    {a.title}
                    {!readSet.has(a.id) && !scheduled && <Badge tone="green">new</Badge>}
                  </h2>
                  <p className="text-xs text-slate-500">{names.get(a.author_id ?? '') ?? 'Management'} · {formatDateTime(a.published_at)}
                    {a.expires_at && ` · expires ${formatDateTime(a.expires_at)}`}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {a.priority !== 'normal' && <Badge tone={a.priority === 'urgent' ? 'red' : 'amber'}>{a.priority}</Badge>}
                  {scheduled && <Badge tone="blue">scheduled</Badge>}
                  {expired && <Badge tone="gray">expired</Badge>}
                  {a.audience_roles?.length ? <Badge tone="purple">{a.audience_roles.map((k) => roleName.get(k) ?? k).join(', ')}</Badge> : <Badge tone="gray">All staff</Badge>}
                </div>
              </header>
              <div className="whitespace-pre-wrap text-sm leading-relaxed">{a.body}</div>
              {canManage && (
                <footer className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-navy-600">
                  <span>Read by {readCounts.get(a.id) ?? 0}</span>
                  <span className="flex-1" />
                  <ActionButton action={togglePinAnnouncement} fields={{ id: a.id, pin: a.is_pinned ? '0' : '1' }}>{a.is_pinned ? 'Unpin' : 'Pin'}</ActionButton>
                  <Modal wide triggerClassName="btn-outline btn-sm" trigger="Edit" title="Edit House Update">
                    <ActionForm action={saveAnnouncement} className="space-y-3"><AnnouncementFields a={a} roles={roles ?? []} /><SubmitButton>Save</SubmitButton></ActionForm>
                  </Modal>
                  {!expired && <ActionButton action={withdrawAnnouncement} fields={{ id: a.id }} confirm="Withdraw this update now? It stays in the history.">Withdraw</ActionButton>}
                </footer>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
