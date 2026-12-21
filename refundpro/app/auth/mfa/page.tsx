import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { MfaClient } from './mfa-client';

export const metadata = { title: 'Two-factor authentication' };

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { next } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="card card-pad w-full max-w-md">
        <h1 className="text-lg font-semibold text-navy dark:text-white">Two-factor authentication</h1>
        <p className="mt-1 text-sm text-slate-500">Your account requires a one-time code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…).</p>
        <MfaClient next={next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard'} />
      </div>
    </main>
  );
}
