-- Test helpers and fixture users
create schema if not exists test;
grant usage on schema test to authenticated;

create or replace function test.login(p_user uuid, p_aal text default 'aal2') returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'aal', p_aal, 'role', 'authenticated',
                                                             'session_id', gen_random_uuid())::text, false);
  perform set_config('request.headers', '{"x-forwarded-for":"10.0.0.1","user-agent":"sql-test"}', false);
  execute 'set role authenticated';
end $$;

create or replace function test.logout() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', false);
end $$;

create or replace function test.expect_error(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  begin
    set constraints all immediate;
    execute p_sql;
    set constraints all deferred;
  exception when others then
    set constraints all deferred;
    if sqlerrm !~* p_pattern then
      raise exception 'expected error matching "%" but got: %', p_pattern, sqlerrm;
    end if;
    return;
  end;
  raise exception 'expected error matching "%" but statement succeeded: %', p_pattern, p_sql;
end $$;

create or replace function test.eq(p_actual anyelement, p_expected anyelement, p_label text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception 'ASSERTION FAILED [%]: expected %, got %', p_label, p_expected, p_actual;
  end if;
end $$;

grant execute on all functions in schema test to authenticated;

create table test.ids (k text primary key, v uuid);
grant select, insert, update on test.ids to authenticated;
create or replace function test.id(k text) returns uuid language sql stable as $$ select v from test.ids where ids.k = id.k $$;
create or replace function test.put(k text, v uuid) returns uuid language sql as $$
  insert into test.ids values (k, v) on conflict (k) do update set v = excluded.v returning v $$;
grant execute on all functions in schema test to authenticated;

-- Users -----------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'mustyjabo@gmail.com', '{}'),
  ('00000000-0000-0000-0000-00000000000b', 'admin@example.test', '{"full_name":"Ada Admin"}'),
  ('00000000-0000-0000-0000-00000000000c', 'finance@example.test', '{"full_name":"Femi Finance"}'),
  ('00000000-0000-0000-0000-00000000000d', 'ops@example.test', '{"full_name":"Ola Ops"}'),
  ('00000000-0000-0000-0000-00000000000e', 'case@example.test', '{"full_name":"Chi Case"}'),
  ('00000000-0000-0000-0000-00000000000f', 'client@example.test', '{"full_name":"Kemi Client"}'),
  ('00000000-0000-0000-0000-000000000010', 'auditor@example.test', '{"full_name":"Ifeanyi Internal"}'),
  ('00000000-0000-0000-0000-000000000011', 'evil@example.test', '{"full_name":"Should Not Be Admin"}');

-- Email confirmation activates invited users
update auth.users set email_confirmed_at = now();

do $$
begin
  perform test.eq((select r.key from public.profiles p join public.roles r on r.id = p.role_id
                   where p.email = 'mustyjabo@gmail.com'), 'super_admin', 'bootstrap super admin');
  perform test.eq((select status from public.profiles where email = 'mustyjabo@gmail.com'), 'active', 'activated on confirm');
  perform test.eq((select require_mfa from public.profiles where email = 'mustyjabo@gmail.com'), true, 'super admin requires MFA');
  perform test.eq((select r.key from public.profiles p join public.roles r on r.id = p.role_id
                   where p.email = 'admin@example.test'), 'read_only', 'invited users default to read-only');
end $$;

-- A second account with the bootstrap e-mail cannot appear, and once a super
-- admin exists, no other account becomes super admin automatically.
update public.system_settings set value = '"evil@example.test"' where key = 'super_admin_email';
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000012', 'evil2@example.test');
do $$ begin
  perform test.eq((select count(*) from public.profiles p join public.roles r on r.id = p.role_id where r.key = 'super_admin'), 1::bigint, 'single bootstrap');
end $$;
update public.system_settings set value = '"mustyjabo@gmail.com"' where key = 'super_admin_email';

-- Role assignment as the super admin
select test.login('00000000-0000-0000-0000-00000000000a');
update public.profiles set role_id = (select id from public.roles where key = 'administrator'), all_companies = true where email = 'admin@example.test';
update public.profiles set role_id = (select id from public.roles where key = 'finance_officer'), all_companies = true where email = 'finance@example.test';
update public.profiles set role_id = (select id from public.roles where key = 'operations_manager'), all_companies = true where email = 'ops@example.test';
update public.profiles set role_id = (select id from public.roles where key = 'case_officer') where email = 'case@example.test';
update public.profiles set role_id = (select id from public.roles where key = 'client') where email = 'client@example.test';
update public.profiles set role_id = (select id from public.roles where key = 'internal_auditor'), all_companies = true where email = 'auditor@example.test';
-- the finance officer also may approve (for the multi-level test we rely on admin/ops though)
select test.logout();

do $$ begin
  perform test.eq((select user_type from public.profiles where email = 'client@example.test'), 'client', 'client user_type synced from role');
  perform test.eq((select dashboard from public.profiles where email = 'client@example.test'), 'client', 'client dashboard');
end $$;

-- An administrator cannot promote anyone to super admin
select test.login('00000000-0000-0000-0000-00000000000b');
select test.expect_error($$update public.profiles set role_id = (select id from public.roles where key = 'super_admin') where email = 'ops@example.test'$$, 'Only a Super Admin');
-- and cannot grant confidential finance clearance
select test.expect_error($$insert into public.user_permissions (user_id, permission_key, granted) values ('00000000-0000-0000-0000-00000000000e','view_confidential_finance', true)$$, 'row-level security');
select test.logout();

-- Users cannot escalate their own profile
select test.login('00000000-0000-0000-0000-00000000000e');
select test.expect_error($$update public.profiles set all_companies = true where id = auth.uid()$$, 'only change your name');
update public.profiles set phone = '+2348000000000' where id = auth.uid();
select test.logout();
