-- =====================================================================
-- RefundPro :: 0001 Foundation
-- Roles, permissions, profiles, settings, reference numbers, audit trail
-- All money is stored as BIGINT kobo (1 NGN = 100 kobo).
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Permissions & roles
-- ---------------------------------------------------------------------
create table public.permissions (
  key         text primary key,
  name        text not null,
  description text,
  sort        int  not null default 0
);

insert into public.permissions (key, name, description, sort) values
  ('view',                       'View',                        'View records in assigned companies', 1),
  ('create',                     'Create',                      'Create records', 2),
  ('edit',                       'Edit',                        'Edit records', 3),
  ('approve',                    'Approve',                     'Approve payments, allocations and stage changes', 4),
  ('archive',                    'Archive',                     'Archive and restore records', 5),
  ('download',                   'Download',                    'Download documents and PDFs', 6),
  ('export',                     'Export',                      'Export reports to PDF / Excel / CSV', 7),
  ('manage_users',               'Manage Users',                'Invite, edit, suspend users and assign access', 8),
  ('view_confidential_finance',  'View Confidential Finance',   'See internal facilitator allocations, profit and internal finance', 9),
  ('manage_allocations',         'Manage Financial Allocations','Configure and authorise allocations', 10),
  ('view_bank_transactions',     'View Bank Transactions',      'See bank accounts, cashbook and full account numbers', 11),
  ('manage_bank_transactions',   'Post Bank Transactions',      'Post, reverse and reconcile bank transactions', 12),
  ('manage_documents',           'Manage Documents',            'Upload, move, rename, delete and share documents', 13),
  ('manage_workflow',            'Manage Workflow',             'Move applications between workflow stages', 14),
  ('view_audit_logs',            'View Audit Logs',             'Read the audit trail', 15),
  ('manage_settings',            'Manage Settings',             'System settings, branding, financial rules', 16);

create table public.roles (
  id                uuid primary key default gen_random_uuid(),
  key               text not null unique check (key ~ '^[a-z0-9_]+$'),
  name              text not null,
  description       text,
  is_system         boolean not null default false,
  default_dashboard text not null default 'staff'
                    check (default_dashboard in ('executive','operations','staff','client')),
  user_type         text not null default 'staff' check (user_type in ('staff','client')),
  created_at        timestamptz not null default now()
);

create table public.role_permissions (
  role_id        uuid not null references public.roles(id) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  primary key (role_id, permission_key)
);

insert into public.roles (key, name, description, is_system, default_dashboard, user_type) values
  ('super_admin',        'Super Admin',        'Complete administrative control', true, 'executive', 'staff'),
  ('administrator',      'Administrator',      'Administers users, companies and settings', true, 'executive', 'staff'),
  ('finance_officer',    'Finance Officer',    'Posts and reconciles transactions, prepares payments', true, 'operations', 'staff'),
  ('operations_manager', 'Operations Manager', 'Runs refund workflow and teams', true, 'operations', 'staff'),
  ('case_officer',       'Case Officer',       'Manages assigned refund cases', true, 'staff', 'staff'),
  ('internal_auditor',   'Internal Auditor',   'Read-only access plus audit logs', true, 'operations', 'staff'),
  ('staff_member',       'Staff Member',       'General staff access to assigned companies', true, 'staff', 'staff'),
  ('read_only',          'Read-Only User',     'View only', true, 'staff', 'staff'),
  ('client',             'Client',             'External client / authorised third party', true, 'client', 'client'),
  ('custom',             'Custom Role',        'Template for custom permission sets', true, 'staff', 'staff');

insert into public.role_permissions (role_id, permission_key)
select r.id, p.key from public.roles r cross join public.permissions p
where r.key in ('super_admin')
   or (r.key = 'administrator' and p.key <> 'view_confidential_finance')
   or (r.key = 'finance_officer' and p.key in ('view','create','edit','download','export','manage_allocations','view_bank_transactions','manage_bank_transactions','manage_documents'))
   or (r.key = 'operations_manager' and p.key in ('view','create','edit','approve','archive','download','export','manage_documents','manage_workflow'))
   or (r.key = 'case_officer' and p.key in ('view','create','edit','download','manage_documents','manage_workflow'))
   or (r.key = 'internal_auditor' and p.key in ('view','download','export','view_bank_transactions','view_audit_logs','view_confidential_finance'))
   or (r.key = 'staff_member' and p.key in ('view','create','edit','download'))
   or (r.key = 'read_only' and p.key in ('view'))
   or (r.key = 'client' and p.key in ('view','download'));

-- ---------------------------------------------------------------------
-- Profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------
create table public.profiles (
  id                    uuid primary key references auth.users(id) on delete cascade,
  email                 text not null unique,
  full_name             text,
  username              text unique check (username is null or username ~ '^[a-zA-Z0-9_.-]{3,40}$'),
  phone                 text,
  department            text,
  role_id               uuid references public.roles(id),
  user_type             text not null default 'staff' check (user_type in ('staff','client')),
  status                text not null default 'invited' check (status in ('invited','active','suspended')),
  all_companies         boolean not null default false,
  require_mfa           boolean not null default false,
  dashboard             text not null default 'staff' check (dashboard in ('executive','operations','staff','client')),
  approval_limit_kobo   bigint check (approval_limit_kobo is null or approval_limit_kobo >= 0),
  invited_by            uuid references public.profiles(id),
  suspended_reason      text,
  last_seen_at          timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table public.user_permissions (
  user_id        uuid not null references public.profiles(id) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  granted        boolean not null,            -- true = grant, false = explicit deny
  granted_by     uuid references public.profiles(id),
  created_at     timestamptz not null default now(),
  primary key (user_id, permission_key)
);

-- ---------------------------------------------------------------------
-- System settings (key/value)
-- ---------------------------------------------------------------------
create table public.system_settings (
  key        text primary key,
  value      jsonb not null,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

insert into public.system_settings (key, value) values
  ('environment',        '"production"'),
  ('super_admin_email',  '"mustyjabo@gmail.com"'),
  ('organisation',       '{"name":"RefundPro","legal_name":"RefundPro Tax Refund Services","address":"Lagos, Nigeria","logo_url":null}'),
  ('branding',           '{"primary":"#0B1F3A","secondary":"#059669","report_header":"Confidential financial report","report_footer":"Generated by RefundPro"}'),
  ('locale',             '{"currency":"NGN","timezone":"Africa/Lagos","date_format":"DD/MM/YYYY"}'),
  ('security',           '{"session_idle_minutes":30,"require_mfa_for_finance":true}'),
  ('escalation',         '{"task_overdue_escalation_days":2}');

-- ---------------------------------------------------------------------
-- Request context helpers
-- ---------------------------------------------------------------------
create or replace function private.request_header(p_name text)
returns text language sql stable as $$
  select nullif(coalesce(current_setting('request.headers', true), '{}')::jsonb ->> p_name, '')
$$;

create or replace function private.client_ip()
returns text language sql stable as $$
  select split_part(coalesce(private.request_header('x-forwarded-for'), private.request_header('x-real-ip'), ''), ',', 1)
$$;

-- ---------------------------------------------------------------------
-- Authorisation helpers (SECURITY DEFINER, used by RLS)
-- ---------------------------------------------------------------------
create or replace function public.mfa_satisfied()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select (not p.require_mfa) or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
       from public.profiles p where p.id = auth.uid()),
    false)
$$;

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.status = 'active')
     and public.mfa_satisfied()
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_active_user()
     and exists (select 1 from public.profiles p where p.id = auth.uid() and p.user_type = 'staff')
$$;

create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_active_user() and exists (
    select 1 from public.profiles p join public.roles r on r.id = p.role_id
    where p.id = auth.uid() and r.key = 'super_admin')
$$;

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
  )
$$;

create or replace function public.my_permissions()
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(p.key order by p.sort), '{}')
  from public.permissions p where public.has_perm(p.key)
$$;

create or replace function private.require_perm(p_key text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_perm(p_key) then
    raise exception 'PERMISSION_DENIED: % required', p_key using errcode = '42501';
  end if;
end $$;

-- Change reason, carried into the audit log for the current transaction
create or replace function public.set_change_reason(p_reason text)
returns void language sql volatile as $$
  select set_config('app.change_reason', coalesce(p_reason, ''), true)::text, null::void
$$;

-- ---------------------------------------------------------------------
-- Reference numbers  e.g. COMP-2026-0001
-- ---------------------------------------------------------------------
create table public.reference_counters (
  prefix     text not null,
  year       int  not null,
  last_value int  not null default 0,
  primary key (prefix, year)
);

create or replace function public.next_reference(p_prefix text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_year int := extract(year from (now() at time zone 'Africa/Lagos'))::int;
  v_val  int;
begin
  insert into public.reference_counters as rc (prefix, year, last_value)
  values (p_prefix, v_year, 1)
  on conflict (prefix, year) do update set last_value = rc.last_value + 1
  returning last_value into v_val;
  return format('%s-%s-%s', p_prefix, v_year, lpad(v_val::text, 4, '0'));
end $$;

-- ---------------------------------------------------------------------
-- updated_at helper
-- ---------------------------------------------------------------------
create or replace function private.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create trigger profiles_touch before update on public.profiles
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------
-- Tamper-evident audit log (hash chained, append-only)
-- ---------------------------------------------------------------------
create table public.audit_logs (
  id             bigserial primary key,
  occurred_at    timestamptz not null default now(),
  actor_id       uuid,
  actor_email    text,
  action         text not null,
  table_name     text,
  record_id      text,
  company_id     uuid,
  old_data       jsonb,
  new_data       jsonb,
  changed_fields text[],
  reason         text,
  ip             text,
  user_agent     text,
  session_id     text,
  prev_hash      text,
  hash           text not null
);
create index audit_logs_occurred_idx on public.audit_logs (occurred_at desc);
create index audit_logs_record_idx   on public.audit_logs (table_name, record_id);
create index audit_logs_actor_idx    on public.audit_logs (actor_id);
create index audit_logs_company_idx  on public.audit_logs (company_id);

create or replace function private.audit_hash(r public.audit_logs)
returns text language sql immutable as $$
  select encode(extensions.digest(
    coalesce(r.prev_hash,'') || '|' || r.occurred_at::text || '|' || coalesce(r.actor_id::text,'') || '|' ||
    r.action || '|' || coalesce(r.table_name,'') || '|' || coalesce(r.record_id,'') || '|' ||
    coalesce(r.old_data::text,'') || '|' || coalesce(r.new_data::text,'') || '|' || coalesce(r.reason,''),
    'sha256'), 'hex')
$$;

create or replace function private.write_audit(
  p_action text, p_table text, p_record text, p_company uuid,
  p_old jsonb, p_new jsonb, p_changed text[], p_reason text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  r public.audit_logs;
begin
  -- serialise writers so the hash chain is linear
  perform pg_advisory_xact_lock(hashtext('refundpro_audit_chain'));
  r.occurred_at    := clock_timestamp();
  r.actor_id       := auth.uid();
  r.actor_email    := (select email from public.profiles where id = auth.uid());
  r.action         := p_action;
  r.table_name     := p_table;
  r.record_id      := p_record;
  r.company_id     := p_company;
  r.old_data       := p_old;
  r.new_data       := p_new;
  r.changed_fields := p_changed;
  r.reason         := coalesce(nullif(p_reason,''), nullif(current_setting('app.change_reason', true), ''));
  r.ip             := private.client_ip();
  r.user_agent     := private.request_header('user-agent');
  r.session_id     := auth.jwt() ->> 'session_id';
  r.prev_hash      := (select hash from public.audit_logs order by id desc limit 1);
  r.hash           := private.audit_hash(r);
  insert into public.audit_logs (occurred_at, actor_id, actor_email, action, table_name, record_id, company_id,
                                 old_data, new_data, changed_fields, reason, ip, user_agent, session_id, prev_hash, hash)
  values (r.occurred_at, r.actor_id, r.actor_email, r.action, r.table_name, r.record_id, r.company_id,
          r.old_data, r.new_data, r.changed_fields, r.reason, r.ip, r.user_agent, r.session_id, r.prev_hash, r.hash);
end $$;

-- Generic row-change trigger
create or replace function private.audit_row()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  v_changed text[];
  v_rec jsonb := coalesce(v_new, v_old);
  v_company uuid;
begin
  if tg_op = 'UPDATE' then
    select array_agg(k) into v_changed
    from jsonb_object_keys(v_new) k
    where k not in ('updated_at') and (v_old -> k) is distinct from (v_new -> k);
    if v_changed is null then return new; end if;  -- no-op update
  end if;
  begin
    v_company := case when tg_table_name = 'companies' then (v_rec ->> 'id')::uuid
                      else (v_rec ->> 'company_id')::uuid end;
  exception when others then v_company := null;
  end;
  perform private.write_audit(lower(tg_op), tg_table_name, v_rec ->> 'id', v_company, v_old, v_new, v_changed);
  return coalesce(new, old);
end $$;

-- Append-only enforcement
create or replace function private.block_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'IMMUTABLE: % rows cannot be modified or deleted', tg_table_name using errcode = '42501';
end $$;

create trigger audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function private.block_mutation();
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function private.block_mutation();

-- Verify hash chain; returns the first broken id or null when intact
create or replace function public.verify_audit_chain()
returns bigint language plpgsql stable security definer set search_path = '' as $$
declare
  r public.audit_logs;
  v_prev text := null;
begin
  perform private.require_perm('view_audit_logs');
  for r in select * from public.audit_logs order by id loop
    if r.prev_hash is distinct from v_prev or r.hash <> private.audit_hash(r) then
      return r.id;
    end if;
    v_prev := r.hash;
  end loop;
  return null;
end $$;

-- Application-level events (login, download, export ...)
create or replace function public.log_event(p_action text, p_table text default null, p_record text default null,
                                            p_company uuid default null, p_details jsonb default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_action !~ '^[a-z_.]{3,60}$' then raise exception 'invalid action'; end if;
  perform private.write_audit(p_action, p_table, p_record, p_company, null, p_details, null);
end $$;

create trigger profiles_audit after insert or update or delete on public.profiles
  for each row execute function private.audit_row();
create trigger user_permissions_audit after insert or update or delete on public.user_permissions
  for each row execute function private.audit_row();
create trigger role_permissions_audit after insert or update or delete on public.role_permissions
  for each row execute function private.audit_row();
create trigger roles_audit after insert or update or delete on public.roles
  for each row execute function private.audit_row();
create trigger settings_audit after insert or update or delete on public.system_settings
  for each row execute function private.audit_row();

-- ---------------------------------------------------------------------
-- Profile bootstrap from auth.users
--   * Public sign-up is disabled; users arrive by admin invitation.
--   * The configured super-admin email becomes Super Admin only while no
--     Super Admin exists (secure first activation).
-- ---------------------------------------------------------------------
create or replace function private.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_sa_email text := (select value #>> '{}' from public.system_settings where key = 'super_admin_email');
  v_role uuid;
  v_is_sa boolean := false;
begin
  if lower(new.email) = lower(v_sa_email) and not exists (
       select 1 from public.profiles p join public.roles r on r.id = p.role_id where r.key = 'super_admin') then
    v_is_sa := true;
    v_role := (select id from public.roles where key = 'super_admin');
  else
    v_role := (select id from public.roles where key = 'read_only');
  end if;

  insert into public.profiles (id, email, full_name, role_id, status, all_companies, require_mfa, dashboard)
  values (new.id, lower(new.email),
          coalesce(new.raw_user_meta_data ->> 'full_name', case when v_is_sa then 'Super Admin' end),
          v_role, 'invited', v_is_sa, v_is_sa, case when v_is_sa then 'executive' else 'staff' end)
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_auth_user();

-- Invited users become active once they confirm their email / set a password
create or replace function private.handle_auth_user_confirmed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is not null and old.email_confirmed_at is null then
    update public.profiles set status = 'active' where id = new.id and status = 'invited';
  end if;
  return new;
end $$;

create trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users
  for each row execute function private.handle_auth_user_confirmed();

-- Users may only update a few of their own profile fields
create or replace function private.guard_profile_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.has_perm('manage_users') then
    -- Only a super admin may grant or remove super admin
    if auth.uid() is not null and not public.is_super_admin() and (
         new.role_id is distinct from old.role_id and (
           (select key from public.roles where id = new.role_id) = 'super_admin' or
           (select key from public.roles where id = old.role_id) = 'super_admin')) then
      raise exception 'Only a Super Admin can change Super Admin role assignments' using errcode = '42501';
    end if;
    if auth.uid() is not null and new.id = auth.uid() and new.status <> 'active' then
      raise exception 'You cannot suspend your own account' using errcode = '42501';
    end if;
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

create trigger profiles_guard before update on public.profiles
  for each row execute function private.guard_profile_update();

-- Keep user_type / dashboard consistent with role when the role changes
create or replace function private.sync_profile_role()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r public.roles;
begin
  if tg_op = 'INSERT' or new.role_id is distinct from old.role_id then
    select * into r from public.roles where id = new.role_id;
    if found then
      new.user_type := r.user_type;
      if tg_op = 'UPDATE' and new.dashboard = old.dashboard then
        new.dashboard := r.default_dashboard;
      end if;
    end if;
  end if;
  return new;
end $$;

create trigger profiles_sync_role before insert or update of role_id on public.profiles
  for each row execute function private.sync_profile_role();
