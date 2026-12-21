-- Super Admin protection and audit of document access
\set SA     '\'00000000-0000-0000-0000-00000000000a\''
\set ADMIN  '\'00000000-0000-0000-0000-00000000000b\''
\set CASE   '\'00000000-0000-0000-0000-00000000000e\''
\set CLIENT '\'00000000-0000-0000-0000-00000000000f\''

-- An administrator (manage_users) cannot touch the Super Admin account
select test.login(:ADMIN);
select test.expect_error($$update public.profiles set status = 'suspended' where id = '00000000-0000-0000-0000-00000000000a'$$, 'Only a Super Admin');
select test.expect_error($$update public.profiles set require_mfa = false where id = '00000000-0000-0000-0000-00000000000a'$$, 'Only a Super Admin');
select test.expect_error($$insert into public.user_permissions (user_id, permission_key, granted) values ('00000000-0000-0000-0000-00000000000a', 'view', false)$$, 'Only a Super Admin');
select test.expect_error($$select public.admin_revoke_sessions('00000000-0000-0000-0000-00000000000a', 'attempt')$$, 'PERMISSION_DENIED');
-- ...cannot promote itself or anyone to Super Admin, nor change its own role
select test.expect_error($$update public.profiles set role_id = (select id from public.roles where key = 'super_admin') where id = '00000000-0000-0000-0000-00000000000e'$$, 'Only a Super Admin');
select test.expect_error($$update public.profiles set role_id = (select id from public.roles where key = 'finance_officer') where id = '00000000-0000-0000-0000-00000000000b'$$, 'own role');
-- ...but can manage ordinary staff, and cannot give a client all-company access
update public.profiles set require_mfa = true where id = '00000000-0000-0000-0000-00000000000e';
update public.profiles set all_companies = true where id = '00000000-0000-0000-0000-00000000000f';
select test.login(:SA);
do $q$ begin
  perform test.eq((select require_mfa from public.profiles where id = '00000000-0000-0000-0000-00000000000e'), true, 'admin manages staff');
  perform test.eq((select all_companies from public.profiles where id = '00000000-0000-0000-0000-00000000000f'), false, 'client never all-companies');
end $q$;
update public.profiles set require_mfa = false where id = '00000000-0000-0000-0000-00000000000e';

-- Suspension takes effect immediately in the database
update public.profiles set status = 'suspended' where id = '00000000-0000-0000-0000-00000000000e';
select test.login(:CASE);
do $q$ begin perform test.eq(public.has_perm('view'), false, 'suspended user has no permissions'); end $q$;
do $q$ begin perform test.eq((select count(*) from public.companies), 0::bigint, 'suspended user sees no companies'); end $q$;
select test.login(:SA);
update public.profiles set status = 'active' where id = '00000000-0000-0000-0000-00000000000e';

-- Document downloads land in the hash-chained audit log
insert into public.document_events (document_id, event, details) values (test.id('client_doc'), 'download', '{"version":1}');
do $q$ begin
  perform test.eq((select count(*) from public.audit_logs where action = 'document.download' and record_id = test.id('client_doc')::text), 1::bigint, 'download audited');
  perform test.eq(public.verify_audit_chain(), null::bigint, 'audit chain intact');
end $q$;
select test.logout();

-- Only a Super Admin grants confidential clearance (role or override); no self-escalation
select test.login(:ADMIN);
select test.expect_error($$insert into public.role_permissions (role_id, permission_key) select id, 'view_confidential_finance' from public.roles where key = 'administrator'$$, 'row-level security');
select test.expect_error($$insert into public.user_permissions (user_id, permission_key, granted) values ('00000000-0000-0000-0000-00000000000e', 'view_confidential_finance', true)$$, 'row-level security');
select test.expect_error($$insert into public.user_permissions (user_id, permission_key, granted) values ('00000000-0000-0000-0000-00000000000b', 'manage_settings', true)$$, 'row-level security');
insert into public.user_permissions (user_id, permission_key, granted) values ('00000000-0000-0000-0000-00000000000e', 'export', false);
select test.login(:CASE);
do $q$ begin perform test.eq(public.has_perm('export'), false, 'explicit deny overrides role'); end $q$;
select test.login(:SA);
delete from public.user_permissions where user_id = '00000000-0000-0000-0000-00000000000e' and permission_key = 'export';
select test.logout();

-- Production cannot be relabelled as demo from the application, even by the Super Admin
select test.login(:SA);
update public.system_settings set value = '"demo"' where key = 'environment';
do $q$ begin perform test.eq((select value #>> '{}' from public.system_settings where key = 'environment'), 'production', 'environment locked'); end $q$;
select test.expect_error($$select public.admin_clear_demo_data()$$, 'permission denied|demo');
select test.logout();
