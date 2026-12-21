import Link from 'next/link';
import { UserPlus, Plus } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PERMISSIONS, PERMISSION_LABELS } from '@/lib/constants';
import { formatDateTime } from '@/lib/dates';
import { companyOptions } from '@/lib/lookups';
import { PageHeader, Badge, TableWrap, Tabs, Field, Alert } from '@/components/ui';
import { Modal, ActionForm, SubmitButton, ActionButton, FilterBar } from '@/components/client-ui';
import { MemberFields, type RoleOpt } from './member-fields';
import { inviteUser, saveRole, toggleRolePermission, deleteRole } from './actions';

export const metadata = { title: 'User Management' };

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ staff: true, perm: 'manage_users' });
  const sp = await searchParams;
  const tab = sp.tab === 'roles' ? 'roles' : 'members';
  const supabase = await createClient();
  let q = supabase.from('profiles').select('*, roles(key, name)').order('full_name');
  if (sp.status) q = q.eq('status', sp.status);
  if (sp.type) q = q.eq('user_type', sp.type);
  if (sp.role) q = q.eq('role_id', sp.role);
  if (sp.q) { const t = sp.q.replace(/[%,()]/g, ''); q = q.or(`full_name.ilike.%${t}%,email.ilike.%${t}%,username.ilike.%${t}%`); }
  const [{ data: members }, { data: roles }, { data: rp }, companies] = await Promise.all([
    q, supabase.from('roles').select('*').order('is_system', { ascending: false }).order('name'), supabase.from('role_permissions').select('role_id, permission_key'), companyOptions(),
  ]);
  const roleOpts = (roles ?? []) as (RoleOpt & { description: string | null; is_system: boolean; default_dashboard: string })[];
  const has = new Set((rp ?? []).map((r) => `${r.role_id}:${r.permission_key}`));
  const counts = new Map<string, number>();
  for (const m of members ?? []) counts.set(m.role_id, (counts.get(m.role_id) ?? 0) + 1);

  return (
    <div>
      <PageHeader title="User Management" description="Invite members, assign roles and individual permission switches, restrict companies, documents and exports, and revoke access instantly. There is no application-imposed limit on members."
        actions={<Modal wide trigger={<><UserPlus className="h-4 w-4" /> Invite member</>} title="Invite a member">
          <ActionForm action={inviteUser} className="space-y-3">
            <MemberFields roles={roleOpts} isSuperAdmin={s.isSuperAdmin} invite />
            <Field label="Companies (for clients and restricted staff)" name="company_ids"><select id="company_ids" name="company_ids" multiple size={5} className="input">{companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
            <p className="text-xs text-slate-500">The member receives a secure e-mail link to verify their address and set their own password. Nobody else ever sees it.</p>
            <SubmitButton>Send invitation</SubmitButton>
          </ActionForm>
        </Modal>} />
      <Tabs base="/users" active={tab} tabs={[{ key: 'members', label: `Members (${members?.length ?? 0})` }, { key: 'roles', label: 'Roles & permissions' }]} />
      {tab === 'members' ? (<>
        <FilterBar>
          <input name="q" defaultValue={sp.q} placeholder="Name, e-mail or username…" className="input w-64" />
          <select name="status" defaultValue={sp.status ?? ''} className="input w-auto"><option value="">Any status</option><option value="active">Active</option><option value="invited">Invited</option><option value="suspended">Suspended</option></select>
          <select name="type" defaultValue={sp.type ?? ''} className="input w-auto"><option value="">Staff & clients</option><option value="staff">Staff</option><option value="client">Clients / third parties</option></select>
          <select name="role" defaultValue={sp.role ?? ''} className="input w-auto"><option value="">Any role</option>{roleOpts.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
          <button className="btn-outline">Apply</button>
        </FilterBar>
        <TableWrap><table className="table">
          <thead><tr><th>Member</th><th>Role</th><th>Status</th><th>2FA</th><th>Companies</th><th>Last seen</th></tr></thead>
          <tbody>{(members ?? []).map((m) => (
            <tr key={m.id}>
              <td><Link className="link font-medium" href={`/users/${m.id}`}>{m.full_name ?? m.email}</Link><div className="text-xs text-slate-500">{m.email}{m.username && ` · @${m.username}`}</div></td>
              <td>{(m.roles as { name: string } | null)?.name ?? '—'}{m.user_type === 'client' && <Badge tone="purple" className="ml-1">external</Badge>}</td>
              <td><Badge tone={m.status === 'active' ? 'green' : m.status === 'invited' ? 'amber' : 'red'}>{m.status}</Badge></td>
              <td>{m.require_mfa ? <Badge tone="green">required</Badge> : <span className="text-xs text-slate-500">optional</span>}</td>
              <td className="text-xs">{m.all_companies ? 'All' : 'Assigned only'}</td>
              <td className="text-xs">{formatDateTime(m.last_seen_at)}</td>
            </tr>))}</tbody>
        </table></TableWrap>
      </>) : (<>
        <Alert tone="info">Switches apply to everyone holding the role. Individual members can be granted or denied any permission on their profile, which overrides the role. {s.isSuperAdmin ? '' : 'Only a Super Admin can change the Super Admin role or grant confidential financial clearance.'}</Alert>
        <div className="my-3 flex justify-end">
          <Modal trigger={<><Plus className="h-4 w-4" /> Custom role</>} title="New custom role" wide>
            <ActionForm action={saveRole} className="space-y-3">
              <Field label="Name" name="name" required><input id="name" name="name" required className="input" /></Field>
              <Field label="Description" name="description"><input id="description" name="description" className="input" /></Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Member type" name="user_type"><select id="user_type" name="user_type" className="input"><option value="staff">Staff</option><option value="client">External (client / third party)</option></select></Field>
                <Field label="Default dashboard" name="default_dashboard"><select id="default_dashboard" name="default_dashboard" className="input"><option value="staff">Staff</option><option value="operations">Operations</option><option value="executive">Executive</option><option value="client">Client</option></select></Field>
              </div>
              <fieldset><legend className="mb-1 text-sm font-medium">Permissions</legend><div className="grid grid-cols-2 gap-1">{PERMISSIONS.map((p) => <label key={p} className="flex items-center gap-2 text-sm"><input type="checkbox" name="perms" value={p} disabled={p === 'view_confidential_finance' && !s.isSuperAdmin} /> {PERMISSION_LABELS[p]}</label>)}</div></fieldset>
              <SubmitButton>Create role</SubmitButton>
            </ActionForm>
          </Modal>
        </div>
        <TableWrap><table className="table text-xs">
          <thead><tr><th className="sticky left-0 z-10 bg-white dark:bg-navy-800">Permission</th>{roleOpts.map((r) => <th key={r.id} className="text-center"><div>{r.name}</div><div className="font-normal text-slate-400">{counts.get(r.id) ?? 0} members</div>
            {!r.is_system && <ActionButton action={deleteRole} fields={{ id: r.id }} confirm={`Delete role ${r.name}?`} className="mt-1 text-[10px] text-danger underline">delete</ActionButton>}</th>)}</tr></thead>
          <tbody>{PERMISSIONS.map((p) => (
            <tr key={p}><td className="sticky left-0 z-10 whitespace-nowrap bg-white font-medium dark:bg-navy-800">{PERMISSION_LABELS[p]}</td>
              {roleOpts.map((r) => {
                const on = r.key === 'super_admin' || has.has(`${r.id}:${p}`);
                const locked = r.key === 'super_admin' || (!s.isSuperAdmin && p === 'view_confidential_finance');
                return <td key={r.id} className="text-center">{locked
                  ? <span aria-label={on ? 'granted' : 'not granted'} className={on ? 'text-emerald' : 'text-slate-300'}>{on ? '●' : '○'}</span>
                  : <ActionButton action={toggleRolePermission} fields={{ role_id: r.id, perm: p, on: on ? '0' : '1' }} confirm={`${on ? 'Remove' : 'Grant'} “${PERMISSION_LABELS[p]}” ${on ? 'from' : 'to'} every ${r.name}?`}
                      className={`rounded px-2 py-0.5 ${on ? 'bg-emerald/15 text-emerald' : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-navy-700'}`}>{on ? '● on' : '○ off'}</ActionButton>}</td>;
              })}</tr>))}</tbody>
        </table></TableWrap>
      </>)}
    </div>
  );
}
