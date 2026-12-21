\set SA   '\'00000000-0000-0000-0000-00000000000a\''
\set CASE '\'00000000-0000-0000-0000-00000000000e\''
select test.login(:SA);
select public.update_with_reason('refund_applications', test.id('app'), '{"applied_amount_kobo": 11500000000}', 'Corrected per acknowledgement letter');
select test.expect_error($$select public.update_with_reason('refund_applications', test.id('app'), '{"applied_amount_kobo": 1}', '')$$, 'reason');
select test.expect_error($$select public.update_with_reason('refund_applications', test.id('app'), '{"id": "00000000-0000-0000-0000-000000000000"}', 'attack')$$, 'Protected');
select test.expect_error($$select public.update_with_reason('audit_logs', test.id('app'), '{}', 'attack')$$, 'not editable');
select test.logout();
do $$ begin
  perform test.eq((select applied_amount_kobo from public.refund_applications where id = test.id('app')), 11500000000::bigint, 'patched');
  perform test.eq((select reason from public.audit_logs where table_name = 'refund_applications' and 'applied_amount_kobo' = any(changed_fields) order by id desc limit 1),
                  'Corrected per acknowledgement letter', 'reason captured with old/new values');
end $$;
-- RLS still applies: the case officer cannot edit a company outside their assignment
select test.login(:CASE);
select test.expect_error($$select public.update_with_reason('companies', test.id('bravo'), '{"name":"Hijack"}', 'not mine')$$, 'not found or not editable');
select test.logout();
