'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';

export function MfaPanel({ required }: { required: boolean }) {
  const [factors, setFactors] = useState<{ id: string; friendly_name?: string; created_at: string }[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = async () => {
    const { data } = await createClient().auth.mfa.listFactors();
    setFactors((data?.totp ?? []).filter((f: { status: string }) => f.status === 'verified'));
  };
  useEffect(() => { void load(); }, []);
  const remove = async (id: string) => {
    if (!window.confirm('Remove this authenticator? You will need to set one up again to access confidential areas.')) return;
    const { error } = await createClient().auth.mfa.unenroll({ factorId: id });
    setMsg(error ? error.message : 'Authenticator removed.');
    await load();
  };
  if (!factors) return <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <div className="space-y-2 text-sm">
      {factors.length ? factors.map((f) => (
        <div key={f.id} className="flex items-center justify-between rounded-lg border border-slate-200 p-2 dark:border-navy-600">
          <span>{f.friendly_name ?? 'Authenticator app'} · added {new Date(f.created_at).toLocaleDateString('en-GB')}</span>
          {!required && <button type="button" className="btn-outline btn-sm" onClick={() => remove(f.id)}>Remove</button>}
        </div>)) : <p>No authenticator app is set up.</p>}
      {!factors.length && <Link href="/auth/mfa?next=/profile" className="btn-primary">Set up two-factor authentication</Link>}
      {required && <p className="text-xs text-slate-500">Two-factor authentication is required for your account by your administrator.</p>}
      {msg && <p role="status" className="text-xs">{msg}</p>}
    </div>
  );
}
