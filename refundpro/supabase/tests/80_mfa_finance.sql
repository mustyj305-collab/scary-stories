-- Confidential finance requires an MFA-verified session while the policy is on
\set SA    '\'00000000-0000-0000-0000-00000000000a\''
\set ADMIN '\'00000000-0000-0000-0000-00000000000b\''
\set IAUD  '\'00000000-0000-0000-0000-000000000010\''

select test.login(:IAUD, 'aal2');
do $q$ begin perform test.eq(public.has_perm('view_confidential_finance'), true, 'auditor with MFA sees confidential finance'); end $q$;
select test.login(:IAUD, 'aal1');
do $q$ begin
  perform test.eq(public.has_perm('view_confidential_finance'), false, 'no MFA -> no confidential finance');
  perform test.eq(public.has_perm('view'), true, 'other permissions unaffected');
  perform test.eq((select count(*) from public.financial_allocations where is_confidential), 0::bigint, 'confidential allocations hidden without MFA');
end $q$;

-- An administrator with manage_settings cannot switch the policy off
select test.login(:ADMIN);
select test.expect_error($$update public.system_settings set value = value || '{"require_mfa_for_finance": false}' where key = 'security'$$, 'only the Super Admin');
-- ...but can still change other security settings
update public.system_settings set value = value || '{"session_idle_minutes": 20}' where key = 'security';

-- The Super Admin can; the rule then no longer applies
select test.login(:SA);
update public.system_settings set value = value || '{"require_mfa_for_finance": false}' where key = 'security';
select test.login(:IAUD, 'aal1');
do $q$ begin perform test.eq(public.has_perm('view_confidential_finance'), true, 'policy off -> role permission applies'); end $q$;
select test.login(:SA);
update public.system_settings set value = value || '{"require_mfa_for_finance": true}' where key = 'security';
