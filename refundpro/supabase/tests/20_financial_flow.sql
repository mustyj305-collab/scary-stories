-- End-to-end financial tests: companies, allocations, facilitators,
-- maker-checker payments, ledger integrity, reversals, transfers, dashboard.
\set SA     '\'00000000-0000-0000-0000-00000000000a\''
\set ADMIN  '\'00000000-0000-0000-0000-00000000000b\''
\set FIN    '\'00000000-0000-0000-0000-00000000000c\''
\set OPS    '\'00000000-0000-0000-0000-00000000000d\''
\set CASE   '\'00000000-0000-0000-0000-00000000000e\''
\set CLIENT '\'00000000-0000-0000-0000-00000000000f\''
\set IAUD   '\'00000000-0000-0000-0000-000000000010\''

-- MFA is enforced at the database: super admin with aal1 has no permissions
select test.login(:SA, 'aal1');
do $$ begin
  perform test.eq(public.has_perm('view'), false, 'aal1 super admin blocked');
  perform test.eq((select count(*) from public.system_settings), 0::bigint, 'aal1 sees nothing');
end $$;

select test.login(:SA);
-- Companies -------------------------------------------------------------
do $$
declare a uuid; b uuid;
begin
  insert into public.companies (name, registration_number, tin, verification_platform, email)
  values ('Alpha Industries Ltd', 'RC123456', '12345678-0001', 'TaxProMax', 'finance@alpha.test') returning id into a;
  insert into public.companies (name, registration_number, tin, verification_platform)
  values ('Bravo Foods Plc', 'RC765432', '87654321-0001', 'REV360') returning id into b;
  perform test.put('alpha', a); perform test.put('bravo', b);
  perform test.eq((select reference ~ '^COMP-\d{4}-0001$' from public.companies where id = a), true, 'company reference format');
  perform test.eq((select count(*) from public.folders where company_id = a), 18::bigint, 'company folders created (root + 17)');
  perform test.eq((select count(*) from public.folders where company_id = a and is_confidential), 1::bigint, 'folder 16 confidential');
  perform test.eq((select count(*) from public.find_company_duplicates('Alpha Industries Limited', null, null)), 1::bigint, 'duplicate name warning');
  perform test.eq((select reason from public.find_company_duplicates('Zeta', null, '12345678-0001')), 'same TIN', 'duplicate TIN warning');
end $$;

-- Case officer assigned to Alpha only; client assigned to Alpha
insert into public.company_assignments (user_id, company_id) values (:CASE, test.id('alpha'));
insert into public.company_assignments (user_id, company_id, can_view_finance, can_view_documents, can_download)
values (:CLIENT, test.id('alpha'), true, true, true);

-- Application: approved ₦100,000,000.00 ------------------------------------
do $$
declare app uuid;
begin
  insert into public.refund_applications (company_id, tax_year, tax_period, tax_type, available_credit_kobo,
                                          applied_amount_kobo, approved_amount_kobo, client_percentage, assigned_officer_id)
  values (test.id('alpha'), 2025, 'Jan-Dec 2025', 'WHT', 12000000000, 11000000000, 10000000000, 50, '00000000-0000-0000-0000-00000000000e')
  returning id into app;
  perform test.put('app', app);
  perform test.eq((select count(*) from public.financial_allocations where application_id = app and status <> 'cancelled'), 5::bigint, 'default template applied');
  perform test.eq((select count(*) from public.application_stages where application_id = app), 17::bigint, '17 workflow stages');
  -- nothing received yet: received-basis allocations are zero
  perform test.eq((select sum(effective_kobo) from public.financial_allocations where application_id = app), 0::numeric, 'no allocations before receipt');
  perform test.eq((select fund_base_kobo from private.application_figures(app)), 10000000000::bigint, 'fund base = approved before receipt');
end $$;

-- Rounding is exact, half-up to the kobo
do $$ begin
  perform test.eq(public.pct_of(1, 50), 1::bigint, 'half-up rounding');
  perform test.eq(public.pct_of(3, 33.3333), 1::bigint, 'pct rounding');
  perform test.eq(public.pct_of(999999999999, 12.5), 125000000000::bigint, 'large exact');
end $$;

-- Bank accounts ------------------------------------------------------------
do $$
declare b1 uuid; b2 uuid;
begin
  insert into public.bank_accounts (bank_name, account_name, account_number_last4, opening_balance_kobo)
  values ('Zenith Bank', 'RefundPro Collections', '1234', 50000000) returning id into b1;   -- ₦500,000 opening
  insert into public.bank_accounts (bank_name, account_name, account_number_last4, opening_balance_kobo)
  values ('GTBank', 'RefundPro Disbursements', '9876', 0) returning id into b2;
  perform test.put('bank1', b1); perform test.put('bank2', b2);
  perform test.eq(public.bank_ledger_balance(b1), 50000000::bigint, 'opening balance');
end $$;
select test.logout();

-- Finance officer posts the refund receipt -----------------------------------
select test.login(:FIN);
do $$
declare t uuid;
begin
  -- a receipt must reference an application
  perform test.expect_error(format($q$select public.post_transaction('{"category":"refund_received","amount_kobo":100,"bank_account_id":"%s"}')$q$, test.id('bank1')), 'linked to a refund application');
  t := public.post_transaction(jsonb_build_object(
        'category','refund_received','amount_kobo',10000000000,'bank_account_id',test.id('bank1'),
        'application_id',test.id('app'),'sender_name','FIRS','bank_reference','FIRS-RFND-0001','txn_date','2026-02-10T10:00:00+01'));
  perform test.put('receipt', t);
end $$;
select test.logout();

select test.login(:SA);
do $$
declare app uuid := test.id('app');
begin
  perform test.eq(public.application_received_kobo(app), 10000000000::bigint, 'received from ledger');
  perform test.eq((select effective_kobo from public.financial_allocations where application_id = app and category = 'client' and status <> 'cancelled'), 5000000000::bigint, 'client 50%');
  perform test.eq((select effective_kobo from public.financial_allocations where application_id = app and category = 'rard' and status <> 'cancelled'), 2500000000::bigint, 'RARD 25%');
  perform test.eq((select effective_kobo from public.financial_allocations where application_id = app and category = 'internal_facilitator' and status <> 'cancelled'), 500000000::bigint, 'internal 5%');
  perform test.eq((select unallocated_kobo from private.application_figures(app)), 0::bigint, 'fully allocated');
  perform test.eq((select status from public.application_stages where application_id = app and stage_no = 15), 'completed', 'stage 15 auto-completed');
  perform test.eq(public.bank_ledger_balance(test.id('bank1')), 10050000000::bigint, 'bank balance after receipt');
  perform test.eq((select is_confidential from public.financial_allocations where application_id = app and category = 'internal_facilitator' and status <> 'cancelled'), true, 'internal allocation confidential');
end $$;

-- Overrides need a reason AND a supporting document
do $$
declare d uuid; al uuid;
begin
  select id into al from public.financial_allocations where application_id = test.id('app') and category = 'auditor' and status <> 'cancelled';
  perform test.expect_error(format($q$update public.financial_allocations set override_kobo = 900000000 where id = '%s'$q$, al), 'override_justified');
  insert into public.documents (company_id, folder_id, name, mime_type, size_bytes, storage_path)
  values (test.id('alpha'), (select id from public.folders where company_id = test.id('alpha') and name like '14.%'), 'Auditor fee agreement.pdf', 'application/pdf', 1000, 'x/y.pdf')
  returning id into d;
  update public.financial_allocations set override_kobo = 900000000, override_reason = 'Negotiated auditor fee per signed letter', override_document_id = d where id = al;
  perform test.eq((select effective_kobo from public.financial_allocations where id = al), 900000000::bigint, 'override applied');
  perform test.eq((select unallocated_kobo from private.application_figures(test.id('app'))), 100000000::bigint, 'unallocated after override');
  perform test.eq((select count(*) from public.v_financial_alerts where application_id = test.id('app') and code = 'unallocated'), 1::bigint, 'unallocated alert');
  perform test.eq((select count(*) from public.v_financial_alerts where application_id = test.id('app') and code = 'override'), 1::bigint, 'override alert');
  -- unallocated money is never treated as profit
  perform test.eq((select net_profit_kobo from private.application_figures(test.id('app'))), 0::bigint, 'unallocated not profit');
  -- restore
  update public.financial_allocations set override_kobo = null, override_reason = null, override_document_id = null where id = al;
end $$;

-- RARD allocation cannot be authorised without verified lawful basis
do $$
declare rard uuid;
begin
  select id into rard from public.financial_allocations where application_id = test.id('app') and category = 'rard' and status <> 'cancelled';
  perform test.expect_error(format($q$update public.financial_allocations set status = 'authorised' where id = '%s'$q$, rard), 'lawful_basis_before_authorise');
  update public.financial_allocations set lawful_basis_verified = true, lawful_basis_note = 'Statutory assessment ref STA/2026/1', official_invoice_ref = 'STA/2026/1', status = 'authorised' where id = rard;
  update public.financial_allocations set status = 'authorised' where application_id = test.id('app') and status = 'proposed';
  perform test.eq((select count(*) from public.financial_allocations where application_id = test.id('app') and status = 'authorised'), 5::bigint, 'all authorised');
  perform test.eq((select authorised_by from public.financial_allocations where id = rard), '00000000-0000-0000-0000-00000000000a'::uuid, 'authorised_by recorded');
end $$;

-- Facilitators: ₦10,000,000 pool split 4/3/2/1 ------------------------------
do $$
declare pool uuid; fa uuid; fb uuid; fc uuid; fd uuid; i uuid;
begin
  select id into pool from public.financial_allocations where application_id = test.id('app') and category = 'external_facilitator' and status <> 'cancelled';
  perform test.put('pool', pool);
  insert into public.facilitators (full_name, category, account_number_last4, bank_name) values ('Facilitator A', 'external', '1111', 'Access') returning id into fa;
  insert into public.facilitators (full_name, category) values ('Facilitator B', 'external') returning id into fb;
  insert into public.facilitators (full_name, category) values ('Facilitator C', 'external') returning id into fc;
  insert into public.facilitators (full_name, category) values ('Facilitator D', 'consultant') returning id into fd;
  insert into public.facilitators (full_name, category) values ('Inside Person', 'internal') returning id into i;
  perform test.put('facA', fa); perform test.put('internal_fac', i);
  perform test.eq((select is_confidential from public.facilitators where id = i), true, 'internal facilitator confidential');
  perform test.eq((select count(*) from public.beneficiaries where facilitator_id = fa), 1::bigint, 'beneficiary auto-created');
  insert into public.facilitator_assignments (facilitator_id, company_id, allocation_id, distribution_method, amount_kobo) values
    (fa, test.id('alpha'), pool, 'fixed', 400000000),
    (fb, test.id('alpha'), pool, 'fixed', 300000000),
    (fc, test.id('alpha'), pool, 'fixed', 200000000),
    (fd, test.id('alpha'), pool, 'fixed', 100000000);
  perform test.eq((select sum(amount_kobo) from public.facilitator_assignments where allocation_id = pool), 1000000000::numeric, 'pool fully distributed');
  perform test.put('assignA', (select id from public.facilitator_assignments where facilitator_id = fa));
end $$;
-- exceeding the pool is refused (deferred check at commit)
select test.expect_error($$update public.facilitator_assignments set amount_kobo = 400000001 where id = test.id('assignA')$$, 'POOL_EXCEEDED');
-- equal distribution with remainder kobo
do $$ begin
  perform public.distribute_pool_equally(test.id('pool'));
  perform test.eq((select array_agg(amount_kobo order by amount_kobo) from public.facilitator_assignments where allocation_id = test.id('pool')),
                  array[250000000,250000000,250000000,250000000]::bigint[], 'equal split');
  update public.facilitator_assignments f set distribution_method = 'fixed',
         amount_kobo = case x.full_name when 'Facilitator A' then 400000000 when 'Facilitator B' then 300000000
                                         when 'Facilitator C' then 200000000 else 100000000 end
  from public.facilitators x where x.id = f.facilitator_id and f.allocation_id = test.id('pool');
end $$;
select test.logout();
