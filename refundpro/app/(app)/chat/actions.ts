'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { assertPerm, getSession } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { str } from '@/lib/utils';
import { parseDateInput } from '@/lib/dates';

export async function openCompanyRoom(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('view');
    const supabase = await createClient();
    const companyId = str(fd, 'company_id')!;
    const { data: existing } = await supabase.from('chat_rooms').select('id').eq('company_id', companyId).eq('room_type', 'company').maybeSingle();
    if (existing) return { redirect: `/chat/${existing.id}` };
    if (!s.can('manage_users')) throw new Error('Ask an administrator to create the company discussion room.');
    const { data: c } = await supabase.from('companies').select('name').eq('id', companyId).single();
    const room = check(await supabase.from('chat_rooms').insert({ name: `${c?.name ?? 'Company'} discussion`, room_type: 'company', company_id: companyId, created_by: s.userId }).select('id').single());
    return { redirect: `/chat/${room.id}` };
  });
}

export async function createRoom(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('manage_users');
    const supabase = await createClient();
    const type = str(fd, 'room_type') ?? 'private_group';
    const room = check(await supabase.from('chat_rooms').insert({
      name: str(fd, 'name'), room_type: type, is_private: type !== 'general' && fd.get('is_private') !== 'off',
      department: str(fd, 'department'), description: str(fd, 'description'), created_by: s.userId,
    }).select('id').single());
    const members = fd.getAll('members').map(String).filter(Boolean);
    const rows = [...new Set([s.userId, ...members])].map((u) => ({ room_id: room.id, user_id: u, member_role: u === s.userId ? 'admin' : 'member' }));
    check(await supabase.from('chat_room_members').insert(rows));
    revalidatePath('/chat');
    return { redirect: `/chat/${room.id}` };
  });
}

export async function startDirect(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await getSession();
    if (!s?.isStaff) throw new Error('Not authorised');
    const other = str(fd, 'user_id')!;
    const supabase = await createClient();
    const { data: mine } = await supabase.from('chat_room_members').select('room_id, chat_rooms!inner(room_type)').eq('user_id', s.userId).eq('chat_rooms.room_type', 'direct');
    for (const r of mine ?? []) {
      const { data: m } = await supabase.from('chat_room_members').select('user_id').eq('room_id', r.room_id);
      if (m?.length === 2 && m.some((x) => x.user_id === other)) return { redirect: `/chat/${r.room_id}` };
    }
    const { data: o } = await supabase.from('profiles').select('full_name, email').eq('id', other).single();
    const room = check(await supabase.from('chat_rooms').insert({ name: `${s.profile.full_name ?? s.profile.email} & ${o?.full_name ?? o?.email}`, room_type: 'direct', is_private: true, created_by: s.userId }).select('id').single());
    check(await supabase.from('chat_room_members').insert([{ room_id: room.id, user_id: s.userId }, { room_id: room.id, user_id: other }]));
    return { redirect: `/chat/${room.id}` };
  });
}

export async function addMember(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const supabase = await createClient();
    check(await supabase.from('chat_room_members').insert({ room_id: str(fd, 'room_id'), user_id: str(fd, 'user_id') }));
  });
}

export async function removeMember(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const supabase = await createClient();
    check(await supabase.from('chat_room_members').delete().eq('room_id', str(fd, 'room_id')!).eq('user_id', str(fd, 'user_id')!));
  });
}

export async function messageToTask(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('create');
    const supabase = await createClient();
    check(await supabase.rpc('message_to_task', { p_message: str(fd, 'message_id'), p_assignee: str(fd, 'assignee'),
      p_due: parseDateInput(str(fd, 'due')), p_priority: str(fd, 'priority') ?? 'medium' }));
    return { message: 'Task created from message.' };
  });
}
