-- =====================================================================
-- RefundPro :: 0004 Maker-checker payment approvals & refund workflow
-- =====================================================================

-- ---------------------------------------------------------------------
-- Approval rules (configurable by Super Admin)
-- ---------------------------------------------------------------------
create table public.approval_rules (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null,
  min_amount_kobo       bigint not null default 0 check (min_amount_kobo >= 0),
  max_amount_kobo       bigint check (max_amount_kobo is null or max_amount_kobo > min_amount_kobo),
  levels_required       int not null default 1 check (levels_required between 1 and 5),
  approver_role_keys    text[] not null default '{super_admin,administrator}',
  allow_self_approval   boolean not null default false,
  is_active             boolean not null default true,
  created_at            timestamptz not null default now()
);
create trigger approval_rules_audit after insert or update or delete on public.approval_rules for each row execute function private.audit_row();

insert into public.approval_rules (name, min_amount_kobo, max_amount_kobo, levels_required, approver_role_keys) values
  ('Up to ₦1,000,000',        0,              100000000,  1, '{super_admin,administrator,operations_manager}'),
  ('₦1,000,000 – ₦10,000,000', 100000000,     1000000000, 2, '{super_admin,administrator,operations_manager}'),
  ('Above ₦10,000,000',       1000000000,     null,       2, '{super_admin,administrator}');

create table public.payment_requests (
  id                         uuid primary key default gen_random_uuid(),
  reference                  text not null unique default public.next_reference('PAY'),
  beneficiary_id             uuid not null references public.beneficiaries(id),
  beneficiary_name           text not null,
  bank_name                  text,
  account_name               text,
  account_number_enc         text,
  account_number_last4       text,
  amount_kobo                bigint not null check (amount_kobo > 0),
  purpose                    text not null,
  category                   text not null check (category in ('client_payment','facilitator_payment','auditor_payment',
                               'statutory_payment','professional_fees','operational_expenses','transportation',
                               'documentation','reimbursement','other_expenses')),
  company_id                 uuid references public.companies(id),
  application_id             uuid references public.refund_applications(id),
  allocation_id              uuid references public.financial_allocations(id),
  facilitator_assignment_id  uuid references public.facilitator_assignments(id),
  engagement_id              uuid references public.provider_engagements(id),
  source_bank_account_id     uuid references public.bank_accounts(id),
  supporting_document_ids    uuid[] not null default '{}',
  status                     text not null default 'draft' check (status in ('draft','submitted','awaiting_approval',
                               'approved','rejected','processing','paid','reconciled','reversed')),
  required_levels            int not null default 1,
  current_level              int not null default 0,
  submission_round           int not null default 0,
  approval_rule_id           uuid references public.approval_rules(id),
  allow_self_approval        boolean not null default false,
  requested_by               uuid not null references public.profiles(id) default auth.uid(),
  submitted_at               timestamptz,
  final_approved_by          uuid references public.profiles(id),
  final_approved_at          timestamptz,
  rejection_reason           text,
  paid_transaction_id        uuid references public.transactions(id),
  is_confidential            boolean not null default false,
  notes                      text,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now()
);
create index payment_requests_status_idx on public.payment_requests (status);
create trigger payment_requests_touch before update on public.payment_requests for each row execute function private.touch_updated_at();
create trigger payment_requests_audit after insert or update or delete on public.payment_requests for each row execute function private.audit_row();
alter table public.transactions add constraint transactions_payment_request_fk foreign key (payment_request_id) references public.payment_requests(id);

create table public.payment_approvals (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references public.payment_requests(id),
  round       int not null,
  level       int not null,
  approver_id uuid not null references public.profiles(id),
  decision    text not null check (decision in ('approved','rejected')),
  comments    text,
  decided_at  timestamptz not null default now(),
  unique (request_id, round, level),
  unique (request_id, round, approver_id)
);
create trigger payment_approvals_audit after insert or update or delete on public.payment_approvals for each row execute function private.audit_row();
create trigger payment_approvals_immutable before update or delete on public.payment_approvals
  for each row execute function private.block_mutation();

-- Status changes happen only through the functions below
create or replace function private.payment_request_guard()
returns trigger language plpgsql as $$
begin
  if current_setting('app.demo_clear', true) = 'on' then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if old.status = 'draft' then return old; end if;
    raise exception 'Only draft payment requests can be deleted' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and current_setting('app.payment_fsm', true) is distinct from 'on' then
    raise exception 'Use the payment workflow functions to change status' using errcode = '42501';
  end if;
  if old.status <> 'draft' and current_setting('app.payment_fsm', true) is distinct from 'on' and
     (new.amount_kobo, new.beneficiary_id, new.account_number_enc, new.allocation_id, new.category)
       is distinct from (old.amount_kobo, old.beneficiary_id, old.account_number_enc, old.allocation_id, old.category) then
    raise exception 'A submitted payment request cannot be edited' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger payment_requests_guard before update or delete on public.payment_requests
  for each row execute function private.payment_request_guard();

-- Snapshot beneficiary details & derive links on insert
create or replace function private.payment_request_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
declare b public.beneficiaries;
begin
  if tg_op = 'INSERT' or new.beneficiary_id is distinct from old.beneficiary_id then
    select * into b from public.beneficiaries where id = new.beneficiary_id;
    new.beneficiary_name := b.name; new.bank_name := b.bank_name; new.account_name := b.account_name;
    new.account_number_enc := b.account_number_enc; new.account_number_last4 := b.account_number_last4;
    new.is_confidential := new.is_confidential or b.is_confidential;
  end if;
  if new.facilitator_assignment_id is not null then
    select allocation_id into new.allocation_id from public.facilitator_assignments where id = new.facilitator_assignment_id;
  end if;
  if new.allocation_id is not null then
    select application_id, company_id into new.application_id, new.company_id from public.financial_allocations where id = new.allocation_id;
    if (select is_confidential from public.financial_allocations where id = new.allocation_id) then new.is_confidential := true; end if;
  elsif new.application_id is not null then
    select company_id into new.company_id from public.refund_applications where id = new.application_id;
  end if;
  if tg_op = 'INSERT' then new.status := 'draft'; new.requested_by := coalesce(auth.uid(), new.requested_by); end if;
  return new;
end $$;
create trigger payment_requests_defaults before insert or update on public.payment_requests
  for each row execute function private.payment_request_defaults();

-- Outstanding amount available to pay for the request's target
create or replace function public.payment_target_outstanding(p_req uuid)
returns bigint language plpgsql stable security definer set search_path = '' as $$
declare r public.payment_requests; v bigint;
begin
  select * into r from public.payment_requests where id = p_req;
  if r.facilitator_assignment_id is not null then
    select amount_kobo - public.paid_against('facilitator_assignment_id', id) into v
    from public.facilitator_assignments where id = r.facilitator_assignment_id;
  elsif r.engagement_id is not null then
    select agreed_fee_kobo - public.paid_against('engagement_id', id) into v
    from public.provider_engagements where id = r.engagement_id;
  elsif r.allocation_id is not null then
    select effective_kobo - public.paid_against('allocation_id', id) into v
    from public.financial_allocations where id = r.allocation_id;
  end if;
  -- subtract other approved-but-unpaid requests against the same target
  if v is not null then
    v := v - coalesce((select sum(x.amount_kobo) from public.payment_requests x
                       where x.id <> r.id and x.status in ('submitted','awaiting_approval','approved','processing')
                         and ((r.facilitator_assignment_id is not null and x.facilitator_assignment_id = r.facilitator_assignment_id)
                           or (r.facilitator_assignment_id is null and r.engagement_id is not null and x.engagement_id = r.engagement_id)
                           or (r.facilitator_assignment_id is null and r.engagement_id is null and x.allocation_id = r.allocation_id))), 0);
  end if;
  return v;
end $$;

create or replace function public.submit_payment_request(p_req uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare r public.payment_requests; rule public.approval_rules; v_out bigint;
begin
  perform private.require_perm('create');
  select * into r from public.payment_requests where id = p_req for update;
  if r.status not in ('draft','rejected') then raise exception 'Only draft or rejected requests can be submitted'; end if;
  if r.requested_by <> auth.uid() and not public.has_perm('approve') then raise exception 'PERMISSION_DENIED' using errcode='42501'; end if;
  if r.company_id is not null and not public.can_access_company(r.company_id) then raise exception 'PERMISSION_DENIED' using errcode='42501'; end if;

  v_out := public.payment_target_outstanding(p_req);
  if v_out is not null and r.amount_kobo > v_out then
    raise exception 'OVERPAYMENT: request exceeds the outstanding authorised balance (% kobo)', greatest(v_out,0);
  end if;
  if r.allocation_id is not null and not exists (select 1 from public.financial_allocations where id = r.allocation_id and status = 'authorised') then
    raise exception 'The linked allocation has not been authorised';
  end if;
  if exists (select 1 from public.beneficiaries b where b.id = r.beneficiary_id and b.is_government) then
    if r.engagement_id is null or exists (select 1 from public.provider_engagements e where e.id = r.engagement_id
                                          and (e.compliance_status <> 'cleared' or e.approval_status <> 'approved')) then
      raise exception 'COMPLIANCE: payments to government bodies require an approved engagement with cleared compliance (legal basis, official invoice/assessment, verified beneficiary, official channel)';
    end if;
  end if;

  select * into rule from public.approval_rules
   where is_active and r.amount_kobo >= min_amount_kobo and (max_amount_kobo is null or r.amount_kobo < max_amount_kobo)
   order by min_amount_kobo desc limit 1;
  if not found then raise exception 'No approval rule covers this amount; configure approval rules'; end if;

  perform set_config('app.payment_fsm', 'on', true);
  update public.payment_requests
     set status = 'awaiting_approval', submitted_at = now(), required_levels = rule.levels_required,
         current_level = 0, approval_rule_id = rule.id, allow_self_approval = rule.allow_self_approval, rejection_reason = null,
         submission_round = submission_round + 1
   where id = p_req;
  perform set_config('app.payment_fsm', 'off', true);

  insert into public.notifications (user_id, kind, title, body, link)
  select p.id, 'approval', 'Payment awaiting approval', r.reference || ' · ' || r.beneficiary_name, '/payments/' || r.id
  from public.profiles p join public.roles ro on ro.id = p.role_id
  where p.status = 'active' and ro.key = any(rule.approver_role_keys) and p.id <> r.requested_by;
end $$;

create or replace function public.decide_payment_request(p_req uuid, p_decision text, p_comments text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare r public.payment_requests; rule public.approval_rules; v_role text; v_limit bigint; v_level int;
begin
  perform private.require_perm('approve');
  if p_decision not in ('approved','rejected') then raise exception 'Invalid decision'; end if;
  select * into r from public.payment_requests where id = p_req for update;
  if r.status <> 'awaiting_approval' then raise exception 'Request is not awaiting approval'; end if;
  select * into rule from public.approval_rules where id = r.approval_rule_id;
  select ro.key, p.approval_limit_kobo into v_role, v_limit
  from public.profiles p join public.roles ro on ro.id = p.role_id where p.id = auth.uid();

  if r.requested_by = auth.uid() and not r.allow_self_approval then
    raise exception 'SEGREGATION_OF_DUTIES: you cannot approve your own payment request' using errcode = '42501';
  end if;
  if not public.is_super_admin() and not (v_role = any(rule.approver_role_keys)) then
    raise exception 'PERMISSION_DENIED: your role is not an authorised approver for this amount' using errcode = '42501';
  end if;
  if v_limit is not null and r.amount_kobo > v_limit and p_decision = 'approved' then
    raise exception 'APPROVAL_LIMIT: amount exceeds your approval limit' using errcode = '42501';
  end if;
  if exists (select 1 from public.payment_approvals a where a.request_id = p_req and a.approver_id = auth.uid()
             and a.round = r.submission_round) then
    raise exception 'SEGREGATION_OF_DUTIES: each approval level needs a different approver' using errcode = '42501';
  end if;
  if p_decision = 'rejected' and length(trim(coalesce(p_comments,''))) < 3 then
    raise exception 'A rejection comment is required';
  end if;

  v_level := r.current_level + 1;
  insert into public.payment_approvals (request_id, round, level, approver_id, decision, comments)
  values (p_req, r.submission_round, v_level, auth.uid(), p_decision, p_comments);

  perform set_config('app.payment_fsm', 'on', true);
  if p_decision = 'rejected' then
    update public.payment_requests set status = 'rejected', rejection_reason = p_comments, current_level = v_level where id = p_req;
  elsif v_level >= r.required_levels then
    update public.payment_requests set status = 'approved', current_level = v_level,
           final_approved_by = auth.uid(), final_approved_at = now() where id = p_req;
  else
    update public.payment_requests set current_level = v_level where id = p_req;
  end if;
  perform set_config('app.payment_fsm', 'off', true);

  insert into public.notifications (user_id, kind, title, body, link)
  values (r.requested_by, 'approval', 'Payment ' || p_decision || ' (level ' || v_level || ')', r.reference, '/payments/' || r.id);
end $$;

create or replace function public.mark_payment_processing(p_req uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.require_perm('manage_bank_transactions');
  perform set_config('app.payment_fsm', 'on', true);
  update public.payment_requests set status = 'processing' where id = p_req and status = 'approved';
  if not found then raise exception 'Only approved requests can move to processing'; end if;
  perform set_config('app.payment_fsm', 'off', true);
end $$;

-- Pay: posts the bank transaction and links it to the request
create or replace function public.record_payment(p_req uuid, p jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare r public.payment_requests; v_txn uuid;
begin
  perform private.require_perm('manage_bank_transactions');
  select * into r from public.payment_requests where id = p_req for update;
  if r.status not in ('approved','processing') then raise exception 'Payment request must be approved before payment'; end if;
  v_txn := public.post_transaction(p || jsonb_build_object(
    'category', r.category, 'amount_kobo', r.amount_kobo,
    'bank_account_id', coalesce(p->>'bank_account_id', r.source_bank_account_id::text),
    'recipient_name', r.beneficiary_name, 'recipient_bank', r.bank_name,
    'recipient_account_enc', r.account_number_enc, 'recipient_account_last4', r.account_number_last4,
    'company_id', r.company_id, 'application_id', r.application_id, 'allocation_id', r.allocation_id,
    'facilitator_assignment_id', r.facilitator_assignment_id, 'engagement_id', r.engagement_id,
    'beneficiary_id', r.beneficiary_id, 'payment_request_id', r.id,
    'purpose', coalesce(p->>'purpose', r.purpose), 'initiated_by', r.requested_by, 'approved_by', r.final_approved_by,
    'is_confidential', r.is_confidential));
  perform set_config('app.payment_fsm', 'on', true);
  update public.payment_requests set status = 'paid', paid_transaction_id = v_txn where id = p_req;
  perform set_config('app.payment_fsm', 'off', true);
  return v_txn;
end $$;

-- Keep request status in step with its transaction (reconciled / reversed)
create or replace function private.sync_payment_request_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.payment_request_id is null then return null; end if;
  perform set_config('app.payment_fsm', 'on', true);
  if new.status = 'reversed' and old.status = 'posted' then
    update public.payment_requests set status = 'reversed' where id = new.payment_request_id and paid_transaction_id = new.id;
  elsif new.reconciled and not old.reconciled then
    update public.payment_requests set status = 'reconciled' where id = new.payment_request_id and status = 'paid';
  end if;
  perform set_config('app.payment_fsm', 'off', true);
  return null;
end $$;
create trigger transactions_sync_payment_request after update on public.transactions
  for each row execute function private.sync_payment_request_status();

-- ---------------------------------------------------------------------
-- Refund workflow
-- ---------------------------------------------------------------------
create table public.workflow_stage_definitions (
  stage_no           int primary key check (stage_no between 1 and 17),
  name               text not null,
  description        text,
  responsible_office text,
  sla_days           int not null default 14 check (sla_days > 0),
  skippable          boolean not null default false,
  is_active          boolean not null default true
);
create trigger workflow_stage_definitions_audit after insert or update or delete on public.workflow_stage_definitions for each row execute function private.audit_row();

insert into public.workflow_stage_definitions (stage_no, name, description, responsible_office, sla_days, skippable) values
 (1,  'Company Onboarding',              'Register the company and collect initial documents.', 'Internal', 7, false),
 (2,  'Tax Credit Verification',         'Manually check tax credit status on TaxProMax or REV360; record verified amount, date, officer and evidence.', 'Internal', 7, false),
 (3,  'Application Letter Preparation',  'Prepare the refund application letter.', 'Internal', 5, false),
 (4,  'Submission to EC Office',         'Record submission date, acknowledgement and reference number.', 'EC Office', 3, false),
 (5,  'EC Referral to RARD',             'Record referral date, receiving office and supporting documents.', 'EC Office', 14, false),
 (6,  'RARD Referral to GD Office',      'Track the date and current status.', 'RARD', 14, false),
 (7,  'GD Audit Assignment',             'Record the audit office or team assigned by GD.', 'GD Office', 14, false),
 (8,  'Audit Communication and Engagement','Formal audit communications, queries, requested documents and responses.', 'Audit Team', 30, false),
 (9,  'External Auditor Engagement',     'Engage external professional auditors to prepare or obtain missing documents, if needed.', 'External Auditor', 21, true),
 (10, 'Audit Completion',                'Record audit findings, accepted amount, adjustments and outstanding issues.', 'Audit Team', 21, false),
 (11, 'Audit Report Returned to GD',     'Upload the audit report and record submission details.', 'GD Office', 7, false),
 (12, 'GD Referral to RARD',             'Track the referral for payment approval.', 'GD Office', 14, false),
 (13, 'Payment Approval',                'Record the approved refund amount, approval date and evidence.', 'RARD', 21, false),
 (14, 'Awaiting Payment',                'Track expected payment and follow-up activities.', 'RARD', 30, false),
 (15, 'Payment Received',                'Record actual amount received; linked automatically to the ledger.', 'Finance', 3, false),
 (16, 'Financial Distribution',          'Record approved beneficiary allocations and payments.', 'Finance', 14, false),
 (17, 'Reconciliation and Closure',      'Confirm every naira is accounted for and documentation is complete.', 'Finance', 7, false);

create table public.application_stages (
  id                        uuid primary key default gen_random_uuid(),
  application_id            uuid not null references public.refund_applications(id) on delete cascade,
  company_id                uuid not null references public.companies(id),
  stage_no                  int not null references public.workflow_stage_definitions(stage_no),
  status                    text not null default 'not_started' check (status in ('not_started','in_progress',
                              'awaiting_documents','awaiting_response','under_review','on_hold','delayed','completed',
                              'rejected','returned_for_correction','skipped')),
  assigned_officer_id       uuid references public.profiles(id),
  start_date                date,
  expected_completion_date  date,
  actual_completion_date    date,
  responsible_office        text,
  contact_person            text,
  comments                  text,
  next_action               text,
  reminder_date             date,
  approved_by               uuid references public.profiles(id),
  approved_at               timestamptz,
  details                   jsonb not null default '{}'::jsonb,   -- stage specific fields (submission ref, verified amount ...)
  sla_notified_at           timestamptz,
  updated_at                timestamptz not null default now(),
  unique (application_id, stage_no)
);
create trigger application_stages_touch before update on public.application_stages for each row execute function private.touch_updated_at();
create trigger application_stages_audit after insert or update or delete on public.application_stages for each row execute function private.audit_row();

create table public.workflow_history (
  id              bigserial primary key,
  application_id  uuid not null references public.refund_applications(id),
  company_id      uuid not null references public.companies(id),
  from_stage      int,
  to_stage        int,
  from_status     text,
  to_status       text,
  reason          text,
  actor_id        uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now()
);
create trigger workflow_history_immutable before update or delete on public.workflow_history
  for each row execute function private.block_mutation();

create or replace function private.seed_application_stages()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.application_stages (application_id, company_id, stage_no, status, responsible_office,
                                         assigned_officer_id, start_date, expected_completion_date)
  select new.id, new.company_id, d.stage_no,
         case when d.stage_no = 1 then 'in_progress' else 'not_started' end,
         d.responsible_office, new.assigned_officer_id,
         case when d.stage_no = 1 then (now() at time zone 'Africa/Lagos')::date end,
         case when d.stage_no = 1 then (now() at time zone 'Africa/Lagos')::date + d.sla_days end
  from public.workflow_stage_definitions d;
  insert into public.workflow_history (application_id, company_id, from_stage, to_stage, to_status, reason)
  values (new.id, new.company_id, null, 1, 'in_progress', 'Application created');
  return null;
end $$;
create trigger refund_applications_seed_stages after insert on public.refund_applications
  for each row execute function private.seed_application_stages();

-- Move an application forward/backward. Backward moves and skips need a reason.
create or replace function public.move_application_stage(p_app uuid, p_to int, p_reason text default null, p_skip_current boolean default false)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare a public.refund_applications; v_today date := (now() at time zone 'Africa/Lagos')::date; d public.workflow_stage_definitions;
begin
  perform private.require_perm('manage_workflow');
  select * into a from public.refund_applications where id = p_app for update;
  if not public.can_access_company(a.company_id) then raise exception 'PERMISSION_DENIED' using errcode='42501'; end if;
  if p_to = a.current_stage_no then return; end if;
  if p_to < 1 or p_to > 17 then raise exception 'Invalid stage'; end if;
  if (p_to < a.current_stage_no or p_skip_current or p_to > a.current_stage_no + 1) and length(trim(coalesce(p_reason,''))) < 5 then
    raise exception 'A reason is required to move backward or skip stages';
  end if;
  perform set_config('app.change_reason', coalesce(p_reason, 'Stage advanced'), true);

  if p_to > a.current_stage_no then
    -- complete (or skip) current and intermediate stages
    update public.application_stages s
       set status = case when s.stage_no = a.current_stage_no and not p_skip_current then 'completed'
                         when s.status = 'completed' then 'completed'
                         else 'skipped' end,
           actual_completion_date = coalesce(s.actual_completion_date, v_today)
     where s.application_id = p_app and s.stage_no >= a.current_stage_no and s.stage_no < p_to;
    if exists (select 1 from public.application_stages s join public.workflow_stage_definitions d2 using (stage_no)
               where s.application_id = p_app and s.stage_no > a.current_stage_no and s.stage_no < p_to and not d2.skippable)
       and not public.has_perm('approve') then
      raise exception 'Skipping non-skippable stages requires approve permission' using errcode = '42501';
    end if;
  else
    update public.application_stages s
       set status = case when s.stage_no = a.current_stage_no then 'returned_for_correction' else 'not_started' end,
           actual_completion_date = null
     where s.application_id = p_app and s.stage_no > p_to and s.stage_no <= a.current_stage_no;
  end if;

  select * into d from public.workflow_stage_definitions where stage_no = p_to;
  update public.application_stages
     set status = 'in_progress', start_date = v_today, expected_completion_date = v_today + d.sla_days,
         actual_completion_date = null, sla_notified_at = null,
         assigned_officer_id = coalesce(assigned_officer_id, a.assigned_officer_id)
   where application_id = p_app and stage_no = p_to;

  update public.refund_applications set current_stage_no = p_to,
         status = case when p_to = 17 and status = 'active' then status else status end
   where id = p_app;
  update public.companies set current_stage = d.name where id = a.company_id;

  insert into public.workflow_history (application_id, company_id, from_stage, to_stage, from_status, to_status, reason)
  values (p_app, a.company_id, a.current_stage_no, p_to, null, 'in_progress', p_reason);
end $$;

create or replace function public.close_application(p_app uuid, p_reason text default 'Reconciled and closed')
returns void language plpgsql volatile security definer set search_path = '' as $$
declare a public.refund_applications; v_unalloc bigint; v_outstanding bigint;
begin
  perform private.require_perm('approve');
  select * into a from public.refund_applications where id = p_app for update;
  select unallocated_kobo, outstanding_kobo into v_unalloc, v_outstanding from private.application_figures(p_app);
  if v_unalloc <> 0 or v_outstanding <> 0 then
    raise exception 'Cannot close: % kobo unallocated and % kobo outstanding must be resolved first', v_unalloc, v_outstanding;
  end if;
  perform set_config('app.change_reason', p_reason, true);
  update public.application_stages set status = 'completed', actual_completion_date = (now() at time zone 'Africa/Lagos')::date
   where application_id = p_app and stage_no = 17;
  update public.refund_applications set status = 'closed', current_stage_no = 17 where id = p_app;
  insert into public.workflow_history (application_id, company_id, from_stage, to_stage, to_status, reason)
  values (p_app, a.company_id, a.current_stage_no, 17, 'completed', p_reason);
end $$;

-- Stage 15 is completed automatically when a refund is received in the ledger
create or replace function private.stage_on_refund_received()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.category = 'refund_received' and new.application_id is not null then
    update public.application_stages
       set details = details || jsonb_build_object('transaction_id', new.id, 'transaction_reference', new.reference,
                                                   'amount_kobo', public.application_received_kobo(new.application_id),
                                                   'bank_account_id', new.bank_account_id, 'received_on', new.txn_date),
           status = 'completed', actual_completion_date = (new.txn_date at time zone 'Africa/Lagos')::date
     where application_id = new.application_id and stage_no = 15;
    insert into public.workflow_history (application_id, company_id, from_stage, to_stage, to_status, reason)
    values (new.application_id, new.company_id, 15, 15, 'completed', 'Refund receipt ' || new.reference || ' posted to ledger');
  end if;
  return null;
end $$;
create trigger transactions_stage_15 after insert on public.transactions
  for each row execute function private.stage_on_refund_received();
