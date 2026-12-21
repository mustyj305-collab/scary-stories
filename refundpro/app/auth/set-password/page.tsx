import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { ActionForm, SubmitButton } from '@/components/client-ui';
import { setPassword } from './actions';

export const metadata = { title: 'Set password' };

export default async function SetPasswordPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login?error=link');
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="card card-pad w-full max-w-sm">
        <h1 className="text-lg font-semibold text-navy dark:text-white">Set your password</h1>
        <p className="mt-1 text-sm text-slate-500">Signed in as {user.email}. Choose a strong password (12+ characters with upper/lower case, a number and a symbol).</p>
        <ActionForm action={setPassword} className="mt-4 space-y-3">
          <input type="email" name="username" defaultValue={user.email} autoComplete="username" hidden readOnly />
          <div><label className="label">New password</label><input name="password" type="password" autoComplete="new-password" minLength={12} required className="input" /></div>
          <div><label className="label">Confirm password</label><input name="confirm" type="password" autoComplete="new-password" minLength={12} required className="input" /></div>
          <SubmitButton className="w-full">Save password</SubmitButton>
        </ActionForm>
      </div>
    </main>
  );
}
