'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { assertPerm, getSession } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { str, bool } from '@/lib/utils';

const lagos = (v: string | null) => (v ? new Date(`${v}:00+01:00`).toISOString() : null);

export async function saveAnnouncement(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('approve');
    const title = str(fd, 'title'); const body = str(fd, 'body');
    if (!title || !body) throw new Error('Title and message are required.');
    const roles = fd.getAll('audience_roles').map(String).filter(Boolean);
    const row = {
      title, body, priority: str(fd, 'priority') ?? 'normal', is_pinned: bool(fd, 'is_pinned'),
      audience_roles: roles.length ? roles : null,
      published_at: lagos(str(fd, 'published_at')) ?? new Date().toISOString(), expires_at: lagos(str(fd, 'expires_at')),
    };
    const supabase = await createClient();
    const id = str(fd, 'id');
    if (id) check(await supabase.from('announcements').update(row).eq('id', id));
    else check(await supabase.from('announcements').insert(row));
    revalidatePath('/house-updates');
    return { message: id ? 'Update saved.' : 'House Update published.' };
  });
}

export async function togglePinAnnouncement(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('approve');
    const supabase = await createClient();
    check(await supabase.from('announcements').update({ is_pinned: str(fd, 'pin') === '1' }).eq('id', str(fd, 'id')!));
    revalidatePath('/house-updates');
  });
}

/** Withdraw an announcement: it expires now (kept for the audit trail). */
export async function withdrawAnnouncement(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('approve');
    const supabase = await createClient();
    check(await supabase.from('announcements').update({ expires_at: new Date().toISOString(), is_pinned: false }).eq('id', str(fd, 'id')!));
    revalidatePath('/house-updates');
  });
}

export async function markAnnouncementsRead(ids: string[]): Promise<void> {
  const s = await getSession();
  if (!s || !ids.length) return;
  const supabase = await createClient();
  await supabase.from('announcement_reads').upsert(ids.slice(0, 200).map((id) => ({ announcement_id: id, user_id: s.userId })), { onConflict: 'announcement_id,user_id', ignoreDuplicates: true });
  await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', s.userId).eq('kind', 'announcement').is('read_at', null);
}
