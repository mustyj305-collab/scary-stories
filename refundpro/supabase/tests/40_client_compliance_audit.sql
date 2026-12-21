-- Client portal isolation, government-payment compliance, documents, chat,
-- tasks, scheduled jobs and the tamper-evident audit trail.
\set SA     '\'00000000-0000-0000-0000-00000000000a\''
\set ADMIN  '\'00000000-0000-0000-0000-00000000000b\''
\set FIN    '\'00000000-0000-0000-0000-00000000000c\''
\set OPS    '\'00000000-0000-0000-0000-00000000000d\''
\set CASE   '\'00000000-0000-0000-0000-00000000000e\''
\set CLIENT '\'00000000-0000-0000-0000-00000000000f\''
\set IAUD   '\'00000000-0000-0000-0000-000000000010\''

-- Make an approved-for-client document and a disclosed deduction
select test.login(:SA);
do $$
declare d uuid;
begin
  insert into public.documents (company_id, folder_id, name, mime_type, size_bytes, storage_path, client_visible)
  values (test.id('alpha'), (select id from public.folders where company_id = test.id('alpha') and name like '15.%'),
          'Client statement Feb 2026.pdf', 'application/pdf', 2000, 'a/b.pdf', true) returning id into d;
  perform test.put('client_doc', d);
  insert into public.documents (company_id, folder_id, name, mime_type, size_bytes, storage_path, is_confidential)
  values (test.id('alpha'), (select id from public.folders where company_id = test.id('alpha') and name like '16.%'),
          'Internal split.xlsx', 'application/vnd.ms-excel', 2000, 'a/c.xlsx', true) returning id into d;
  perform test.put('conf_doc', d);
  update public.financial_allocations set disclose_to_client = true where application_id = test.id('app') and category = 'auditor' and status <> 'cancelled';
end $$;
select test.logout();

-- Client sees only their own, minimal data ------------------------------------------
select test.login(:CLIENT);
do $$
declare r record;
begin
  perform test.eq((select count(*) from public.companies), 0::bigint, 'client cannot read companies table');
  perform test.eq((select count(*) from public.refund_applications), 0::bigint, 'client cannot read applications');
  perform test.eq((select count(*) from public.financial_allocations), 0::bigint, 'client cannot read allocations');
  perform test.eq((select count(*) from public.facilitators), 0::bigint, 'client cannot read facilitators');
  perform test.eq((select count(*) from public.messages), 0::bigint, 'client cannot read chat');
  perform test.eq((select count(*) from public.v_application_financials), 0::bigint, 'client cannot read financial view');
  select * into r from public.client_applications();
  perform test.eq(r.company_name, 'Alpha Industries Ltd', 'client sees own company');
  perform test.eq(r.net_client_entitlement_kobo, 5000000000::bigint, 'client entitlement');
  perform test.eq(r.service_charges_kobo, 5000000000::bigint, 'agreed service charges');
  perform test.eq(r.paid_to_client_kobo, 0::bigint, 'nothing paid to client yet');
  perform test.eq(jsonb_array_length(r.disclosed_deductions), 1, 'only disclosed deductions listed');
  perform test.eq(r.disclosed_deductions::text like '%Internal%', false, 'no internal facilitator in client data');
  perform test.eq((select count(*) from public.client_applications()), 1::bigint, 'one application');
  perform test.eq((select count(*) from public.client_documents()), 1::bigint, 'only client-visible documents');
  perform test.eq(public.can_view_document(test.id('conf_doc')), false, 'confidential doc hidden from client');
  perform test.eq(public.can_view_document(test.id('client_doc'), true), true, 'client can download approved doc');
  perform test.eq((select count(*) from public.client_timeline(test.id('app'))), 17::bigint, 'timeline');
  perform test.expect_error($q$select public.dashboard_summary('{}')$q$, 'PERMISSION_DENIED');
  perform test.expect_error($q$select * from public.client_applications('00000000-0000-0000-0000-00000000000e')$q$, 'PERMISSION_DENIED');
end $$;
select test.logout();

-- Preview as client (admin) returns the same rows
select test.login(:ADMIN);
do $$ begin
  perform test.eq((select count(*) from public.client_applications('00000000-0000-0000-0000-00000000000f')), 1::bigint, 'preview as client');
  -- administrators without clearance cannot see the confidential document
  perform test.eq(public.can_view_document(test.id('conf_doc')), false, 'admin without clearance blocked from confidential doc');
end $$;
select test.logout();

-- Internal auditor has clearance and audit access
select test.login(:IAUD);
do $$ begin
  perform test.eq(public.can_view_document(test.id('conf_doc')), true, 'auditor with clearance sees confidential doc');
  perform test.eq((select count(*) > 0 from public.audit_logs), true, 'auditor reads audit logs');
  perform test.eq(public.verify_audit_chain(), null::bigint, 'audit hash chain intact');
end $$;
select test.logout();

-- Restricted document: only listed users
select test.login(:SA);
update public.documents set restricted = true where id = test.id('client_doc');
insert into public.document_permissions (document_id, user_id, can_view, can_download) values (test.id('client_doc'), :OPS, true, false);
select test.logout();
select test.login(:OPS);
do $$ begin
  perform test.eq(public.can_view_document(test.id('client_doc')), true, 'listed user can view');
  perform test.eq(public.can_view_document(test.id('client_doc'), true), false, 'listed user without download right');
end $$;
select test.logout();
select test.login(:CASE);
do $$ begin perform test.eq(public.can_view_document(test.id('client_doc')), false, 'unlisted user blocked'); end $$;
select test.logout();

-- Government payments need compliance -------------------------------------------------
select test.login(:SA);
do $$
declare p uuid; e uuid; rard uuid;
begin
  insert into public.service_providers (name, provider_type, service_type) values ('Federal Revenue Office', 'government', 'Statutory charge')
  returning id into p;
  select id into rard from public.financial_allocations where application_id = test.id('app') and category = 'rard' and status <> 'cancelled';
  -- direct posting to a government beneficiary without engagement is refused
  perform test.expect_error(format($q$select public.post_transaction('{"category":"statutory_payment","amount_kobo":100,"bank_account_id":"%s","beneficiary_id":"%s"}')$q$,
                            test.id('bank1'), (select beneficiary_id from public.service_providers where id = p)), 'COMPLIANCE');
  insert into public.provider_engagements (provider_id, company_id, allocation_id, service_description, agreed_fee_kobo)
  values (p, test.id('alpha'), rard, 'Statutory processing charge', 1000000) returning id into e;
  perform test.eq((select compliance_status from public.provider_engagements where id = e), 'pending_review', 'gov engagement flagged for review');
  perform test.eq((select count(*) from public.v_financial_alerts where code = 'compliance'), 1::bigint, 'compliance alert');
  perform test.expect_error(format($q$update public.provider_engagements set approval_status = 'approved' where id = '%s'$q$, e), 'COMPLIANCE');
  perform test.expect_error(format($q$update public.provider_engagements set compliance_status = 'cleared' where id = '%s'$q$, e), 'legal basis');
  update public.provider_engagements set legal_basis = 'Finance Act s.12', official_invoice_ref = 'GOV/INV/2026/77',
         official_payment_channel = 'Remita RRR 1234-5678', beneficiary_verified = true, compliance_status = 'cleared' where id = e;
  update public.provider_engagements set approval_status = 'approved' where id = e;
  perform test.eq((select approved_by from public.provider_engagements where id = e), '00000000-0000-0000-0000-00000000000a'::uuid, 'engagement approved');
end $$;
select test.logout();

-- Chat & tasks -------------------------------------------------------------------------
select test.login(:OPS);
do $$
declare m uuid; t uuid;
begin
  insert into public.messages (room_id, body, mentions) values ((select id from public.chat_rooms where name = 'General'),
        'Please chase GD office for Alpha', array['00000000-0000-0000-0000-00000000000e'::uuid]) returning id into m;
  t := public.message_to_task(m, '00000000-0000-0000-0000-00000000000e', (now() at time zone 'Africa/Lagos')::date - 5, 'high');
  perform test.put('task', t);
  -- management room is private
  perform test.eq(public.can_access_room((select id from public.chat_rooms where name = 'Management')), false, 'management room private');
end $$;
select test.logout();
do $$ begin
  perform test.eq((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-00000000000e' and kind = 'mention'), 1::bigint, 'mention notification');
  perform test.eq((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-00000000000e' and kind = 'task'), 1::bigint, 'task assignment notification');
end $$;

-- Scheduled jobs: overdue task, escalation, SLA breach
update public.application_stages set expected_completion_date = current_date - 3 where application_id = test.id('app') and stage_no = 2;
do $$
declare r jsonb := public.run_scheduled_jobs();
begin
  perform test.eq((r->>'overdue_tasks')::int, 1, 'overdue task notified');
  perform test.eq((r->>'escalations')::int >= 1, true, 'escalated to management');
  perform test.eq((r->>'sla')::int >= 1, true, 'SLA breach notified');
  perform test.eq((select status from public.application_stages where application_id = test.id('app') and stage_no = 2), 'delayed', 'stage marked delayed');
  r := public.run_scheduled_jobs();
  perform test.eq((r->>'overdue_tasks')::int, 0, 'no duplicate notifications');
end $$;

-- Audit trail -----------------------------------------------------------------------------
do $$ begin
  perform test.eq((select count(*) from public.audit_logs where table_name = 'transactions' and action = 'update'
                   and reason = 'Paid to wrong account; bank recalled funds'), 1::bigint, 'reversal reason captured');
  perform test.eq((select ip from public.audit_logs where table_name = 'companies' limit 1), '10.0.0.1', 'IP captured');
  perform test.eq((select count(*) from public.audit_logs where table_name = 'financial_allocations' and 'override_kobo' = any(changed_fields)) >= 2, true, 'override changes audited');
end $$;
select test.expect_error($$update public.audit_logs set reason = 'tampered' where id = 1$$, 'IMMUTABLE');
select test.expect_error($$delete from public.audit_logs$$, 'IMMUTABLE');
select test.expect_error($$truncate public.audit_logs$$, 'IMMUTABLE');

-- Demo clear refuses outside a demo environment
select test.expect_error($$select public.admin_clear_demo_data()$$, 'demo');
