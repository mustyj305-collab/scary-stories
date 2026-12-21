-- =====================================================================
-- RefundPro :: 0010 Administrative hardening
--   * Only a Super Admin may modify a Super Admin's account
--   * Clients can never be given all-company access
--   * Document previews/downloads are written to the tamper-evident audit log
-- =====================================================================

create or replace function private.guard_profile_update()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_old_sa boolean := (select key from public.roles where id = old.role_id) = 'super_admin';
begin
  if auth.uid() is null or public.has_perm('manage_users') then
    if auth.uid() is not null and not public.is_super_admin() then
      -- Only a super admin may grant or remove super admin, or alter a super admin's account
      if new.role_id is distinct from old.role_id and (
           (select key from public.roles where id = new.role_id) = 'super_admin' or v_old_sa) then
        raise exception 'Only a Super Admin can change Super Admin role assignments' using errcode = '42501';
      end if;
      if v_old_sa and new.id <> auth.uid() then
        raise exception 'Only a Super Admin can modify a Super Admin account' using errcode = '42501';
      end if;
    end if;
    if auth.uid() is not null and new.id = auth.uid() and new.status <> 'active' then
      raise exception 'You cannot suspend your own account' using errcode = '42501';
    end if;
    if auth.uid() is not null and new.id = auth.uid() and new.role_id is distinct from old.role_id and not public.is_super_admin() then
      raise exception 'You cannot change your own role' using errcode = '42501';
    end if;
    if new.user_type = 'client' then new.all_companies := false; end if;
    return new;
  end if;
  if new.id <> auth.uid() then raise exception 'PERMISSION_DENIED' using errcode = '42501'; end if;
  if (new.role_id, new.user_type, new.status, new.all_companies, new.require_mfa, new.dashboard,
      new.approval_limit_kobo, new.email)
     is distinct from
     (old.role_id, old.user_type, old.status, old.all_companies, old.require_mfa, old.dashboard,
      old.approval_limit_kobo, old.email) then
    raise exception 'You may only change your name, phone and username' using errcode = '42501';
  end if;
  return new;
end $$;

-- Permission overrides and company assignments for a Super Admin can only be set by a Super Admin
create or replace function private.guard_sa_target()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_user uuid := coalesce(new.user_id, old.user_id);
begin
  if auth.uid() is not null and not public.is_super_admin() and exists (
       select 1 from public.profiles p join public.roles r on r.id = p.role_id where p.id = v_user and r.key = 'super_admin') then
    raise exception 'Only a Super Admin can modify a Super Admin account' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger user_permissions_guard_sa before insert or update or delete on public.user_permissions
  for each row execute function private.guard_sa_target();
create trigger company_assignments_guard_sa before insert or update or delete on public.company_assignments
  for each row execute function private.guard_sa_target();

-- Document access events → audit log (who previewed / downloaded what, from where)
create or replace function private.audit_document_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.write_audit('document.' || new.event, 'documents', new.document_id::text,
                              (select company_id from public.documents where id = new.document_id),
                              null, coalesce(new.details, '{}'::jsonb) || jsonb_build_object('name', (select name from public.documents where id = new.document_id)), null);
  return null;
end $$;
create trigger document_events_audit after insert on public.document_events
  for each row execute function private.audit_document_event();

revoke execute on function private.guard_sa_target(), private.audit_document_event() from public, anon;

-- Confidential financial clearance can only be granted or removed by a Super Admin,
-- whether through a role or an individual override; nobody but a Super Admin edits their own overrides.
drop policy if exists role_permissions_write on public.role_permissions;
create policy role_permissions_write on public.role_permissions for all to authenticated
  using (public.has_perm('manage_users') and (public.is_super_admin() or (
         role_id not in (select id from public.roles where key = 'super_admin') and permission_key <> 'view_confidential_finance')))
  with check (public.has_perm('manage_users') and (public.is_super_admin() or (
         role_id not in (select id from public.roles where key = 'super_admin') and permission_key <> 'view_confidential_finance')));

drop policy if exists user_permissions_write on public.user_permissions;
create policy user_permissions_write on public.user_permissions for all to authenticated
  using (public.has_perm('manage_users') and (public.is_super_admin() or (user_id <> auth.uid() and permission_key <> 'view_confidential_finance')))
  with check (public.has_perm('manage_users') and (public.is_super_admin() or (user_id <> auth.uid() and permission_key <> 'view_confidential_finance')));

-- The environment flag (production / demo) is set only at deployment (service role), never from the app,
-- so nobody can relabel production as "demo" in order to clear it.
drop policy if exists settings_write on public.system_settings;
create policy settings_write on public.system_settings for all to authenticated
  using (public.has_perm('manage_settings') and key not in ('super_admin_email', 'environment'))
  with check (public.has_perm('manage_settings') and key not in ('super_admin_email', 'environment'));
