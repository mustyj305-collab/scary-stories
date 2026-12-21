-- Maker-checker payments, ledger integrity, reversals, transfers, dashboard
\set SA     '\'00000000-0000-0000-0000-00000000000a\''
\set ADMIN  '\'00000000-0000-0000-0000-00000000000b\''
\set FIN    '\'00000000-0000-0000-0000-00000000000c\''
\set OPS    '\'00000000-0000-0000-0000-00000000000d\''
\set CASE   '\'00000000-0000-0000-0000-00000000000e\''

-- Finance officer (maker) raises ₦4,000,000 for Facilitator A -----------------
select test.login(:FIN);
do $$
declare r uuid;
begin
  insert into public.payment_requests (beneficiary_id, beneficiary_name, amount_kobo, purpose, category,
                                       facilitator_assignment_id, source_bank_account_id)
  values ((select beneficiary_id from public.facilitators where id = test.id('facA')), 'x', 400000000,
          'Facilitation fee per agreement', 'facilitator_payment', test.id('assignA'), test.id('bank1'))
  returning id into r;
  perform test.put('req', r);
  perform test.eq((select reference ~ '^PAY-\d{4}-0001$' from public.payment_requests where id = r), true, 'PAY reference');
  perform test.eq((select beneficiary_name from public.payment_requests where id = r), 'Facilitator A', 'beneficiary snapshot');
  perform test.eq((select account_number_last4 from public.payment_requests where id = r), '1111', 'bank snapshot');
  -- status cannot be forced
  perform test.expect_error(format($q$update public.payment_requests set status = 'approved' where id = '%s'$q$, r), 'workflow functions');
  perform public.submit_payment_request(r);
  perform test.eq((select status from public.payment_requests where id = r), 'awaiting_approval', 'submitted');
  perform test.eq((select required_levels from public.payment_requests where id = r), 2, 'two levels for ₦1m–₦10m');
  -- submitted request is locked
  perform test.expect_error(format($q$update public.payment_requests set amount_kobo = 1 where id = '%s'$q$, r), 'cannot be edited');
end $$;
-- maker cannot approve (finance officer lacks approve permission anyway)
select test.expect_error($$select public.decide_payment_request(test.id('req'), 'approved', 'ok')$$, 'PERMISSION_DENIED');
select test.logout();

-- Give the finance officer approve permission: still cannot approve own request
select test.login(:SA);
insert into public.user_permissions (user_id, permission_key, granted) values (:FIN, 'approve', true);
select test.logout();
select test.login(:FIN);
select test.expect_error($$select public.decide_payment_request(test.id('req'), 'approved', 'ok')$$, 'SEGREGATION_OF_DUTIES');
select test.logout();

-- Level 1: operations manager
select test.login(:OPS);
select public.decide_payment_request(test.id('req'), 'approved', 'Checked agreement');
-- same person cannot approve level 2
select test.expect_error($$select public.decide_payment_request(test.id('req'), 'approved', 'again')$$, 'different approver');
select test.logout();
-- Level 2: administrator
select test.login(:ADMIN);
select public.decide_payment_request(test.id('req'), 'approved', 'Approved for payment');
do $$ begin
  perform test.eq((select status from public.payment_requests where id = test.id('req')), 'approved', 'fully approved');
  perform test.eq((select count(*) from public.payment_approvals where request_id = test.id('req')), 2::bigint, 'two approvals recorded');
end $$;
select test.expect_error($$delete from public.payment_approvals$$, 'permission denied|IMMUTABLE');
select test.logout();

-- Pay ---------------------------------------------------------------------------
select test.login(:FIN);
do $$
declare t uuid; r2 uuid;
begin
  t := public.record_payment(test.id('req'), jsonb_build_object('bank_reference','ZEN-OUT-0001','session_id','000015260211000001',
                                                                 'transfer_charges_kobo', 5375, 'txn_date', '2026-02-11T09:00:00+01'));
  perform test.put('pay1', t);
  perform test.eq((select status from public.payment_requests where id = test.id('req')), 'paid', 'request paid');
  perform test.eq((select outstanding_kobo from public.v_facilitator_statement where assignment_id = test.id('assignA')), 0::bigint, 'facilitator A settled');
  perform test.eq(public.bank_ledger_balance(test.id('bank1')), 10050000000 - 400000000 - 5375, 'bank after payment and charges');
  -- duplicate request for the same (fully paid) assignment is refused
  insert into public.payment_requests (beneficiary_id, beneficiary_name, amount_kobo, purpose, category, facilitator_assignment_id)
  values ((select beneficiary_id from public.facilitators where id = test.id('facA')), 'x', 100, 'again', 'facilitator_payment', test.id('assignA'))
  returning id into r2;
  perform test.expect_error(format($q$select public.submit_payment_request('%s')$q$, r2), 'OVERPAYMENT');
  delete from public.payment_requests where id = r2;
  -- direct posting against the paid assignment is refused as overpayment
  perform test.expect_error(format($q$select public.post_transaction('{"category":"facilitator_payment","amount_kobo":100,"bank_account_id":"%s","facilitator_assignment_id":"%s"}')$q$,
                                   test.id('bank1'), test.id('assignA')), 'OVERPAYMENT');
  -- duplicate detection on the same bank reference
  perform test.expect_error(format($q$select public.post_transaction('{"category":"operational_expenses","amount_kobo":400000000,"bank_account_id":"%s","bank_reference":"ZEN-OUT-0001"}')$q$,
                                   test.id('bank1')), 'DUPLICATE_SUSPECTED');
end $$;

-- Ledger integrity ------------------------------------------------------------
select test.expect_error($$update public.transactions set amount_kobo = 1 where id = test.id('pay1')$$, 'IMMUTABLE');
select test.expect_error($$delete from public.transactions where id = test.id('pay1')$$, 'permission denied|IMMUTABLE');
select test.expect_error($$delete from public.ledger_entries$$, 'permission denied|IMMUTABLE');
select test.expect_error($$insert into public.transactions (txn_date, txn_type, direction, amount_kobo, bank_account_id, category) values (now(),'payment','debit',1,test.id('bank1'),'other_expenses')$$, 'permission denied');
-- non-financial fields may be updated (verification)
update public.transactions set verification_status = 'verified' where id = test.id('pay1');
select test.logout();

-- Unbalanced journal is rejected even for the database owner
select test.expect_error($$
  insert into public.ledger_entries (transaction_id, ledger_account_id, debit_kobo) values
  (test.id('pay1'), (select id from public.ledger_accounts where system_key = 'suspense'), 1)$$, 'IMMUTABLE|UNBALANCED');
do $$ begin
  perform test.eq((select sum(debit_kobo) - sum(credit_kobo) from public.ledger_entries), 0::numeric, 'ledger balanced');
  perform test.eq((select sum(debit_kobo) - sum(credit_kobo) from public.v_trial_balance), 0::numeric, 'trial balance nets to zero');
end $$;

-- Reversal --------------------------------------------------------------------
select test.login(:FIN);
select test.expect_error($$select public.reverse_transaction(test.id('pay1'), 'x')$$, 'reason');
select public.reverse_transaction(test.id('pay1'), 'Paid to wrong account; bank recalled funds');
do $$ begin
  perform test.eq((select status from public.transactions where id = test.id('pay1')), 'reversed', 'original kept, marked reversed');
  perform test.eq((select status from public.payment_requests where id = test.id('req')), 'reversed', 'request reversed');
  perform test.eq((select outstanding_kobo from public.v_facilitator_statement where assignment_id = test.id('assignA')), 400000000::bigint, 'facilitator outstanding restored');
  perform test.eq(public.bank_ledger_balance(test.id('bank1')), 10050000000::bigint, 'bank restored after reversal');
  perform test.eq((select count(*) from public.transactions), 3::bigint, 'reversal is a new entry');
  perform test.expect_error(format($q$select public.reverse_transaction('%s', 'again please')$q$, test.id('pay1')), 'already reversed');
end $$;

-- Internal transfer: no income or expense ----------------------------------------
do $$
declare t uuid;
begin
  t := public.post_transaction(jsonb_build_object('category','internal_transfer','amount_kobo',200000000,
         'bank_account_id',test.id('bank1'),'counter_bank_account_id',test.id('bank2'),'bank_reference','TRF-1'));
  perform test.eq(public.bank_ledger_balance(test.id('bank1')) + public.bank_ledger_balance(test.id('bank2')), 10050000000::bigint, 'transfer preserves total');
  perform test.eq(public.bank_ledger_balance(test.id('bank2')), 200000000::bigint, 'destination credited');
  perform test.eq((select running_balance_kobo from public.v_cashbook where id = t and account_id = test.id('bank2')), 200000000::bigint, 'cashbook running balance on destination');
end $$;
-- an operating expense
select public.post_transaction(jsonb_build_object('category','transportation','amount_kobo',2500000,'bank_account_id',test.id('bank2'),
       'recipient_name','Ride Co','purpose','Trip to RARD office','company_id',test.id('alpha')));
select test.logout();

-- Dashboard -------------------------------------------------------------------------
select test.login(:SA);
do $$
declare d jsonb := public.dashboard_summary('{}');
begin
  perform test.eq((d->>'received')::bigint, 10000000000::bigint, 'dashboard received');
  perform test.eq((d->>'approved')::bigint, 10000000000::bigint, 'dashboard approved');
  perform test.eq((d->>'client_entitlement')::bigint, 5000000000::bigint, 'dashboard client entitlement');
  perform test.eq((d->>'rard_authorised')::bigint, 2500000000::bigint, 'dashboard RARD');
  perform test.eq((d->>'internal_fac')::bigint, 500000000::bigint, 'dashboard internal');
  perform test.eq((d->>'bank_balance')::bigint, 10050000000 - 2500000, 'dashboard bank balance');
  perform test.eq((d->>'operational_expenses')::bigint, 2500000::bigint, 'opex excludes transfers & reversed charges');
  perform test.eq((d->>'disbursed')::bigint, 2500000::bigint, 'disbursed nets reversals and excludes transfers');
  perform test.eq((d->>'unallocated')::bigint, 0::bigint, 'dashboard unallocated');
  perform test.eq((d->>'outstanding_payments')::bigint, 10000000000::bigint, 'nothing paid yet (after reversal)');
  perform test.eq((d->>'companies')::bigint, 2::bigint, 'companies count');
  perform test.eq(jsonb_array_length(public.dashboard_charts('{}')->'monthly_refunds'), 12, 'twelve months');
end $$;
select test.logout();

-- Access restrictions ---------------------------------------------------------------
select test.login(:CASE);
do $$ begin
  perform test.eq((select count(*) from public.companies), 1::bigint, 'case officer sees only assigned company');
  perform test.eq((select count(*) from public.financial_allocations where category = 'internal_facilitator'), 0::bigint, 'internal allocation hidden');
  perform test.eq((select internal_fac_kobo from public.v_application_financials where id = test.id('app')), null::bigint, 'internal masked in view');
  perform test.eq((select total_allocated_kobo from public.v_application_financials where id = test.id('app')), 10000000000::bigint, 'totals remain true');
  perform test.eq((select net_profit_kobo from public.v_application_financials where id = test.id('app')), null::bigint, 'profit masked');
  perform test.eq((select count(*) from public.transactions), 0::bigint, 'no bank access without permission');
  perform test.eq((select count(*) from public.v_cashbook), 0::bigint, 'cashbook hidden');
  perform test.eq((select count(*) from public.facilitators where category = 'internal'), 0::bigint, 'internal facilitator hidden');
  perform test.eq((select count(*) from public.audit_logs), 0::bigint, 'audit logs hidden');
  perform test.expect_error($q$select public.dashboard_summary('{}')$q$, 'PERMISSION_DENIED');
  perform test.expect_error($q$select public.post_transaction('{}')$q$, 'PERMISSION_DENIED');
  perform test.expect_error($q$select * from public.client_applications('00000000-0000-0000-0000-00000000000f')$q$, 'PERMISSION_DENIED');
  perform test.eq((select count(*) from public.documents where name = 'Auditor fee agreement.pdf'), 1::bigint, 'can see company document');
  perform test.eq((select count(*) from public.folders where name like '16.%'), 0::bigint, 'confidential folder hidden');
  perform test.eq(public.operations_summary() ->> 'active_cases', '1', 'ops summary');
end $$;
select test.logout();

-- Workflow ------------------------------------------------------------------------------
select test.login(:CASE);
select public.move_application_stage(test.id('app'), 2);
select test.expect_error($$select public.move_application_stage(test.id('app'), 1)$$, 'reason');
select public.move_application_stage(test.id('app'), 1, 'Registration certificate was illegible');
select public.move_application_stage(test.id('app'), 2);
do $$ begin
  perform test.eq((select current_stage_no from public.refund_applications where id = test.id('app')), 2, 'stage moved');
  perform test.eq((select count(*) from public.workflow_history where application_id = test.id('app')), 5::bigint, 'history recorded (incl. receipt)');
  perform test.eq((select status from public.application_stages where application_id = test.id('app') and stage_no = 1), 'completed', 'previous completed');
end $$;
select test.logout();

-- Cannot close with outstanding obligations
select test.login(:SA);
select test.expect_error($$select public.close_application(test.id('app'))$$, 'Cannot close');
select test.logout();

-- Suspension is immediate
select test.login(:SA);
update public.profiles set status = 'suspended', suspended_reason = 'test' where id = :CASE;
select test.expect_error($$update public.profiles set status = 'suspended' where id = auth.uid()$$, 'cannot suspend your own');
select test.logout();
select test.login(:CASE);
do $$ begin perform test.eq((select count(*) from public.companies), 0::bigint, 'suspended sees nothing'); end $$;
select test.logout();
select test.login(:SA);
update public.profiles set status = 'active' where id = :CASE;
select test.logout();
