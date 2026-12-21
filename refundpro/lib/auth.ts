import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from './supabase/server';
import type { Permission } from './constants';

export interface Profile {
  id: string; email: string; full_name: string | null; username: string | null; phone: string | null;
  department: string | null; role_id: string | null; user_type: 'staff' | 'client';
  status: 'invited' | 'active' | 'suspended'; all_companies: boolean; require_mfa: boolean;
  dashboard: 'executive' | 'operations' | 'staff' | 'client'; approval_limit_kobo: number | null;
  roles?: { key: string; name: string } | null;
}

export interface SessionContext {
  userId: string;
  profile: Profile;
  roleKey: string;
  permissions: Set<Permission>;
  aal: string;
  mfaRequired: boolean;
  can: (p: Permission) => boolean;
  isStaff: boolean;
  isSuperAdmin: boolean;
}

function decodeAal(accessToken: string | undefined): string {
  try {
    const payload = JSON.parse(Buffer.from((accessToken ?? '').split('.')[1] ?? '', 'base64url').toString());
    return payload.aal ?? 'aal1';
  } catch { return 'aal1'; }
}

/** Loads the current user's profile and effective permissions (per request). */
export const getSession = cache(async (): Promise<SessionContext | null> => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: { session } } = await supabase.auth.getSession();
  const aal = decodeAal(session?.access_token);
  const { data: profile } = await supabase.from('profiles').select('*, roles(key, name)').eq('id', user.id).single();
  if (!profile) return null;
  const { data: perms } = await supabase.rpc('my_permissions');
  const permissions = new Set<Permission>((perms ?? []) as Permission[]);
  const roleKey = (profile as Profile).roles?.key ?? 'read_only';
  return {
    userId: user.id,
    profile: profile as Profile,
    roleKey,
    permissions,
    aal,
    mfaRequired: (profile as Profile).require_mfa && aal !== 'aal2',
    can: (p) => permissions.has(p),
    isStaff: (profile as Profile).user_type === 'staff',
    isSuperAdmin: roleKey === 'super_admin',
  };
});

/** Use in server components/actions: redirects when not signed in / not allowed. */
export async function requireSession(opts: { perm?: Permission | Permission[]; staff?: boolean } = {}): Promise<SessionContext> {
  const s = await getSession();
  if (!s) redirect('/login');
  if (s.profile.status === 'suspended') redirect('/login?error=suspended');
  if (s.mfaRequired) redirect('/auth/mfa');
  if (opts.staff !== false && !s.isStaff) redirect('/client');
  const perms = opts.perm ? (Array.isArray(opts.perm) ? opts.perm : [opts.perm]) : [];
  if (perms.some((p) => !s.can(p))) redirect('/forbidden');
  return s;
}

/** For server actions: throws instead of redirecting. */
export async function assertPerm(...perms: Permission[]): Promise<SessionContext> {
  const s = await getSession();
  if (!s || s.profile.status !== 'active' || s.mfaRequired) throw new Error('Not authenticated');
  for (const p of perms) if (!s.can(p)) throw new Error(`Not authorised: ${p} permission required`);
  return s;
}
