import Link from 'next/link';
import { Hash, Lock, Building2, User, Users, Search } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Card, Badge, Field } from '@/components/ui';
import { ActionForm, ActionButton, Modal, SubmitButton, FilterBar } from '@/components/client-ui';
import { formatDateTime } from '@/lib/dates';
import { staffOptions, profileNames } from '@/lib/lookups';
import { LiveRefresh } from '@/components/live-refresh';
import { createRoom, startDirect, joinRoom } from './actions';

export const metadata = { title: 'Team Chat' };
const ICON: Record<string, typeof Hash> = { general: Hash, department: Users, management: Lock, private_group: Lock, company: Building2, direct: User };

export default async function ChatPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ staff: true });
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: rooms }, { data: mem }, staff, names] = await Promise.all([
    supabase.from('chat_rooms').select('id, name, room_type, is_private, description, company_id').is('archived_at', null).order('name'),
    supabase.from('chat_room_members').select('room_id, last_read_at').eq('user_id', s.userId),
    staffOptions(), profileNames(),
  ]);
  const member = new Map((mem ?? []).map((m) => [m.room_id, m.last_read_at as string | null]));
  const unread = new Map<string, number>();
  await Promise.all((rooms ?? []).filter((r) => member.has(r.id)).map(async (r) => {
    let q = supabase.from('messages').select('id', { count: 'exact', head: true }).eq('room_id', r.id).neq('sender_id', s.userId).is('deleted_at', null);
    const lr = member.get(r.id); if (lr) q = q.gt('created_at', lr);
    const { count } = await q; unread.set(r.id, count ?? 0);
  }));
  const results = sp.q ? (await supabase.from('messages').select('id, room_id, body, sender_id, created_at').ilike('body', `%${sp.q.replace(/[%,()]/g, '')}%`).is('deleted_at', null).order('created_at', { ascending: false }).limit(50)).data : null;
  const groups: [string, string[]][] = [['Channels', ['general', 'department', 'management']], ['Company discussions', ['company']], ['Private groups', ['private_group']], ['Direct messages', ['direct']]];

  return (
    <div>
      <LiveRefresh tables={['messages']} channel="chat-index" />
      <PageHeader title="Team Chat" description="General chat, department and management channels, company discussion rooms, private groups and direct messages."
        actions={<>
          <Modal trigger="New direct message" triggerClassName="btn-outline" title="Direct message">
            <ActionForm action={startDirect} className="space-y-3"><Field label="Colleague"><select name="user_id" className="input">{staff.filter((u) => u.id !== s.userId).map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</select></Field><SubmitButton>Open conversation</SubmitButton></ActionForm></Modal>
          {s.can('manage_users') && <Modal trigger="Create room" triggerClassName="btn-primary" title="Create room / private group" wide>
            <ActionForm action={createRoom} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Name" required><input name="name" required className="input" /></Field>
                <Field label="Type"><select name="room_type" className="input"><option value="private_group">Private group</option><option value="department">Department channel</option><option value="management">Management-only</option><option value="general">Open channel</option></select></Field>
                <Field label="Department"><input name="department" className="input" /></Field>
                <Field label="Description"><input name="description" className="input" /></Field>
              </div>
              <Field label="Members" hint="Hold Ctrl/Cmd to select several"><select name="members" multiple size={8} className="input">{staff.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</select></Field>
              <SubmitButton>Create</SubmitButton></ActionForm></Modal>}
        </>} />
      <FilterBar><input name="q" defaultValue={sp.q} placeholder="Search messages…" className="input w-72" /><button className="btn-outline" aria-label="Search"><Search className="h-4 w-4" /></button></FilterBar>
      {results && <Card title={`Search results for “${sp.q}”`} className="mb-4">
        <ul className="divide-y divide-slate-100 text-sm dark:divide-navy-700">{results.map((m) => <li key={m.id} className="py-2"><Link className="link" href={`/chat/${m.room_id}#m-${m.id}`}>{rooms?.find((r) => r.id === m.room_id)?.name}</Link> · {names.get(m.sender_id)} · <span className="text-xs text-slate-500">{formatDateTime(m.created_at)}</span><p className="line-clamp-2">{m.body}</p></li>)}
          {!results.length && <li className="py-2 text-slate-500">No messages found.</li>}</ul></Card>}
      <div className="grid gap-4 md:grid-cols-2">
        {groups.map(([title, types]) => {
          const list = (rooms ?? []).filter((r) => types.includes(r.room_type));
          return (
            <Card key={title} title={title}>
              <ul className="divide-y divide-slate-100 dark:divide-navy-700">
                {list.map((r) => { const Icon = ICON[r.room_type] ?? Hash; const n = unread.get(r.id) ?? 0; return (
                  <li key={r.id} className="flex items-center gap-2 py-2">
                    <Icon className="h-4 w-4 text-slate-400" />
                    <Link href={`/chat/${r.id}`} className="link font-medium">{r.name}</Link>
                    {r.description && <span className="hidden truncate text-xs text-slate-500 sm:inline">{r.description}</span>}
                    <span className="ml-auto flex items-center gap-2">{n > 0 && <Badge tone="green">{n} new</Badge>}
                      {!member.has(r.id) && r.room_type !== 'direct' && <ActionButton action={joinRoom} fields={{ room_id: r.id }} className="btn-ghost btn-sm">Join</ActionButton>}</span>
                  </li>); })}
                {!list.length && <li className="py-2 text-sm text-slate-500">None.</li>}
              </ul>
            </Card>);
        })}
      </div>
    </div>
  );
}
