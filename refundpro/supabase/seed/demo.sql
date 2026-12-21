-- =====================================================================
-- RefundPro :: realistic FICTIONAL demonstration data
-- For a separate DEMO project only. Refuses to run unless
-- system_settings.environment = 'demo'. Every figure is produced by the
-- same database functions the application uses (allocation engine,
-- double-entry ledger, workflow), so dashboards and reports reconcile.
-- Clear with:  npm run demo:clear   (users, settings and audit trail are kept)
-- =====================================================================
\set ON_ERROR_STOP on
begin;

do $$
declare v_sa uuid;
begin
  if coalesce((select value #>> '{}' from public.system_settings where key = 'environment'), '') <> 'demo' then
    raise exception 'Refusing to seed: this database is not configured as a demo environment';
  end if;
  if exists (select 1 from public.companies) then
    raise exception 'Demo data already present. Run "npm run demo:clear" first.';
  end if;
  select p.id into v_sa from public.profiles p join public.roles r on r.id = p.role_id
   where r.key = 'super_admin' and p.status = 'active' order by p.created_at limit 1;
  if v_sa is null then raise exception 'Activate the Super Admin account first (npm run bootstrap:superadmin)'; end if;
  -- act as the Super Admin (MFA-verified) so every permission and trigger applies normally
  perform set_config('request.jwt.claims', json_build_object('sub', v_sa, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
  perform set_config('request.headers', '{"user-agent":"demo-seed"}', true);
end $$;

create temporary table demo_ids (k text primary key, v uuid) on commit drop;

-- Companies -------------------------------------------------------------------
do $$
declare c record; id uuid;
begin
  for c in select * from (values
    ('cmp1', 'Lagoon Petrochemicals Ltd',  'RC 1043381', '21458730-0001', 'TaxProMax', 'Plot 14, Admiralty Way, Lekki, Lagos', 'Adaeze Okafor',   '0803 555 0101', 'finance@lagoonpetro.example', 'Zenith Bank', 'Lagoon Petrochemicals Ltd', '4021', 'LTO Lagos', 'Federal'),
    ('cmp2', 'Savannah Agro Processing Plc','RC 0876554', '30871452-0001', 'TaxProMax', '22 Ahmadu Bello Way, Kaduna',           'Ibrahim Musa',    '0805 555 0102', 'accounts@savannahagro.example', 'Access Bank', 'Savannah Agro Processing Plc', '7734', 'MTO Kaduna', 'Federal'),
    ('cmp3', 'Coastal Cement Company Ltd',  'RC 1290043', '18822610-0001', 'REV360',    '5 Marina Road, Calabar',                'Eno Bassey',      '0807 555 0103', 'tax@coastalcement.example', 'GTBank', 'Coastal Cement Company Ltd', '1180', 'MTO Calabar', 'State'),
    ('cmp4', 'Northstar Telecoms Ltd',      'RC 1504410', '27719088-0001', 'TaxProMax', '9 Herbert Macaulay Way, Abuja',         'Tunde Adebayo',   '0809 555 0104', 'finance@northstar.example', 'First Bank', 'Northstar Telecoms Ltd', '5502', 'LTO Abuja', 'Federal'),
    ('cmp5', 'Delta Logistics & Haulage Ltd','RC 0991237','24411907-0001', 'REV360',    '31 Airport Road, Warri',                'Ovie Ejiro',      '0802 555 0105', 'ap@deltalogistics.example', 'UBA', 'Delta Logistics & Haulage Ltd', '8870', 'MTO Warri', 'State'),
    ('cmp6', 'Harmattan Textiles Ltd',      'RC 0712290', '19950034-0001', 'TaxProMax', '3 Bompai Road, Kano',                   'Fatima Bello',    '0806 555 0106', 'info@harmattantex.example', 'Stanbic IBTC', 'Harmattan Textiles Ltd', '3349', 'MTO Kano', 'Federal')
  ) as t(k, name, rc, tin, platform, addr, contact, phone, email, bank, acct, last4, office, juris)
  loop
    insert into public.companies (name, registration_number, tin, address, contact_name, phone, email, bank_name, account_name,
                                  account_number_last4, tax_office, tax_jurisdiction, verification_platform, onboarding_date, case_officer_id,
                                  next_action, next_action_date)
    values (c.name, c.rc, c.tin, c.addr, c.contact, c.phone, c.email, c.bank, c.acct, c.last4, c.office, c.juris, c.platform,
            current_date - (30 + (random() * 300)::int), auth.uid(), 'Follow up with tax office', current_date + (random() * 20)::int)
    returning companies.id into id;
    insert into demo_ids values (c.k, id);
  end loop;
end $$;

-- Bank accounts ----------------------------------------------------------------
with x as (insert into public.bank_accounts (bank_name, account_name, account_number_last4, account_type, opening_balance_kobo, opening_date)
  values ('Zenith Bank', 'RefundPro Collections', '6612', 'current', 2500000000, date_trunc('year', current_date)::date) returning id)
insert into demo_ids select 'bank1', id from x;
with x as (insert into public.bank_accounts (bank_name, account_name, account_number_last4, account_type, opening_balance_kobo, opening_date)
  values ('GTBank', 'RefundPro Disbursements', '2290', 'current', 0, date_trunc('year', current_date)::date) returning id)
insert into demo_ids select 'bank2', id from x;

-- Refund applications (default allocation template is applied automatically) ----
do $$
declare a record; id uuid;
begin
  for a in select * from (values
    ('app1', 'cmp1', 2024, 'Jan–Dec 2024', 'WHT', 48500000000, 46000000000, 45000000000, 50.0),
    ('app2', 'cmp2', 2024, 'Jan–Dec 2024', 'VAT', 21500000000, 21000000000, 19800000000, 50.0),
    ('app3', 'cmp3', 2025, 'Jan–Jun 2025', 'WHT', 9600000000,  9200000000,  0,           55.0),
    ('app4', 'cmp4', 2024, 'Jan–Dec 2024', 'CIT', 73000000000, 70000000000, 66000000000, 50.0),
    ('app5', 'cmp5', 2025, 'Jan–Jun 2025', 'WHT', 5400000000,  5200000000,  0,           50.0),
    ('app6', 'cmp6', 2023, 'Jan–Dec 2023', 'WHT', 12800000000, 12000000000, 11500000000, 50.0),
    ('app7', 'cmp1', 2025, 'Jan–Jun 2025', 'WHT', 15500000000, 0,           0,           50.0)
  ) as t(k, ck, yr, period, ttype, avail, applied, approved, pct)
  loop
    insert into public.refund_applications (company_id, tax_year, tax_period, tax_type, available_credit_kobo, applied_amount_kobo,
                                            approved_amount_kobo, client_percentage, assigned_officer_id, submission_date,
                                            verified_amount_kobo, verified_at, verified_by, expected_next_action, next_action_date)
    values ((select v from demo_ids where k = a.ck), a.yr, a.period, a.ttype, a.avail, a.applied, a.approved, a.pct, auth.uid(),
            case when a.applied > 0 then current_date - (60 + (random() * 200)::int) end, a.avail, current_date - 200, auth.uid(),
            'Follow up on referral letter', current_date + (random() * 14)::int)
    returning refund_applications.id into id;
    insert into demo_ids values (a.k, id);
  end loop;
end $$;

-- Workflow progress --------------------------------------------------------------
select public.move_application_stage((select v from demo_ids where k = 'app1'), 15, 'Demo: payment approved by RARD', true);
select public.move_application_stage((select v from demo_ids where k = 'app2'), 15, 'Demo: payment approved by RARD', true);
select public.move_application_stage((select v from demo_ids where k = 'app3'), 8,  'Demo: audit engagement in progress', true);
select public.move_application_stage((select v from demo_ids where k = 'app4'), 15, 'Demo: payment approved by RARD', true);
select public.move_application_stage((select v from demo_ids where k = 'app5'), 4,  'Demo: application submitted to EC', true);
select public.move_application_stage((select v from demo_ids where k = 'app6'), 14, 'Demo: awaiting payment', true);
select public.move_application_stage((select v from demo_ids where k = 'app7'), 2,  'Demo: verifying tax credit', true);

-- Refunds received (ledger postings; stage 15 completes and allocations compute) ---
select public.post_transaction(jsonb_build_object('category','refund_received','amount_kobo',45000000000,'bank_account_id',(select v from demo_ids where k='bank1'),
  'application_id',(select v from demo_ids where k='app1'),'sender_name','Federal Inland Revenue Service','bank_reference','FIRS/RFD/24/0091','payment_method','transfer',
  'txn_date',(now() - interval '75 days')::text,'purpose','WHT refund 2024'));
select public.post_transaction(jsonb_build_object('category','refund_received','amount_kobo',19800000000,'bank_account_id',(select v from demo_ids where k='bank1'),
  'application_id',(select v from demo_ids where k='app2'),'sender_name','Federal Inland Revenue Service','bank_reference','FIRS/RFD/24/0133','payment_method','transfer',
  'txn_date',(now() - interval '40 days')::text,'purpose','VAT refund 2024'));
-- partial receipt: the approved amount differs from the amount received (raises an alert)
select public.post_transaction(jsonb_build_object('category','refund_received','amount_kobo',60000000000,'bank_account_id',(select v from demo_ids where k='bank1'),
  'application_id',(select v from demo_ids where k='app4'),'sender_name','Federal Inland Revenue Service','bank_reference','FIRS/RFD/24/0178','payment_method','transfer',
  'txn_date',(now() - interval '12 days')::text,'purpose','CIT refund 2024 (first tranche)'));

-- Authorise allocations (statutory RARD line needs a verified lawful basis) ------------
update public.financial_allocations set lawful_basis_verified = true, lawful_basis_note = 'Demo: official assessment on file',
       official_invoice_ref = 'RARD/ASSESS/' || to_char(now(), 'YYYY') || '/' || substr(id::text, 1, 6)
 where category = 'rard' and status = 'proposed' and application_id in (select v from demo_ids where k in ('app1','app2','app4'));
update public.financial_allocations set status = 'authorised'
 where status = 'proposed' and application_id in (select v from demo_ids where k in ('app1','app2','app4'));

-- Facilitators & pools ------------------------------------------------------------------
do $$
declare fa uuid; fb uuid; fc uuid; fi uuid; pool uuid; ipool uuid;
begin
  insert into public.facilitators (full_name, phone, email, category, company_represented, bank_name, account_name, account_number_last4, agreed_percentage, service_description)
  values ('Chinedu Eze', '0803 555 0201', 'chinedu.eze@example.test', 'external', 'Eze & Partners', 'Access Bank', 'Chinedu Eze', '1045', 40, 'Introduction and document follow-up') returning id into fa;
  insert into public.facilitators (full_name, phone, category, bank_name, account_name, account_number_last4, agreed_percentage, service_description)
  values ('Halima Sani', '0805 555 0202', 'introducing_agent', 'Fidelity Bank', 'Halima Sani', '7781', 35, 'Client introduction') returning id into fb;
  insert into public.facilitators (full_name, phone, category, company_represented, bank_name, account_name, account_number_last4, agreed_percentage, service_description)
  values ('Kolawole Ajayi', '0807 555 0203', 'consultant', 'KA Tax Advisory', 'Sterling Bank', 'KA Tax Advisory', '3392', 25, 'Tax computation review') returning id into fc;
  insert into public.facilitators (full_name, category, bank_name, account_name, account_number_last4, service_description)
  values ('Internal Coordination Pool', 'internal', 'Zenith Bank', 'Demo Internal Beneficiary', '5510', 'Confidential internal facilitation (demo)') returning id into fi;
  insert into demo_ids values ('facA', fa), ('facB', fb), ('facC', fc), ('facI', fi);

  select id into pool from public.financial_allocations where application_id = (select v from demo_ids where k='app1') and category = 'external_facilitator' and status <> 'cancelled';
  insert into public.facilitator_assignments (facilitator_id, company_id, application_id, allocation_id, distribution_method, share_percentage, amount_kobo) values
    (fa, (select v from demo_ids where k='cmp1'), (select v from demo_ids where k='app1'), pool, 'percentage', 40, public.pct_of((select effective_kobo from public.financial_allocations where id = pool), 40)),
    (fb, (select v from demo_ids where k='cmp1'), (select v from demo_ids where k='app1'), pool, 'percentage', 35, public.pct_of((select effective_kobo from public.financial_allocations where id = pool), 35)),
    (fc, (select v from demo_ids where k='cmp1'), (select v from demo_ids where k='app1'), pool, 'percentage', 25, public.pct_of((select effective_kobo from public.financial_allocations where id = pool), 25));
  select id into pool from public.financial_allocations where application_id = (select v from demo_ids where k='app2') and category = 'external_facilitator' and status <> 'cancelled';
  insert into public.facilitator_assignments (facilitator_id, company_id, application_id, allocation_id, distribution_method, amount_kobo) values
    (fa, (select v from demo_ids where k='cmp2'), (select v from demo_ids where k='app2'), pool, 'fixed', 1200000000),
    (fc, (select v from demo_ids where k='cmp2'), (select v from demo_ids where k='app2'), pool, 'fixed', 780000000);
  select id into ipool from public.financial_allocations where application_id = (select v from demo_ids where k='app1') and category = 'internal_facilitator' and status <> 'cancelled';
  insert into public.facilitator_assignments (facilitator_id, company_id, application_id, allocation_id, distribution_method, amount_kobo)
  values (fi, (select v from demo_ids where k='cmp1'), (select v from demo_ids where k='app1'), ipool, 'fixed', (select effective_kobo from public.financial_allocations where id = ipool));
end $$;

-- Auditors & professional engagements -------------------------------------------------------
do $$
declare p1 uuid; p2 uuid; e1 uuid; al uuid;
begin
  insert into public.service_providers (name, provider_type, service_type, contact_name, phone, email, bank_name, account_name, account_number_last4)
  values ('Okon, Bello & Co. (Chartered Accountants)', 'auditor', 'External audit support', 'Mfon Okon', '0809 555 0301', 'audit@okonbello.example', 'UBA', 'Okon Bello & Co', '6620') returning id into p1;
  insert into public.service_providers (name, provider_type, service_type, contact_name, bank_name, account_name, account_number_last4)
  values ('Prime Documentation Services', 'professional', 'Document retrieval & notarisation', 'Grace Nwosu', 'Wema Bank', 'Prime Documentation Services', '9014') returning id into p2;
  select id into al from public.financial_allocations where application_id = (select v from demo_ids where k='app1') and category = 'auditor' and status <> 'cancelled';
  insert into public.provider_engagements (provider_id, company_id, application_id, allocation_id, service_description, agreed_fee_kobo, calculation_basis, invoice_number)
  values (p1, (select v from demo_ids where k='cmp1'), (select v from demo_ids where k='app1'), al, 'Preparation of missing WHT schedules for GD audit', 2500000000, 'Fixed fee per engagement letter', 'OBC/INV/2025/044')
  returning id into e1;
  update public.provider_engagements set approval_status = 'approved' where id = e1;
  insert into demo_ids values ('prov1', p1), ('eng1', e1);
  insert into public.provider_engagements (provider_id, company_id, application_id, service_description, agreed_fee_kobo, calculation_basis, invoice_number)
  values (p2, (select v from demo_ids where k='cmp3'), (select v from demo_ids where k='app3'), 'Certified true copies of CAC documents', 35000000, 'Fixed fee', 'PDS-1189');
end $$;

-- Payments out of the disbursement account ---------------------------------------------------------
select public.post_transaction(jsonb_build_object('category','internal_transfer','amount_kobo',30000000000,'bank_account_id',(select v from demo_ids where k='bank1'),
  'counter_bank_account_id',(select v from demo_ids where k='bank2'),'bank_reference','ZEN/TRF/0001','txn_date',(now() - interval '70 days')::text,'purpose','Fund disbursement account'));
select public.post_transaction(jsonb_build_object('category','client_payment','amount_kobo',22500000000,'bank_account_id',(select v from demo_ids where k='bank2'),
  'allocation_id',(select id from public.financial_allocations where application_id=(select v from demo_ids where k='app1') and category='client' and status='authorised'),
  'recipient_name','Lagoon Petrochemicals Ltd','recipient_bank','Zenith Bank','bank_reference','GTB/OUT/0001','session_id','000013250301120000000001','payment_method','transfer',
  'txn_date',(now() - interval '68 days')::text,'purpose','Client entitlement — WHT refund 2024'));
select public.post_transaction(jsonb_build_object('category','facilitator_payment','amount_kobo',900000000,'bank_account_id',(select v from demo_ids where k='bank2'),
  'facilitator_assignment_id',(select id from public.facilitator_assignments where facilitator_id=(select v from demo_ids where k='facA') and application_id=(select v from demo_ids where k='app1')),
  'bank_reference','GTB/OUT/0002','payment_method','transfer','txn_date',(now() - interval '60 days')::text,'purpose','Facilitation fee — first instalment'));
select public.post_transaction(jsonb_build_object('category','auditor_payment','amount_kobo',1500000000,'bank_account_id',(select v from demo_ids where k='bank2'),
  'engagement_id',(select v from demo_ids where k='eng1'),'bank_reference','GTB/OUT/0003','payment_method','transfer',
  'txn_date',(now() - interval '55 days')::text,'purpose','Audit support fee — part payment'));
select public.post_transaction(jsonb_build_object('category','transportation','amount_kobo',18500000,'bank_account_id',(select v from demo_ids where k='bank2'),
  'recipient_name','Swift Logistics','company_id',(select v from demo_ids where k='cmp1'),'bank_reference','GTB/OUT/0004','txn_date',(now() - interval '50 days')::text,'purpose','Travel to RARD office, Abuja'));
select public.post_transaction(jsonb_build_object('category','documentation','amount_kobo',7500000,'bank_account_id',(select v from demo_ids where k='bank2'),
  'recipient_name','Prime Documentation Services','company_id',(select v from demo_ids where k='cmp3'),'bank_reference','GTB/OUT/0005','txn_date',(now() - interval '20 days')::text,'purpose','Certified copies'));
select public.post_transaction(jsonb_build_object('category','bank_charges','amount_kobo',535000,'bank_account_id',(select v from demo_ids where k='bank2'),
  'recipient_name','GTBank','bank_reference','GTB/CHG/0001','txn_date',(now() - interval '15 days')::text,'purpose','Monthly account maintenance'));
select public.post_transaction(jsonb_build_object('category','client_payment','amount_kobo',5000000000,'bank_account_id',(select v from demo_ids where k='bank1'),
  'allocation_id',(select id from public.financial_allocations where application_id=(select v from demo_ids where k='app2') and category='client' and status='authorised'),
  'recipient_name','Savannah Agro Processing Plc','recipient_bank','Access Bank','bank_reference','ZEN/OUT/0002','payment_method','transfer',
  'txn_date',(now() - interval '30 days')::text,'purpose','Client entitlement — first instalment'));

-- A payment request waiting for independent approval (maker-checker) -------------------------------------
do $$
declare r uuid;
begin
  insert into public.payment_requests (beneficiary_id, beneficiary_name, amount_kobo, purpose, category, facilitator_assignment_id, source_bank_account_id, company_id)
  values ((select beneficiary_id from public.facilitators where id = (select v from demo_ids where k='facB')), 'x', 1500000000, 'Introduction fee per agreement (demo)', 'facilitator_payment',
          (select id from public.facilitator_assignments where facilitator_id=(select v from demo_ids where k='facB')), (select v from demo_ids where k='bank2'), (select v from demo_ids where k='cmp1'))
  returning id into r;
  perform public.submit_payment_request(r);
end $$;

-- Tasks, announcements and chat ---------------------------------------------------------------------
insert into public.tasks (title, description, company_id, application_id, assigned_to, priority, start_date, due_date, status) values
  ('Collect audit query responses', 'GD audit team requested 2023 WHT credit notes', (select v from demo_ids where k='cmp3'), (select v from demo_ids where k='app3'), auth.uid(), 'high', current_date - 5, current_date + 2, 'in_progress'),
  ('Confirm second tranche with RARD', 'Approved ₦660m; ₦600m received', (select v from demo_ids where k='cmp4'), (select v from demo_ids where k='app4'), auth.uid(), 'urgent', current_date - 3, current_date, 'todo'),
  ('Submit application letter to EC', null, (select v from demo_ids where k='cmp5'), (select v from demo_ids where k='app5'), auth.uid(), 'medium', current_date - 10, current_date - 2, 'todo'),
  ('Verify 2025 tax credit on TaxProMax', null, (select v from demo_ids where k='cmp1'), (select v from demo_ids where k='app7'), auth.uid(), 'medium', current_date, current_date + 7, 'todo'),
  ('Monthly bank reconciliation', 'Reconcile both accounts to statements', null, null, auth.uid(), 'high', current_date, current_date + 5, 'todo');
insert into public.announcements (title, body, priority, is_pinned) values
  ('Welcome to the RefundPro demo', 'All companies, people and amounts in this environment are fictional. Explore freely; demo data can be cleared at any time from Settings → Backup & demo.', 'normal', true),
  ('Quarter-end reconciliation', 'Please ensure all receipts and payment evidence are uploaded before the end of the quarter.', 'important', false);
insert into public.messages (room_id, body)
select id, 'Good morning team — Northstar first tranche has landed. Please prepare the distribution schedule.' from public.chat_rooms where room_type = 'general' limit 1;

-- Housekeeping figures check: the ledger must balance
do $$ begin
  if (select sum(debit_kobo) - sum(credit_kobo) from public.ledger_entries) <> 0 then raise exception 'Ledger not balanced after seeding'; end if;
end $$;

commit;
\echo 'Demo data loaded.'
