'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

export function MfaClient({ next }: { next: string }) {
  const supabase = createClient();
  const router = useRouter();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) { setError(error.message); return; }
      const verified = data.totp.find((f: { status: string; id: string }) => f.status === 'verified');
      if (verified) { setFactorId(verified.id); return; }
      // remove stale unverified factors, then enrol a new one
      for (const f of (data.all as { id: string; status: string }[]).filter((x: { status: string }) => x.status !== 'verified')) await supabase.auth.mfa.unenroll({ factorId: f.id });
      const enrolled = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `RefundPro ${new Date().toISOString().slice(0, 10)}` });
      if (enrolled.error) { setError(enrolled.error.message); return; }
      setFactorId(enrolled.data.id);
      setQr(enrolled.data.totp.qr_code);
      setSecret(enrolled.data.totp.secret);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!factorId) return;
    setBusy(true); setError(null);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    setBusy(false);
    if (error) { setError('That code is not valid. Check the time on your device and try again.'); return; }
    await supabase.rpc('record_login');
    router.replace(next);
    router.refresh();
  }

  return (
    <form onSubmit={verify} className="mt-4 space-y-4">
      {qr && (
        <div className="rounded-xl border border-slate-200 p-4 text-center dark:border-navy-600">
          <p className="mb-2 text-sm">Scan this QR code with your authenticator app:</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="Authenticator QR code" className="mx-auto h-44 w-44 rounded bg-white p-2" />
          {secret && <p className="mt-2 break-all text-xs text-slate-500">Or enter key: <code>{secret}</code></p>}
        </div>
      )}
      <div>
        <label className="label" htmlFor="code">6-digit code</label>
        <input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required
          value={code} onChange={(e) => setCode(e.target.value)} className="input text-center text-lg tracking-[0.5em]" />
      </div>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <button className="btn-primary w-full" disabled={busy || !factorId}>{busy ? 'Verifying…' : 'Verify'}</button>
    </form>
  );
}
