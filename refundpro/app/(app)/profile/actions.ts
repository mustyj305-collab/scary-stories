'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getSession } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { validatePassword } from '@/lib/password';
import { rateLimit } from '@/lib/ratelimit';
import { str } from '@/lib/utils';

export async function updateOwnProfile(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await getSession();
    if (!s) throw new Error('Not authenticated');
    const username = str(fd, 'username');
    if (username && !/^[a-z0-9._-]{3,32}$/.test(username)) throw new Error('Username: 3–32 lowercase letters, digits, dot, dash or underscore.');
    const supabase = await createClient();
    check(await supabase.from('profiles').update({ full_name: str(fd, 'full_name'), phone: str(fd, 'phone'), username }).eq('id', s.userId));
    revalidatePath('/profile');
    return { message: 'Profile updated.' };
  });
}

/** Change password: the current password is re-verified first. */
export async function changePassword(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await getSession();
    if (!s) throw new Error('Not authenticated');
    if (!rateLimit(`pwchange:${s.userId}`, 5, 900_000).ok) throw new Error('Too many attempts. Try again later.');
    const next = str(fd, 'password') ?? '';
    if (next !== str(fd, 'confirm')) throw new Error('New passwords do not match.');
    const err = validatePassword(next);
    if (err) throw new Error(err);
    const supabase = await createClient();
    const verify = await supabase.auth.signInWithPassword({ email: s.profile.email, password: str(fd, 'current') ?? '' });
    if (verify.error) throw new Error('Your current password is incorrect.');
    const { error } = await supabase.auth.updateUser({ password: next });
    if (error) throw new Error(error.message);
    await supabase.rpc('log_event', { p_action: 'user.password_changed', p_table: 'profiles', p_record: s.userId });
    return { message: 'Password changed. Other devices will need to sign in again when their session expires.', redirect: s.profile.require_mfa ? '/auth/mfa?next=/profile' : undefined };
  });
}
