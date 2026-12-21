'use server';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { run, type ActionResult } from '@/lib/action';
import { rateLimit } from '@/lib/ratelimit';
import { str } from '@/lib/utils';

async function limit(kind: string, email: string) {
  const ip = (await headers()).get('x-forwarded-for')?.split(',')[0] ?? 'local';
  if (!rateLimit(`${kind}:${ip}`, 10, 60_000).ok || !rateLimit(`${kind}:${email}`, 5, 300_000).ok) {
    throw new Error('Too many attempts. Please wait a few minutes and try again.');
  }
}

export async function signIn(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const next = str(fd, 'next');
  const res = await run(async () => {
    const email = (str(fd, 'email') ?? '').toLowerCase();
    const password = str(fd, 'password') ?? '';
    await limit('login', email);
    const supabase = await createClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error('Invalid email or password.');
    const { data: profile } = await supabase.from('profiles').select('status, require_mfa, user_type').single();
    if (!profile || profile.status === 'suspended') {
      await supabase.auth.signOut();
      throw new Error('This account is suspended. Contact your administrator.');
    }
    await supabase.rpc('record_login');
    if (profile.require_mfa) return { redirect: `/auth/mfa${next ? `?next=${encodeURIComponent(next)}` : ''}` };
    return { redirect: profile.user_type === 'client' ? '/client' : next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard' };
  });
  if (res.ok && res.redirect) redirect(res.redirect);
  return res;
}

export async function requestPasswordReset(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const email = (str(fd, 'email') ?? '').toLowerCase();
    await limit('reset', email);
    const supabase = await createClient();
    await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${process.env.NEXT_PUBLIC_APP_URL}/auth/callback?next=/auth/set-password`,
    });
    // Same response whether or not the account exists (no user enumeration)
    return { message: 'If an account exists for that email, a secure reset link has been sent.' };
  });
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/login');
}
