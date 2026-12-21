'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertPerm } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { PERMISSIONS, type Permission } from '@/lib/constants';
import { parseNaira } from '@/lib/money';
import { rateLimit } from '@/lib/ratelimit';
import { str, bool } from '@/lib/utils';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const appUrl = () => process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
const reasonOf = (fd: FormData) => {
  const r = str(fd, 'reason');
  if (!r || r.trim().length < 5) throw new Error('Please give a reason (at least 5 characters).');
  return r.trim();
};

function profilePatch(fd: FormData) {
  const patch: Record<string, unknown> = {};
  if (fd.has('full_name')) patch.full_name = str(fd, 'full_name');
  if (fd.has('username')) {
    const u = str(fd, 'username');
    if (u && !/^[a-z0-9._-]{3,32}$/.test(u)) throw new Error('Username: 3–32 lowercase letters, digits, dot, dash or underscore.');
    patch.username = u;
  }
  if (fd.has('phone')) patch.phone = str(fd, 'phone');
  if (fd.has('department')) patch.department = str(fd, 'department');
  if (fd.has('role_id')) patch.role_id = str(fd, 'role_id');
  if (fd.has('dashboard')) patch.dashboard = str(fd, 'dashboard');
  if (fd.has('approval_limit')) patch.approval_limit_kobo = parseNaira(str(fd, 'approval_limit'));
  if (fd.has('flags')) { patch.all_companies = bool(fd, 'all_companies'); patch.require_mfa = bool(fd, 'require_mfa'); }
  return patch;
}

/** Invite a member. The account is created by Supabase Auth and activated when the invitee sets a password via the e-mailed link. */
export async function inviteUser(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('manage_users');
    if (!rateLimit(`invite:${s.userId}`, 30, 3_600_000).ok) throw new Error('Invitation limit reached for this hour.');
    const email = (str(fd, 'email') ?? '').toLowerCase().trim();
    if (!EMAIL.test(email)) throw new Error('Enter a valid e-mail address.');
    if (!str(fd, 'role_id')) throw new Error('Choose a role.');
    const supabase = await createClient();
    const { data: existing } = await supabase.from('profiles').select('id').eq('email', email).maybeSingle();
    if (existing) throw new Error('A member with this e-mail already exists.');
    const patch = profilePatch(fd);
    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { full_name: str(fd, 'full_name') }, redirectTo: `${appUrl()}/auth/callback?next=/auth/set-password`,
    });
    if (error || !data.user) throw new Error(error?.message ?? 'Invitation failed');
    // Role and access are applied with the inviter's own session, so the database decides what they may grant.
    const upd = await supabase.from('profiles').update(patch).eq('id', data.user.id);
    if (upd.error) { await admin.auth.admin.deleteUser(data.user.id); throw new Error(upd.error.message); }
    const companies = fd.getAll('company_ids').map(String).filter(Boolean);
    if (companies.length) check(await supabase.from('company_assignments').insert(companies.map((c) => ({ user_id: data.user.id, company_id: c }))));
    await supabase.rpc('log_event', { p_action: 'user.invited', p_table: 'profiles', p_record: data.user.id, p_details: { email } });
    revalidatePath('/users');
    return { message: `Invitation sent to ${email}.`, redirect: `/users/${data.user.id}` };
  });
}

export async function resendInvite(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('manage_users');
    if (!rateLimit(`invite:${s.userId}`, 30, 3_600_000).ok) throw new Error('Invitation limit reached for this hour.');
    const supabase = await createClient();
    const { data: p } = await supabase.from('profiles').select('id, email, status').eq('id', str(fd, 'id')!).single();
    if (!p) throw new Error('Member not found');
    if (p.status !== 'invited') throw new Error('This member has already activated the account. Use “Send password reset” instead.');
    const { error } = await createAdminClient().auth.admin.inviteUserByEmail(p.email, { redirectTo: `${appUrl()}/auth/callback?next=/auth/set-password` });
    if (error) throw new Error(error.message);
    await supabase.rpc('log_event', { p_action: 'user.invite_resent', p_table: 'profiles', p_record: p.id });
    return { message: 'Invitation re-sent.' };
  });
}

export async function updateUser(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_users');
    const supabase = await createClient();
    check(await supabase.from('profiles').update(profilePatch(fd)).eq('id', str(fd, 'id')!));
    revalidatePath(`/users/${str(fd, 'id')}`);
    return { message: 'Member updated.' };
  });
}

/** Suspend (blocks sign-in and revokes every session immediately) or reactivate a member. */
export async function setUserStatus(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('manage_users');
    const id = str(fd, 'id')!;
    const suspend = str(fd, 'status') === 'suspended';
    const reason = reasonOf(fd);
    if (id === s.userId) throw new Error('You cannot change the status of your own account.');
    const supabase = await createClient();
    // the database enforces who may change whom (Super Admin protection, RLS)
    check(await supabase.from('profiles').update({ status: suspend ? 'suspended' : 'active', suspended_reason: suspend ? reason : null }).eq('id', id).select('id').single());
    const admin = createAdminClient();
    const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: suspend ? '876000h' : 'none' });
    if (error) throw new Error(`Status saved but sign-in block failed: ${error.message}`);
    if (suspend) check(await supabase.rpc('admin_revoke_sessions', { p_user: id, p_reason: `Suspended: ${reason}` }));
    await supabase.rpc('log_event', { p_action: suspend ? 'user.suspended' : 'user.reactivated', p_table: 'profiles', p_record: id, p_details: { reason } });
    revalidatePath(`/users/${id}`); revalidatePath('/users');
    return { message: suspend ? 'Account suspended and all sessions revoked.' : 'Account reactivated.' };
  });
}

export async function revokeSessions(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_users');
    const supabase = await createClient();
    const n = check(await supabase.rpc('admin_revoke_sessions', { p_user: str(fd, 'id')!, p_reason: reasonOf(fd) }));
    revalidatePath(`/users/${str(fd, 'id')}`);
    return { message: `${n} session(s) revoked. The member must sign in again.` };
  });
}

/** Secure reset: the member receives a single-use link and chooses a new password; nobody else ever sees it. */
export async function sendPasswordReset(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('manage_users');
    if (!rateLimit(`reset-admin:${s.userId}`, 20, 3_600_000).ok) throw new Error('Too many resets this hour.');
    const supabase = await createClient();
    const { data: p } = await supabase.from('profiles').select('id, email, status, roles(key)').eq('id', str(fd, 'id')!).single();
    if (!p) throw new Error('Member not found');
    if ((p.roles as unknown as { key: string } | null)?.key === 'super_admin' && !s.isSuperAdmin) throw new Error('Only a Super Admin can reset a Super Admin password.');
    const { error } = await supabase.auth.resetPasswordForEmail(p.email, { redirectTo: `${appUrl()}/auth/callback?next=/auth/set-password` });
    if (error) throw new Error(error.message);
    await supabase.rpc('log_event', { p_action: 'user.password_reset_sent', p_table: 'profiles', p_record: p.id });
    return { message: `A password reset link has been e-mailed to ${p.email}.` };
  });
}

/** Per-user permission override: inherit from role, explicitly grant, or explicitly deny. */
export async function setUserPermission(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('manage_users');
    const user = str(fd, 'id')!; const perm = str(fd, 'perm') as Permission; const state = str(fd, 'state');
    if (!PERMISSIONS.includes(perm)) throw new Error('Unknown permission');
    const supabase = await createClient();
    check(await supabase.from('user_permissions').delete().eq('user_id', user).eq('permission_key', perm));
    if (state === 'grant' || state === 'deny') check(await supabase.from('user_permissions').insert({ user_id: user, permission_key: perm, granted: state === 'grant', granted_by: s.userId }));
    revalidatePath(`/users/${user}`);
  });
}

export async function assignCompany(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_users');
    const user = str(fd, 'id')!;
    const ids = fd.getAll('company_ids').map(String).filter(Boolean);
    if (!ids.length) throw new Error('Choose at least one company.');
    const supabase = await createClient();
    const row = { can_view_finance: bool(fd, 'can_view_finance'), can_view_documents: bool(fd, 'can_view_documents'), can_download: bool(fd, 'can_download') };
    check(await supabase.from('company_assignments').upsert(ids.map((c) => ({ user_id: user, company_id: c, ...row })), { onConflict: 'user_id,company_id' }));
    revalidatePath(`/users/${user}`);
    return { message: `${ids.length} compan${ids.length === 1 ? 'y' : 'ies'} assigned.` };
  });
}

export async function updateAssignment(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_users');
    const supabase = await createClient();
    const user = str(fd, 'id')!; const company = str(fd, 'company_id')!;
    if (str(fd, 'remove') === '1') check(await supabase.from('company_assignments').delete().eq('user_id', user).eq('company_id', company));
    else check(await supabase.from('company_assignments').update({ [str(fd, 'field')!]: str(fd, 'value') === '1' }).eq('user_id', user).eq('company_id', company));
    revalidatePath(`/users/${user}`);
  });
}

// ---------------------------------------------------------------- roles
export async function saveRole(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_users');
    const supabase = await createClient();
    const id = str(fd, 'id');
    const name = str(fd, 'name');
    if (!name) throw new Error('Role name is required.');
    const row = { name, description: str(fd, 'description'), default_dashboard: str(fd, 'default_dashboard') ?? 'staff', user_type: str(fd, 'user_type') === 'client' ? 'client' : 'staff' };
    if (id) check(await supabase.from('roles').update(row).eq('id', id));
    else {
      const key = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
      const created = check(await supabase.from('roles').insert({ ...row, key: `custom_${key}`, is_system: false }).select('id').single());
      const perms = fd.getAll('perms').map(String).filter((p) => PERMISSIONS.includes(p as Permission));
      if (perms.length) check(await supabase.from('role_permissions').insert(perms.map((p) => ({ role_id: created.id, permission_key: p }))));
    }
    revalidatePath('/users');
    return { message: 'Role saved.' };
  });
}

export async function toggleRolePermission(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_users');
    const role = str(fd, 'role_id')!; const perm = str(fd, 'perm')!;
    if (!PERMISSIONS.includes(perm as Permission)) throw new Error('Unknown permission');
    const supabase = await createClient();
    if (str(fd, 'on') === '1') check(await supabase.from('role_permissions').insert({ role_id: role, permission_key: perm }));
    else check(await supabase.from('role_permissions').delete().eq('role_id', role).eq('permission_key', perm));
    revalidatePath('/users');
  });
}

export async function deleteRole(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_users');
    const supabase = await createClient();
    const id = str(fd, 'id')!;
    const { count } = await supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role_id', id);
    if (count) throw new Error('Reassign the members who hold this role first.');
    check(await supabase.from('roles').delete().eq('id', id).eq('is_system', false));
    revalidatePath('/users');
  });
}
