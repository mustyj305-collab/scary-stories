import { ActionForm, SubmitButton } from '@/components/client-ui';
import { Logo } from '@/components/logo';
import { requestPasswordReset, signIn } from './actions';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; reset?: string }> }) {
  const sp = await searchParams;
  return (
    <main className="flex min-h-screen">
      <div className="hidden w-1/2 flex-col justify-between bg-navy p-10 lg:flex">
        <Logo />
        <div>
          <h1 className="text-3xl font-semibold text-white">Tax refund management with every naira accounted for.</h1>
          <p className="mt-3 max-w-md text-slate-300">Case workflow, allocation engine, double-entry cashbook, maker-checker approvals and a tamper-evident audit trail.</p>
        </div>
        <p className="text-xs text-slate-400">Authorised users only. All access is logged.</p>
      </div>
      <div className="flex w-full items-center justify-center p-6 lg:w-1/2">
        <div className="w-full max-w-sm">
          <div className="mb-6 rounded-xl bg-navy p-3 lg:hidden"><Logo /></div>
          <h2 className="text-xl font-semibold text-navy dark:text-white">Sign in</h2>
          <p className="mt-1 text-sm text-slate-500">Use the email address your administrator invited.</p>
          {sp.error === 'suspended' && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Your account is suspended.</p>}
          {sp.error === 'link' && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">That link is invalid or has expired. Request a new one.</p>}
          <ActionForm action={signIn} className="mt-5 space-y-4">
            <input type="hidden" name="next" value={sp.next ?? ''} />
            <div><label className="label" htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="username" required className="input" /></div>
            <div><label className="label" htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" required className="input" /></div>
            <SubmitButton className="w-full" pendingText="Signing in…">Sign in</SubmitButton>
          </ActionForm>
          <details className="mt-6 text-sm">
            <summary className="cursor-pointer text-slate-500 hover:text-emerald">Forgot password / first-time setup?</summary>
            <ActionForm action={requestPasswordReset} className="mt-3 space-y-3">
              <input name="email" type="email" required placeholder="you@company.com" className="input" />
              <SubmitButton variant="outline" className="w-full">Email me a secure link</SubmitButton>
            </ActionForm>
          </details>
        </div>
      </div>
    </main>
  );
}
