-- =====================================================================
-- Enforce Settings -> Security -> "Require two-factor authentication for
-- confidential finance" in the database: while it is on (the default),
-- view_confidential_finance is only effective in an MFA-verified (aal2)
-- session, whatever the role or user override says. Only the Super Admin
-- may switch the policy off.
-- =====================================================================

create or replace function public.has_perm(p_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_active_user() and (
    public.is_super_admin()
    or coalesce(
         (select up.granted from public.user_permissions up
           where up.user_id = auth.uid() and up.permission_key = p_key),
         exists (select 1 from public.profiles p
                   join public.role_permissions rp on rp.role_id = p.role_id
                  where p.id = auth.uid() and rp.permission_key = p_key))
  ) and (
    p_key <> 'view_confidential_finance'
    or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    or not coalesce((select (s.value ->> 'require_mfa_for_finance')::boolean
                       from public.system_settings s where s.key = 'security'), true)
  )
$$;

create or replace function private.guard_security_settings()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.is_super_admin()
     and coalesce((old.value ->> 'require_mfa_for_finance')::boolean, true)
         is distinct from coalesce((new.value ->> 'require_mfa_for_finance')::boolean, true) then
    raise exception 'PERMISSION_DENIED: only the Super Admin can change the two-factor policy';
  end if;
  return new;
end $$;

create trigger system_settings_guard_security before update on public.system_settings
  for each row when (old.key = 'security') execute function private.guard_security_settings();
