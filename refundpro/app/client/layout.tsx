import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { Logo } from '@/components/logo';
import { signOut } from '@/app/login/actions';

export const dynamic = 'force-dynamic';

export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const s = await getSession();
  if (!s) redirect('/login');
  if (s.profile.status !== 'active') redirect('/login?error=suspended');
  if (s.mfaRequired) redirect('/auth/mfa');
  if (s.isStaff) redirect('/dashboard');
  return (
    <div className="min-h-screen bg-canvas dark:bg-navy-900">
      <header className="bg-navy text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <Logo />
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden sm:inline">{s.profile.full_name ?? s.profile.email}</span>
            <form action={signOut}><button className="rounded-lg border border-white/30 px-3 py-1.5 text-sm hover:bg-white/10">Sign out</button></form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
