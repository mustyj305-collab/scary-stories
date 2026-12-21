import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Pin, MessageSquareReply, CheckCheck, FileText } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { Card, Badge, Field } from '@/components/ui';
import { ActionForm, ActionButton, Modal, SubmitButton } from '@/components/client-ui';
import { formatDateTime } from '@/lib/dates';
import { staffOptions, profileNames } from '@/lib/lookups';
import { initials, cn } from '@/lib/utils';
import { RoomLive, Composer } from './room-client';
import { editMessage, togglePin, messageToTask, addMember, removeMember } from '../actions';

export const metadata = { title: 'Chat' };
type Msg = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function RoomPage({ params, searchParams }: { params: Promise<{ roomId: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ staff: true });
  const { roomId } = await params; const sp = await searchParams;
  const supabase = await createClient();
  const { data: room } = await supabase.from('chat_rooms').select('*').eq('id', roomId).single();
  if (!room) notFound();
  const [{ data: msgs }, { data: members }, names, staff] = await Promise.all([
    supabase.from('messages').select('*').eq('room_id', roomId).order('created_at', { ascending: false }).limit(300),
    supabase.from('chat_room_members').select('user_id, member_role, last_read_at').eq('room_id', roomId),
    profileNames(), staffOptions(),
  ]);
  const all = (msgs ?? []).reverse() as Msg[];
  const ids = all.map((m) => m.id);
  const { data: reads } = ids.length ? await supabase.from('message_reads').select('message_id, user_id').in('message_id', ids) : { data: [] as { message_id: string; user_id: string }[] };
  const readBy = (id: string) => (reads ?? []).filter((r) => r.message_id === id && r.user_id !== s.userId);
  const unreadIds = all.filter((m) => m.sender_id !== s.userId && !(reads ?? []).some((r) => r.message_id === m.id && r.user_id === s.userId)).map((m) => m.id);
  const top = all.filter((m) => !m.parent_id);
  const replies = (id: string) => all.filter((m) => m.parent_id === id);
  const thread = sp.thread ? all.find((m) => m.id === sp.thread) : null;
  const pinned = all.filter((m) => m.is_pinned && !m.deleted_at);
  const myRole = members?.find((m) => m.user_id === s.userId)?.member_role;
  const canAdmin = s.can('manage_users') || myRole === 'admin';
  const highlight = (body: string) => body.split(/(@[\w.-]+)/g).map((p, i) => p.startsWith('@') ? <span key={i} className="font-semibold text-emerald">{p}</span> : p);

  const Bubble = ({ m, inThread }: { m: Msg; inThread?: boolean }) => {
    const mine = m.sender_id === s.userId;
    const seen = readBy(m.id);
    return (
      <div id={`m-${m.id}`} className={cn('group flex gap-2', mine && 'flex-row-reverse')}>
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-semibold text-white">{initials(names.get(m.sender_id) ?? '?')}</div>
        <div className={cn('max-w-[80%] rounded-2xl px-3 py-2 text-sm', mine ? 'bg-emerald/10' : 'bg-slate-100 dark:bg-navy-800', m.is_pinned && 'ring-1 ring-amber-400')}>
          <div className="mb-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500"><strong className="text-slate-700 dark:text-slate-200">{names.get(m.sender_id)}</strong>{formatDateTime(m.created_at)}{m.edited_at && <span>(edited)</span>}{m.is_pinned && <Pin className="h-3 w-3 text-amber-500" />}</div>
          {m.deleted_at ? <em className="text-slate-400">Message deleted</em> : <>
            {m.body && <p className="whitespace-pre-wrap break-words">{highlight(m.body)}</p>}
            {m.attachment_path && (m.is_voice_note || m.attachment_type?.startsWith('audio/')
              ? <audio controls preload="none" src={`/api/chat/${m.id}`} className="mt-1 h-9 max-w-full" />
              : m.attachment_type?.startsWith('image/') ? <a href={`/api/chat/${m.id}`} target="_blank" rel="noopener"><img src={`/api/chat/${m.id}`} alt={m.attachment_name} className="mt-1 max-h-48 rounded" /></a>
              : <a className="link mt-1 inline-flex items-center gap-1" href={`/api/chat/${m.id}`}><FileText className="h-4 w-4" />{m.attachment_name}</a>)}
          </>}
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {!inThread && <Link href={`/chat/${roomId}?thread=${m.id}`} className="inline-flex items-center gap-1 hover:text-emerald"><MessageSquareReply className="h-3 w-3" />{replies(m.id).length ? `${replies(m.id).length} repl${replies(m.id).length === 1 ? 'y' : 'ies'}` : 'Reply'}</Link>}
            {mine && seen.length > 0 && <span className="inline-flex items-center gap-1" title={seen.map((r) => names.get(r.user_id)).join(', ')}><CheckCheck className="h-3 w-3 text-emerald" />Seen by {seen.length}</span>}
            {!m.deleted_at && <span className="hidden gap-2 group-hover:inline-flex">
              {canAdmin && <ActionButton action={togglePin} fields={{ id: m.id, room_id: roomId, pin: m.is_pinned ? '' : '1' }} className="hover:text-amber-600">{m.is_pinned ? 'Unpin' : 'Pin'}</ActionButton>}
              {s.can('create') && <Modal trigger="To task" triggerClassName="hover:text-emerald" title="Convert message to task">
                <ActionForm action={messageToTask} className="space-y-3"><input type="hidden" name="message_id" value={m.id} />
                  <Field label="Assign to"><select name="assignee" defaultValue={s.userId} className="input">{staff.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</select></Field>
                  <div className="grid grid-cols-2 gap-3"><Field label="Due date"><input type="date" name="due" className="input" /></Field>
                    <Field label="Priority"><select name="priority" defaultValue="medium" className="input"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select></Field></div>
                  <SubmitButton>Create task</SubmitButton></ActionForm></Modal>}
              {mine && <Modal trigger="Edit" triggerClassName="hover:text-emerald" title="Edit message"><ActionForm action={editMessage} className="space-y-3"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="room_id" value={roomId} /><textarea name="body" defaultValue={m.body ?? ''} rows={3} className="input" /><SubmitButton>Save</SubmitButton></ActionForm></Modal>}
              {mine && <ActionButton action={editMessage} fields={{ id: m.id, room_id: roomId, delete: '1' }} confirm="Delete this message?" className="hover:text-danger">Delete</ActionButton>}
            </span>}
          </div>
        </div>
      </div>);
  };

  return (
    <div className="flex h-[calc(100vh-7rem)] flex-col gap-3">
      <RoomLive roomId={roomId} unreadIds={unreadIds} />
      <header className="flex flex-wrap items-center gap-2">
        <Link href="/chat" className="link text-sm">← Chat</Link>
        <h1 className="text-lg font-semibold">{room.name}</h1><Badge>{room.room_type.replace('_', ' ')}</Badge>{room.is_private && <Badge tone="amber">private</Badge>}
        {room.company_id && <Link className="link text-sm" href={`/companies/${room.company_id}`}>Company profile</Link>}
        <span className="ml-auto"><Modal trigger={`Members (${members?.length ?? 0})`} triggerClassName="btn-outline btn-sm" title="Members">
          <ul className="mb-3 space-y-1 text-sm">{members?.map((m) => <li key={m.user_id} className="flex items-center gap-2">{names.get(m.user_id)}{m.member_role === 'admin' && <Badge tone="navy">admin</Badge>}
            {canAdmin && m.user_id !== s.userId && <ActionButton action={removeMember} fields={{ room_id: roomId, user_id: m.user_id }} className="btn-ghost btn-sm">Remove</ActionButton>}</li>)}</ul>
          {canAdmin && room.room_type !== 'direct' && <ActionForm action={addMember} className="flex gap-2"><input type="hidden" name="room_id" value={roomId} /><select name="user_id" className="input">{staff.filter((u) => !members?.some((m) => m.user_id === u.id)).map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</select><SubmitButton variant="outline">Add</SubmitButton></ActionForm>}
        </Modal></span>
      </header>
      {pinned.length > 0 && <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm dark:border-amber-500/30 dark:bg-amber-500/10">
        <strong className="mr-2 inline-flex items-center gap-1"><Pin className="h-3.5 w-3.5" /> Pinned</strong>{pinned.map((m) => <a key={m.id} href={`#m-${m.id}`} className="mr-3 underline">{(m.body ?? m.attachment_name ?? '').slice(0, 60)}</a>)}</div>}
      <div className={cn('grid min-h-0 flex-1 gap-3', thread && 'lg:grid-cols-[1fr_24rem]')}>
        <section className="card flex min-h-0 flex-col">
          <div className="flex-1 space-y-3 overflow-y-auto p-4">{top.map((m) => <Bubble key={m.id} m={m} />)}{!top.length && <p className="text-center text-sm text-slate-500">No messages yet. Say hello 👋</p>}<div id="chat-end" /></div>
          <div className="border-t border-slate-100 p-3 dark:border-navy-700"><Composer roomId={roomId} /></div>
        </section>
        {thread && <Card title="Thread" actions={<Link href={`/chat/${roomId}`} className="btn-ghost btn-sm">Close</Link>} className="flex min-h-0 flex-col">
          <div className="space-y-3"><Bubble m={thread} inThread /><div className="ml-6 space-y-3 border-l border-slate-200 pl-3">{replies(thread.id).map((r) => <Bubble key={r.id} m={r} inThread />)}</div>
            <Composer roomId={roomId} parentId={thread.id} placeholder="Reply in thread…" /></div></Card>}
      </div>
    </div>
  );
}
