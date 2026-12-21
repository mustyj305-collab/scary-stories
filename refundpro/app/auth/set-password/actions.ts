'use server';
import { createClient } from '@/lib/supabase/server';
import { run, type ActionResult } from '@/lib/action';
import { str } from '@/lib/utils';
import { validatePassword } from '@/lib/password';

export async function setPassword(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const p = str(fd, 'password') ?? '';
    if (p !== str(fd, 'confirm')) throw new Error('Passwords do not match.');
    const err = validatePassword(p);
    if (err) throw new Error(err);
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Your secure link has expired. Request a new one from the sign-in page.');
    const { error } = await supabase.auth.updateUser({ password: p });
    if (error) throw new Error(error.message);
    await supabase.rpc('record_login');
    const { data: profile } = await supabase.from('profiles').select('require_mfa, user_type').single();
    return { redirect: profile?.require_mfa ? '/auth/mfa' : profile?.user_type === 'client' ? '/client' : '/dashboard' };
  });
}
