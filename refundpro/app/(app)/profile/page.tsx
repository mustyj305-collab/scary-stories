import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { formatDateTime } from '@/lib/dates';
import { PERMISSION_LABELS } from '@/lib/constants';
import { PageHeader, Card, Field, Badge, TableWrap } from '@/components/ui';
import { ActionForm, SubmitButton } from '@/components/client-ui';
import { updateOwnProfile, changePassword } from './actions';
import { MfaPanel } from './mfa-panel';

export const metadata = { title: 'My profile' };

export default async function ProfilePage() {
  const s = await requireSession({ staff: true });
  const supabase = await createClient();
  const { data: logins } = await supabase.rpc('login_history', { p_user: s.userId, p_limit: 15 });
  const p = s.profile;
  return (
    <div>
      <PageHeader title="My profile & security" description={`${p.email} · ${p.roles?.name ?? s.roleKey}`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Profile">
          <ActionForm action={updateOwnProfile} className="space-y-3">
            <Field label="Full name" name="full_name" required><input id="full_name" name="full_name" required defaultValue={p.full_name ?? ''} className="input" /></Field>
            <Field label="Username" name="username" hint="Used for @mentions in Team Chat"><input id="username" name="username" defaultValue={p.username ?? ''} className="input" /></Field>
            <Field label="Phone" name="phone"><input id="phone" name="phone" defaultValue={p.phone ?? ''} className="input" /></Field>
            <SubmitButton>Save</SubmitButton>
          </ActionForm>
        </Card>
        <Card title="Password">
          <ActionForm action={changePassword} resetOnSuccess className="space-y-3">
            <Field label="Current password" name="current" required><input id="current" name="current" type="password" required autoComplete="current-password" className="input" /></Field>
            <Field label="New password" name="password" required hint="At least 12 characters with upper and lower case, a number and a symbol"><input id="password" name="password" type="password" required minLength={12} autoComplete="new-password" className="input" /></Field>
            <Field label="Confirm new password" name="confirm" required><input id="confirm" name="confirm" type="password" required autoComplete="new-password" className="input" /></Field>
            <SubmitButton>Change password</SubmitButton>
          </ActionForm>
        </Card>
        <Card title="Two-factor authentication"><MfaPanel required={p.require_mfa} /></Card>
        <Card title="My access">
          <div className="flex flex-wrap gap-1">{[...s.permissions].map((x) => <Badge key={x} tone="green">{PERMISSION_LABELS[x]}</Badge>)}</div>
          <p className="mt-2 text-xs text-slate-500">Access is set by your administrator.</p>
        </Card>
        <Card title="Recent sign-ins" className="lg:col-span-2" pad={false}>
          <TableWrap><table className="table text-xs"><thead><tr><th>When</th><th>IP</th><th>Device</th><th>2FA</th></tr></thead>
            <tbody>{((logins ?? []) as { id: number; occurred_at: string; ip: string | null; user_agent: string | null; new_data: { aal?: string } | null }[]).map((l) => (
              <tr key={l.id}><td>{formatDateTime(l.occurred_at)}</td><td>{l.ip}</td><td className="max-w-80 truncate">{l.user_agent}</td><td>{l.new_data?.aal === 'aal2' ? 'yes' : 'no'}</td></tr>))}</tbody></table></TableWrap>
          <p className="px-4 pb-3 pt-1 text-xs text-slate-500">If you don&apos;t recognise a sign-in, change your password and tell your administrator.</p>
        </Card>
      </div>
    </div>
  );
}
