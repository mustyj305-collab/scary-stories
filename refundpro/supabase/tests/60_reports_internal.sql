-- Report register, report templates and confidential internal notes
\set SA     '\'00000000-0000-0000-0000-00000000000a\''
\set ADMIN  '\'00000000-0000-0000-0000-00000000000b\''
\set FIN    '\'00000000-0000-0000-0000-00000000000c\''
\set CASE   '\'00000000-0000-0000-0000-00000000000e\''
\set CLIENT '\'00000000-0000-0000-0000-00000000000f\''

-- Internal notes: clearance only
select test.login(:SA);
insert into public.internal_finance_notes (company_id, body) values (test.id('alpha'), 'Management commission agreed at board meeting');
select test.login(:ADMIN);     -- administrator has no confidential clearance
do $q$ begin perform test.eq((select count(*) from public.internal_finance_notes), 0::bigint, 'admin cannot read internal notes'); end $q$;
select test.expect_error($$insert into public.internal_finance_notes (body) values ('x')$$, 'row-level security');
select test.login(:SA);
select test.expect_error($$update public.internal_finance_notes set body = 'changed'$$, 'IMMUTABLE|permission denied');
select test.expect_error($$delete from public.internal_finance_notes$$, 'IMMUTABLE|permission denied');

-- Report templates: only manage_settings may change, clients cannot read
select test.login(:SA);
update public.report_templates set header_text = 'RefundPro Ltd' where key = 'client_statement';
select test.login(:CASE);
update public.report_templates set header_text = 'hijack' where key = 'client_statement';
select test.login(:SA);
do $q$ begin perform test.eq((select header_text from public.report_templates where key = 'client_statement'), 'RefundPro Ltd', 'template not changed by case officer'); end $q$;
select test.login(:CLIENT);
do $q$ begin perform test.eq((select count(*) from public.report_templates), 0::bigint, 'client cannot list templates'); end $q$;

-- Report register: append-only, own rows; generated_by cannot be forged
select test.login(:FIN);
insert into public.reports (template_key, title, format) values ('bank_transactions', 'Bank report', 'pdf');
select test.expect_error($$insert into public.reports (template_key, title, format, generated_by) values ('bank_transactions', 'x', 'pdf', '00000000-0000-0000-0000-00000000000a')$$, 'row-level security');
select test.expect_error($$update public.reports set title = 'x'$$, 'IMMUTABLE|permission denied');
select test.login(:CLIENT);   -- clients may log their own statement downloads but cannot see others' reports
insert into public.reports (template_key, title, format) values ('client_statement', 'My statement', 'pdf');
do $q$ begin perform test.eq((select count(*) from public.reports), 1::bigint, 'client sees only own report'); end $q$;

-- anon can execute no public function and read no public table/view
select test.logout();
do $q$ begin
  perform test.eq(has_function_privilege('anon', 'public.update_with_reason(text,uuid,jsonb,text)', 'execute'), false, 'anon cannot call update_with_reason');
  perform test.eq(has_function_privilege('anon', 'public.post_transaction(jsonb)', 'execute'), false, 'anon cannot post');
  perform test.eq(has_table_privilege('anon', 'public.v_allocations', 'select'), false, 'anon cannot read v_allocations');
  perform test.eq(has_table_privilege('anon', 'public.reports', 'select'), false, 'anon cannot read reports');
  perform test.eq((select count(*) from information_schema.routine_privileges where grantee in ('anon','PUBLIC') and routine_schema = 'public'), 0::bigint, 'no public function executable by anon/PUBLIC');
end $q$;
