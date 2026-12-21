import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Eye } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PERMISSIONS, PERMISSION_LABELS } from '@/lib/constants';
import { formatDateTime } from '@/lib/dates';
import { companyOptions } from '@/lib/lookups';
import { PageHeader, Card, Badge, TableWrap, Tabs, Field, Alert, DL } from '@/components/ui';
import { ActionForm, SubmitButton, ActionButton, Modal } from '@/components/client-ui';
import { MemberFields, type RoleOpt } from '../member-fields';
import { updateUser, setUserStatus, revokeSessions, sendPasswordReset, resendInvite, setUserPermission, assignCompany, updateAssignment } from '../actions';

export const metadata = { title: 'Member' };

export default async function MemberPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ staff: true, perm: 'manage_users' });
  const { id } = await params; const sp = await searchParams;
  const tab = sp.tab ?? 'profile';
  const supabase = await createClient();
  const { data: m } = await supabase.from('profiles').select('*, roles(key, name)').eq('id', id).maybeSingle();
  if (!m) notFound();
  const role = m.roles as { key: string; name: string } | null;
  const isSA = role?.key === 'super_admin';
  const locked = isSA && !s.isSuperAdmin;
  const [{ data: roles }, { data: rp }, { data: overrides }, { data: assignments }, companies, sessions, logins, { data: docPerms }] = await Promise.all([
    supabase.from('roles').select('id, key, name, user_type').order('name'),
    supabase.from('role_permissions').select('permission_key').eq('role_id', m.role_id),
    supabase.from('user_permissions').select('*').eq('user_id', id),
    supabase.from('company_assignments').select('*, companies(name, reference)').eq('user_id', id),
    companyOptions(),
    tab === 'security' ? supabase.rpc('admin_user_sessions', { p_user: id }) : Promise.resolve({ data: [] }),
    tab === 'security' ? supabase.rpc('login_history', { p_user: id, p_limit: 50 }) : Promise.resolve({ data: [] }),
    tab === 'access' ? supabase.from('document_permissions').select('*, documents(name), folders(name)').eq('user_id', id) : Promise.resolve({ data: [] }),
  ]);
  const fromRole = new Set((rp ?? []).map((r) => r.permission_key));
  const ov = new Map((overrides ?? []).map((o) => [o.permission_key, o.granted as boolean]));
  const assigned = new Set((assignments ?? []).map((a) => a.company_id));

  return (
    <div>
      <PageHeader title={m.full_name ?? m.email} back={{ href: '/users', label: 'User Management' }}
        description={<span className="flex flex-wrap items-center gap-2">{m.email} · {role?.name}
          <Badge tone={m.status === 'active' ? 'green' : m.status === 'invited' ? 'amber' : 'red'}>{m.status}</Badge>
          {m.require_mfa && <Badge tone="green">2FA required</Badge>}</span>}
        actions={!locked && <>
          {m.user_type === 'client' && <Link href={`/users/${id}/preview`} className="btn-outline"><Eye className="h-4 w-4" /> Preview as client</Link>}
          {m.status === 'invited' && <ActionButton action={resendInvite} fields={{ id }} className="btn-outline">Resend invitation</ActionButton>}
          {m.status === 'active' && <ActionButton action={sendPasswordReset} fields={{ id }} confirm={`E-mail a secure password reset link to ${m.email}?`} className="btn-outline">Send password reset</ActionButton>}
          {id !== s.userId && (m.status === 'suspended'
            ? <ActionButton action={setUserStatus} fields={{ id, status: 'active' }} reasonPrompt="Reason for reactivating this account" className="btn-success">Reactivate</ActionButton>
            : <ActionButton action={setUserStatus} fields={{ id, status: 'suspended' }} reasonPrompt="Reason for suspending (access is revoked immediately)" className="btn-danger">Suspend</ActionButton>)}
        </>} />
      {locked && <Alert tone="warning">This is a Super Admin account. Only a Super Admin can change it.</Alert>}
      {m.status === 'suspended' && m.suspended_reason && <Alert tone="danger">Suspended: {m.suspended_reason}</Alert>}
      <Tabs base={`/users/${id}`} active={tab} tabs={[{ key: 'profile', label: 'Profile & role' }, { key: 'permissions', label: 'Permission switches' }, { key: 'access', label: 'Company & document access' }, { key: 'security', label: 'Sessions & login history' }]} />

      {tab === 'profile' && (
        <Card>
          <ActionForm action={updateUser} className="space-y-3">
            <input type="hidden" name="id" value={id} />
            <fieldset disabled={locked} className="space-y-3"><MemberFields m={m} roles={(roles ?? []) as RoleOpt[]} isSuperAdmin={s.isSuperAdmin} /></fieldset>
            {!locked && <SubmitButton>Save changes</SubmitButton>}
          </ActionForm>
          <div className="mt-4"><DL items={[['Invited', formatDateTime(m.created_at)], ['Last seen', formatDateTime(m.last_seen_at)]]} /></div>
        </Card>
      )}

      {tab === 'permissions' && (
        <Card title="Individual permission switches" pad={false}>
          <p className="px-4 pt-3 text-sm text-slate-500">“Role” follows the role&apos;s setting. Grant or Deny overrides it for this member only. Enforced by the database for every page, API request, export and file download.</p>
          <TableWrap><table className="table">
            <thead><tr><th>Permission</th><th>Role default</th><th>Override</th><th>Effective</th></tr></thead>
            <tbody>{PERMISSIONS.map((p) => {
              const roleOn = isSA || fromRole.has(p); const o = ov.get(p); const eff = isSA ? true : o ?? roleOn;
              const canEdit = !locked && !isSA && (s.isSuperAdmin || (p !== 'view_confidential_finance' && id !== s.userId));
              return (
                <tr key={p}><td className="font-medium">{PERMISSION_LABELS[p]}</td><td>{roleOn ? 'Granted' : '—'}</td>
                  <td><div className="flex gap-1">{(['inherit', 'grant', 'deny'] as const).map((st) => {
                    const active = (st === 'inherit' && o === undefined) || (st === 'grant' && o === true) || (st === 'deny' && o === false);
                    return canEdit && !active
                      ? <ActionButton key={st} action={setUserPermission} fields={{ id, perm: p, state: st }} className="btn-outline btn-sm">{st === 'inherit' ? 'Role' : st === 'grant' ? 'Grant' : 'Deny'}</ActionButton>
                      : <span key={st} className={`rounded px-2 py-1 text-xs ${active ? (st === 'deny' ? 'bg-red-100 text-red-700' : st === 'grant' ? 'bg-emerald/15 text-emerald' : 'bg-slate-100 text-slate-600 dark:bg-navy-700 dark:text-slate-300') : 'text-slate-300'}`}>{st === 'inherit' ? 'Role' : st === 'grant' ? 'Grant' : 'Deny'}</span>;
                  })}</div></td>
                  <td>{eff ? <Badge tone="green">allowed</Badge> : <Badge tone="gray">no</Badge>}</td></tr>);
            })}</tbody>
          </table></TableWrap>
        </Card>
      )}

      {tab === 'access' && (<div className="space-y-4">
        <Card title="Company access" actions={!locked && <Modal trigger="Assign companies" title="Assign companies" wide>
          <ActionForm action={assignCompany} className="space-y-3">
            <input type="hidden" name="id" value={id} />
            <Field label="Companies" name="company_ids"><select id="company_ids" name="company_ids" multiple size={8} className="input">{companies.filter((c) => !assigned.has(c.id)).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="can_view_finance" defaultChecked /> Can view financial information</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="can_view_documents" defaultChecked /> Can view documents</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="can_download" defaultChecked={m.user_type !== 'client'} /> Can download / export</label>
            <SubmitButton>Assign</SubmitButton>
          </ActionForm></Modal>}>
          {m.all_companies && m.user_type === 'staff' && <Alert tone="info">This member has access to all companies. Untick “all companies” on the profile to restrict access to the companies below.</Alert>}
          <TableWrap><table className="table">
            <thead><tr><th>Company</th><th>Finance</th><th>Documents</th><th>Download</th><th /></tr></thead>
            <tbody>{(assignments ?? []).map((a) => (
              <tr key={a.company_id}><td><Link className="link" href={`/companies/${a.company_id}`}>{(a.companies as { name: string } | null)?.name}</Link></td>
                {(['can_view_finance', 'can_view_documents', 'can_download'] as const).map((f) => (
                  <td key={f}>{locked ? (a[f] ? 'Yes' : 'No') : <ActionButton action={updateAssignment} fields={{ id, company_id: a.company_id, field: f, value: a[f] ? '0' : '1' }} className={`btn-sm rounded px-2 ${a[f] ? 'bg-emerald/15 text-emerald' : 'bg-slate-100 text-slate-500 dark:bg-navy-700'}`}>{a[f] ? 'Yes' : 'No'}</ActionButton>}</td>))}
                <td className="text-right">{!locked && <ActionButton action={updateAssignment} fields={{ id, company_id: a.company_id, remove: '1' }} confirm="Remove access to this company?">Remove</ActionButton>}</td></tr>))}
              {!assignments?.length && <tr><td colSpan={5} className="text-slate-500">No companies assigned.</td></tr>}</tbody>
          </table></TableWrap>
        </Card>
        <Card title="Individual document & folder grants">
          <p className="mb-2 text-sm text-slate-500">Grants for restricted documents and folders are managed from the document&apos;s panel in <Link className="link" href="/documents">Documents</Link>.</p>
          <ul className="text-sm">{(docPerms ?? []).map((d) => <li key={d.id}>{(d.documents as { name: string } | null)?.name ?? `Folder: ${(d.folders as { name: string } | null)?.name}`} — {d.can_download ? 'view & download' : 'view only'}</li>)}
            {!docPerms?.length && <li className="text-slate-500">None.</li>}</ul>
        </Card>
      </div>)}

      {tab === 'security' && (<div className="grid gap-4 lg:grid-cols-2">
        <Card title="Active sessions" actions={!locked && <ActionButton action={revokeSessions} fields={{ id }} reasonPrompt="Reason for revoking all sessions" className="btn-danger btn-sm">Revoke all sessions</ActionButton>}>
          <TableWrap><table className="table text-xs"><thead><tr><th>Started</th><th>Last active</th><th>IP</th><th>Device</th><th>2FA</th></tr></thead>
            <tbody>{((sessions.data ?? []) as { session_id: string; created_at: string; updated_at: string; ip: string; user_agent: string; aal: string }[]).map((x) => (
              <tr key={x.session_id}><td>{formatDateTime(x.created_at)}</td><td>{formatDateTime(x.updated_at)}</td><td>{x.ip}</td><td className="max-w-48 truncate" title={x.user_agent}>{x.user_agent}</td><td>{x.aal === 'aal2' ? 'yes' : 'no'}</td></tr>))}
              {!sessions.data?.length && <tr><td colSpan={5} className="text-slate-500">No active sessions.</td></tr>}</tbody></table></TableWrap>
        </Card>
        <Card title="Login history (last 50)">
          <TableWrap><table className="table text-xs"><thead><tr><th>When</th><th>IP</th><th>Device</th><th>2FA</th></tr></thead>
            <tbody>{((logins.data ?? []) as { id: number; occurred_at: string; ip: string | null; user_agent: string | null; new_data: { aal?: string } | null }[]).map((l) => (
              <tr key={l.id}><td>{formatDateTime(l.occurred_at)}</td><td>{l.ip}</td><td className="max-w-48 truncate" title={l.user_agent ?? ''}>{l.user_agent}</td><td>{l.new_data?.aal === 'aal2' ? 'yes' : 'no'}</td></tr>))}
              {!logins.data?.length && <tr><td colSpan={4} className="text-slate-500">No logins recorded.</td></tr>}</tbody></table></TableWrap>
        </Card>
      </div>)}
    </div>
  );
}
