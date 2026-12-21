-- =====================================================================
-- RefundPro :: 0003 Bank accounts, double-entry ledger, cashbook,
-- reversals, statement import and reconciliation
-- =====================================================================

create table public.ledger_accounts (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,
  name            text not null,
  account_type    text not null check (account_type in ('asset','liability','equity','income','expense')),
  system_key      text unique,
  bank_account_id uuid,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);

insert into public.ledger_accounts (code, name, account_type, system_key) values
  ('2100', 'Refund funds held for distribution', 'liability', 'refund_funds_held'),
  ('3000', 'Opening balance equity',             'equity',    'opening_equity'),
  ('4100', 'Other income',                       'income',    'other_income'),
  ('5100', 'Operational expenses',               'expense',   'operational_expenses'),
  ('5110', 'Transportation',                     'expense',   'transportation'),
  ('5120', 'Documentation',                      'expense',   'documentation'),
  ('5130', 'Bank charges',                       'expense',   'bank_charges'),
  ('5140', 'Professional fees',                  'expense',   'professional_fees'),
  ('5150', 'Reimbursements',                     'expense',   'reimbursement'),
  ('5190', 'Other expenses',                     'expense',   'other_expenses'),
  ('1900', 'Suspense / unidentified receipts',   'asset',     'suspense');

create table public.bank_accounts (
  id                   uuid primary key default gen_random_uuid(),
  bank_name            text not null,
  account_name         text not null,
  account_number_enc   text,
  account_number_last4 text,
  account_type         text not null default 'current' check (account_type in ('current','savings','domiciliary','escrow','other')),
  currency             text not null default 'NGN',
  opening_balance_kobo bigint not null default 0,
  opening_date         date not null default (now() at time zone 'Africa/Lagos')::date,
  status               text not null default 'active' check (status in ('active','dormant','closed')),
  is_confidential      boolean not null default false,
  ledger_account_id    uuid references public.ledger_accounts(id),
  notes                text,
  created_by           uuid references public.profiles(id) default auth.uid(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create trigger bank_accounts_touch before update on public.bank_accounts for each row execute function private.touch_updated_at();
create trigger bank_accounts_audit after insert or update or delete on public.bank_accounts for each row execute function private.audit_row();
alter table public.ledger_accounts add constraint ledger_accounts_bank_fk foreign key (bank_account_id) references public.bank_accounts(id);

create or replace function private.bank_account_ledger()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_code text; v_id uuid;
begin
  v_code := '1' || lpad(((select count(*) from public.ledger_accounts where account_type = 'asset' and bank_account_id is not null) + 1)::text, 3, '0');
  insert into public.ledger_accounts (code, name, account_type, bank_account_id)
  values (v_code, 'Bank: ' || new.bank_name || ' - ' || new.account_name, 'asset', new.id)
  returning id into v_id;
  update public.bank_accounts set ledger_account_id = v_id where id = new.id;
  return null;
end $$;
create trigger bank_accounts_ledger after insert on public.bank_accounts
  for each row execute function private.bank_account_ledger();

-- Opening balance may not be changed once transactions exist
create or replace function private.bank_account_guard()
returns trigger language plpgsql as $$
begin
  if new.opening_balance_kobo is distinct from old.opening_balance_kobo
     and exists (select 1 from public.transactions t where t.bank_account_id = old.id or t.counter_bank_account_id = old.id) then
    raise exception 'Opening balance is locked once transactions exist; post an adjustment instead';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Transactions (business documents) and ledger entries (double entry)
-- ---------------------------------------------------------------------
create table public.transactions (
  id                        uuid primary key default gen_random_uuid(),
  reference                 text not null unique default public.next_reference('TXN'),
  txn_date                  timestamptz not null,
  txn_type                  text not null check (txn_type in ('receipt','payment','transfer','charge','adjustment','reversal')),
  direction                 text not null check (direction in ('credit','debit')),  -- relative to bank_account_id
  amount_kobo               bigint not null check (amount_kobo > 0),
  transfer_charges_kobo     bigint not null default 0 check (transfer_charges_kobo >= 0),
  bank_account_id           uuid not null references public.bank_accounts(id),
  counter_bank_account_id   uuid references public.bank_accounts(id),
  category                  text not null check (category in ('refund_received','client_payment','facilitator_payment',
                               'auditor_payment','statutory_payment','professional_fees','operational_expenses',
                               'transportation','documentation','bank_charges','internal_transfer','reimbursement',
                               'other_income','other_expenses','reversal')),
  sender_name               text,
  recipient_name            text,
  recipient_bank            text,
  recipient_account_enc     text,
  recipient_account_last4   text,
  company_id                uuid references public.companies(id),
  application_id            uuid references public.refund_applications(id),
  allocation_id             uuid references public.financial_allocations(id),
  facilitator_assignment_id uuid references public.facilitator_assignments(id),
  engagement_id             uuid references public.provider_engagements(id),
  beneficiary_id            uuid references public.beneficiaries(id),
  payment_request_id        uuid,
  purpose                   text,
  bank_reference            text,
  session_id                text,
  payment_method            text not null default 'transfer' check (payment_method in ('transfer','cheque','cash','pos','direct_debit','other')),
  receipt_document_id       uuid,
  invoice_document_id       uuid,
  initiated_by              uuid references public.profiles(id),
  approved_by               uuid references public.profiles(id),
  recorded_by               uuid references public.profiles(id) default auth.uid(),
  verification_status       text not null default 'unverified' check (verification_status in ('unverified','verified','disputed')),
  notes                     text,
  status                    text not null default 'posted' check (status in ('posted','reversed')),
  reversal_of               uuid references public.transactions(id),
  reversed_by_txn           uuid references public.transactions(id),
  reversal_reason           text,
  duplicate_flag            boolean not null default false,
  is_confidential           boolean not null default false,
  reconciled                boolean not null default false,
  reconciliation_id         uuid,
  statement_line_id         uuid,
  created_at                timestamptz not null default now(),
  constraint transfer_needs_counter check (category <> 'internal_transfer' or
    (counter_bank_account_id is not null and counter_bank_account_id <> bank_account_id)),
  constraint reversal_of_unique unique (reversal_of)
);
create index transactions_bank_date_idx on public.transactions (bank_account_id, txn_date, created_at);
create index transactions_company_idx on public.transactions (company_id);
create index transactions_app_idx on public.transactions (application_id);
create index transactions_benef_idx on public.transactions (beneficiary_id);
create trigger transactions_audit after insert or update or delete on public.transactions for each row execute function private.audit_row();

create trigger bank_accounts_guard before update on public.bank_accounts for each row execute function private.bank_account_guard();

create table public.ledger_entries (
  id                uuid primary key default gen_random_uuid(),
  transaction_id    uuid not null references public.transactions(id),
  ledger_account_id uuid not null references public.ledger_accounts(id),
  debit_kobo        bigint not null default 0 check (debit_kobo >= 0),
  credit_kobo       bigint not null default 0 check (credit_kobo >= 0),
  company_id        uuid references public.companies(id),
  application_id    uuid references public.refund_applications(id),
  memo              text,
  created_at        timestamptz not null default now(),
  constraint one_sided check ((debit_kobo > 0) <> (credit_kobo > 0))
);
create index ledger_entries_txn_idx on public.ledger_entries (transaction_id);
create index ledger_entries_account_idx on public.ledger_entries (ledger_account_id);

-- Every transaction's ledger entries must balance (checked at commit)
create or replace function private.ledger_balance_check()
returns trigger language plpgsql as $$
declare v_dr bigint; v_cr bigint;
begin
  select coalesce(sum(debit_kobo),0), coalesce(sum(credit_kobo),0) into v_dr, v_cr
  from public.ledger_entries where transaction_id = new.transaction_id;
  if v_dr <> v_cr or v_dr = 0 then
    raise exception 'UNBALANCED: transaction % debits % <> credits %', new.transaction_id, v_dr, v_cr using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger ledger_entries_balanced after insert on public.ledger_entries
  deferrable initially deferred for each row execute function private.ledger_balance_check();

-- Ledger entries are append-only
create trigger ledger_entries_immutable before update or delete on public.ledger_entries
  for each row execute function private.block_mutation();

-- Transactions: never deleted; only non-financial status fields may change
create or replace function private.transactions_guard()
returns trigger language plpgsql as $$
begin
  if current_setting('app.demo_clear', true) = 'on' then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    raise exception 'IMMUTABLE: posted transactions cannot be deleted; post a reversal' using errcode = '42501';
  end if;
  if (new.txn_date, new.txn_type, new.direction, new.amount_kobo, new.transfer_charges_kobo, new.bank_account_id,
      new.counter_bank_account_id, new.category, new.company_id, new.application_id, new.allocation_id,
      new.facilitator_assignment_id, new.engagement_id, new.beneficiary_id, new.recipient_name,
      new.recipient_account_enc, new.bank_reference, new.reversal_of, new.recorded_by, new.created_at, new.reference)
     is distinct from
     (old.txn_date, old.txn_type, old.direction, old.amount_kobo, old.transfer_charges_kobo, old.bank_account_id,
      old.counter_bank_account_id, old.category, old.company_id, old.application_id, old.allocation_id,
      old.facilitator_assignment_id, old.engagement_id, old.beneficiary_id, old.recipient_name,
      old.recipient_account_enc, old.bank_reference, old.reversal_of, old.recorded_by, old.created_at, old.reference) then
    raise exception 'IMMUTABLE: financial fields of a posted transaction cannot be changed; reverse and re-post' using errcode = '42501';
  end if;
  if (new.status, new.reversed_by_txn) is distinct from (old.status, old.reversed_by_txn)
     and current_setting('app.reversing', true) is distinct from 'on' then
    raise exception 'IMMUTABLE: use reverse_transaction()' using errcode = '42501';
  end if;
  if old.receipt_document_id is not null and new.receipt_document_id is distinct from old.receipt_document_id then
    raise exception 'IMMUTABLE: an attached receipt cannot be replaced' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger transactions_guard before update or delete on public.transactions
  for each row execute function private.transactions_guard();
create trigger transactions_no_truncate before truncate on public.transactions
  for each statement execute function private.block_mutation();

-- Ledger account used on the "other side" of a bank movement
create or replace function private.contra_account(p_category text)
returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.ledger_accounts where system_key = case
    when p_category in ('refund_received','client_payment','facilitator_payment','auditor_payment','statutory_payment')
         then 'refund_funds_held'
    when p_category = 'professional_fees'     then 'professional_fees'
    when p_category = 'operational_expenses'  then 'operational_expenses'
    when p_category = 'transportation'        then 'transportation'
    when p_category = 'documentation'         then 'documentation'
    when p_category = 'bank_charges'          then 'bank_charges'
    when p_category = 'reimbursement'         then 'reimbursement'
    when p_category = 'other_income'          then 'other_income'
    when p_category = 'other_expenses'        then 'other_expenses'
    end
$$;

-- ---------------------------------------------------------------------
-- Posting API. The only way to create transactions/ledger entries.
-- p jsonb keys mirror the transactions columns; amounts in kobo.
-- Raises DUPLICATE_SUSPECTED unless p.confirm_duplicate = true.
-- ---------------------------------------------------------------------
create or replace function public.post_transaction(p jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  t public.transactions;
  v_bank_ledger uuid; v_counter_ledger uuid; v_contra uuid; v_charges_acc uuid;
  v_dup boolean;
  v_outstanding bigint;
begin
  perform private.require_perm('manage_bank_transactions');
  if not public.is_staff() then raise exception 'PERMISSION_DENIED' using errcode = '42501'; end if;

  t.id                       := gen_random_uuid();
  t.reference                := public.next_reference('TXN');
  t.txn_date                 := coalesce((p->>'txn_date')::timestamptz, now());
  t.category                 := p->>'category';
  t.amount_kobo              := (p->>'amount_kobo')::bigint;
  t.transfer_charges_kobo    := coalesce((p->>'transfer_charges_kobo')::bigint, 0);
  t.bank_account_id          := (p->>'bank_account_id')::uuid;
  t.counter_bank_account_id  := nullif(p->>'counter_bank_account_id','')::uuid;
  t.sender_name              := p->>'sender_name';
  t.recipient_name           := p->>'recipient_name';
  t.recipient_bank           := p->>'recipient_bank';
  t.recipient_account_enc    := p->>'recipient_account_enc';
  t.recipient_account_last4  := p->>'recipient_account_last4';
  t.company_id               := nullif(p->>'company_id','')::uuid;
  t.application_id           := nullif(p->>'application_id','')::uuid;
  t.allocation_id            := nullif(p->>'allocation_id','')::uuid;
  t.facilitator_assignment_id:= nullif(p->>'facilitator_assignment_id','')::uuid;
  t.engagement_id            := nullif(p->>'engagement_id','')::uuid;
  t.beneficiary_id           := nullif(p->>'beneficiary_id','')::uuid;
  t.payment_request_id       := nullif(p->>'payment_request_id','')::uuid;
  t.purpose                  := p->>'purpose';
  t.bank_reference           := nullif(trim(p->>'bank_reference'),'');
  t.session_id               := p->>'session_id';
  t.payment_method           := coalesce(p->>'payment_method','transfer');
  t.receipt_document_id      := nullif(p->>'receipt_document_id','')::uuid;
  t.invoice_document_id      := nullif(p->>'invoice_document_id','')::uuid;
  t.initiated_by             := coalesce(nullif(p->>'initiated_by','')::uuid, auth.uid());
  t.approved_by              := nullif(p->>'approved_by','')::uuid;
  t.recorded_by              := auth.uid();
  t.notes                    := p->>'notes';
  t.status                   := 'posted';
  t.verification_status      := 'unverified';
  t.reconciled               := false;
  t.is_confidential          := coalesce((p->>'is_confidential')::boolean, false);
  t.statement_line_id        := nullif(p->>'statement_line_id','')::uuid;
  t.created_at               := now();

  if t.amount_kobo is null or t.amount_kobo <= 0 then raise exception 'Amount must be greater than zero'; end if;
  if t.category is null or t.category = 'reversal' then raise exception 'Invalid category'; end if;

  -- Derive type / direction from category
  if t.category in ('refund_received','other_income') then
    t.txn_type := 'receipt'; t.direction := 'credit';
  elsif t.category = 'internal_transfer' then
    t.txn_type := 'transfer'; t.direction := 'debit';
  elsif t.category = 'bank_charges' then
    t.txn_type := 'charge'; t.direction := 'debit';
  else
    t.txn_type := 'payment'; t.direction := 'debit';
  end if;

  -- Links must be consistent
  if t.application_id is not null then
    select company_id into t.company_id from public.refund_applications where id = t.application_id;
  end if;
  if t.allocation_id is not null then
    select application_id, company_id into t.application_id, t.company_id
    from public.financial_allocations where id = t.allocation_id;
  end if;
  if t.facilitator_assignment_id is not null then
    select allocation_id, coalesce(t.application_id, application_id), company_id,
           (select beneficiary_id from public.facilitators f where f.id = fa.facilitator_id)
      into t.allocation_id, t.application_id, t.company_id, t.beneficiary_id
    from public.facilitator_assignments fa where fa.id = t.facilitator_assignment_id;
  end if;
  if t.engagement_id is not null then
    select coalesce(t.allocation_id, e.allocation_id), coalesce(t.application_id, e.application_id), e.company_id,
           sp.beneficiary_id
      into t.allocation_id, t.application_id, t.company_id, t.beneficiary_id
    from public.provider_engagements e join public.service_providers sp on sp.id = e.provider_id
    where e.id = t.engagement_id;
    if exists (select 1 from public.provider_engagements e where e.id = t.engagement_id
               and (e.approval_status <> 'approved' or e.compliance_status in ('pending_review','flagged'))) then
      raise exception 'COMPLIANCE: engagement must be approved and compliance-cleared before payment' using errcode = '23514';
    end if;
  end if;
  if t.category = 'refund_received' and t.application_id is null then
    raise exception 'A refund receipt must be linked to a refund application';
  end if;
  if t.company_id is not null and not public.can_access_company(t.company_id) then
    raise exception 'PERMISSION_DENIED: no access to company' using errcode = '42501';
  end if;
  if exists (select 1 from public.beneficiaries b where b.id = t.beneficiary_id and b.is_government)
     and t.engagement_id is null then
    raise exception 'COMPLIANCE: payments to government bodies must reference a compliance-cleared engagement (official invoice/assessment)'
      using errcode = '23514';
  end if;

  -- Overpayment guard for allocation-linked payouts
  if t.direction = 'debit' and t.allocation_id is not null then
    select fa.effective_kobo - coalesce((select sum(case when x.direction='debit' then x.amount_kobo else -x.amount_kobo end)
                                       from public.transactions x
                                       where x.allocation_id = fa.id and x.category <> 'refund_received'), 0)
      into v_outstanding
    from public.financial_allocations fa where fa.id = t.allocation_id;
    if t.facilitator_assignment_id is not null then
      select fa.amount_kobo - coalesce((select sum(case when x.direction='debit' then x.amount_kobo else -x.amount_kobo end)
                                        from public.transactions x where x.facilitator_assignment_id = fa.id), 0)
        into v_outstanding
      from public.facilitator_assignments fa where fa.id = t.facilitator_assignment_id;
    end if;
    if t.amount_kobo > v_outstanding and not coalesce((p->>'confirm_overpayment')::boolean, false) then
      raise exception 'OVERPAYMENT: amount exceeds outstanding balance of % kobo', v_outstanding using errcode = 'P0001';
    end if;
  end if;

  -- Duplicate detection
  select exists (
    select 1 from public.transactions x
    where x.status = 'posted' and x.bank_account_id = t.bank_account_id and x.amount_kobo = t.amount_kobo
      and x.direction = t.direction and x.category <> 'reversal'
      and ((t.bank_reference is not null and x.bank_reference = t.bank_reference)
        or (t.session_id is not null and x.session_id = t.session_id)
        or (coalesce(x.recipient_account_last4,'') = coalesce(t.recipient_account_last4,'')
            and coalesce(lower(x.recipient_name),'') = coalesce(lower(t.recipient_name),'')
            and abs(extract(epoch from (x.txn_date - t.txn_date))) < 86400*2))
  ) into v_dup;
  if v_dup and not coalesce((p->>'confirm_duplicate')::boolean, false) then
    raise exception 'DUPLICATE_SUSPECTED: a matching transaction already exists' using errcode = 'P0001';
  end if;
  t.duplicate_flag := v_dup;

  insert into public.transactions select t.*;

  select ledger_account_id into v_bank_ledger from public.bank_accounts where id = t.bank_account_id and status = 'active';
  if v_bank_ledger is null then raise exception 'Bank account not found or not active'; end if;

  if t.category = 'internal_transfer' then
    select ledger_account_id into v_counter_ledger from public.bank_accounts where id = t.counter_bank_account_id and status = 'active';
    if v_counter_ledger is null then raise exception 'Destination bank account not found or not active'; end if;
    insert into public.ledger_entries (transaction_id, ledger_account_id, debit_kobo, credit_kobo, memo)
    values (t.id, v_counter_ledger, t.amount_kobo, 0, 'Internal transfer in'),
           (t.id, v_bank_ledger, 0, t.amount_kobo, 'Internal transfer out');
  else
    v_contra := private.contra_account(t.category);
    if t.direction = 'credit' then
      insert into public.ledger_entries (transaction_id, ledger_account_id, debit_kobo, credit_kobo, company_id, application_id, memo)
      values (t.id, v_bank_ledger, t.amount_kobo, 0, t.company_id, t.application_id, t.category),
             (t.id, v_contra, 0, t.amount_kobo, t.company_id, t.application_id, t.category);
    else
      insert into public.ledger_entries (transaction_id, ledger_account_id, debit_kobo, credit_kobo, company_id, application_id, memo)
      values (t.id, v_contra, t.amount_kobo, 0, t.company_id, t.application_id, t.category),
             (t.id, v_bank_ledger, 0, t.amount_kobo, t.company_id, t.application_id, t.category);
    end if;
  end if;

  if t.transfer_charges_kobo > 0 then
    v_charges_acc := private.contra_account('bank_charges');
    insert into public.ledger_entries (transaction_id, ledger_account_id, debit_kobo, credit_kobo, company_id, memo)
    values (t.id, v_charges_acc, t.transfer_charges_kobo, 0, t.company_id, 'Transfer charges'),
           (t.id, v_bank_ledger, 0, t.transfer_charges_kobo, t.company_id, 'Transfer charges');
  end if;

  return t.id;
end $$;

-- ---------------------------------------------------------------------
-- Reversal: creates an opposite, linked transaction. Original kept.
-- ---------------------------------------------------------------------
create or replace function public.reverse_transaction(p_txn uuid, p_reason text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  o public.transactions;
  v_new uuid := gen_random_uuid();
begin
  perform private.require_perm('manage_bank_transactions');
  perform private.require_perm('approve');
  if length(trim(coalesce(p_reason,''))) < 5 then raise exception 'A reversal reason (min 5 chars) is required'; end if;
  select * into o from public.transactions where id = p_txn for update;
  if not found then raise exception 'Transaction not found'; end if;
  if o.status <> 'posted' then raise exception 'Transaction is already reversed'; end if;
  if o.category = 'reversal' then raise exception 'A reversal cannot itself be reversed; post a new entry'; end if;
  if o.company_id is not null and not public.can_access_company(o.company_id) then
    raise exception 'PERMISSION_DENIED' using errcode = '42501';
  end if;

  perform set_config('app.change_reason', p_reason, true);
  insert into public.transactions (id, reference, txn_date, txn_type, direction, amount_kobo, transfer_charges_kobo,
      bank_account_id, counter_bank_account_id, category, sender_name, recipient_name, recipient_bank,
      recipient_account_enc, recipient_account_last4, company_id, application_id, allocation_id,
      facilitator_assignment_id, engagement_id, beneficiary_id, payment_request_id, purpose, bank_reference,
      payment_method, initiated_by, approved_by, recorded_by, notes, status, reversal_of, reversal_reason, is_confidential)
  values (v_new, public.next_reference('TXN'), now(), 'reversal',
      case when o.direction = 'credit' then 'debit' else 'credit' end,
      o.amount_kobo, o.transfer_charges_kobo, o.bank_account_id, o.counter_bank_account_id, 'reversal',
      o.sender_name, o.recipient_name, o.recipient_bank, o.recipient_account_enc, o.recipient_account_last4,
      o.company_id, o.application_id, o.allocation_id, o.facilitator_assignment_id, o.engagement_id, o.beneficiary_id,
      o.payment_request_id, 'Reversal of ' || o.reference, null, o.payment_method, auth.uid(), auth.uid(), auth.uid(),
      p_reason, 'posted', o.id, p_reason, o.is_confidential);

  -- Mirror every ledger line of the original
  insert into public.ledger_entries (transaction_id, ledger_account_id, debit_kobo, credit_kobo, company_id, application_id, memo)
  select v_new, ledger_account_id, credit_kobo, debit_kobo, company_id, application_id, 'Reversal: ' || coalesce(memo,'')
  from public.ledger_entries where transaction_id = o.id;

  perform set_config('app.reversing', 'on', true);
  update public.transactions set status = 'reversed', reversed_by_txn = v_new, reversal_reason = p_reason where id = o.id;
  perform set_config('app.reversing', 'off', true);
  return v_new;
end $$;

-- Signed effect of a transaction on the bank account it is posted against
-- (credit +, debit -, transfer charges always -). Reversals carry the
-- opposite direction so sums net to zero.
create or replace function public.txn_bank_effect(t public.transactions)
returns bigint language sql immutable as $$
  select (case when t.direction = 'credit' then t.amount_kobo else -t.amount_kobo end)
       + (case when t.category = 'reversal' then t.transfer_charges_kobo else -t.transfer_charges_kobo end)
$$;

-- Amount actually received for an application (net of reversals)
create or replace function public.application_received_kobo(p_app uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case when t.category = 'refund_received' then t.amount_kobo
                           when t.category = 'reversal' and o.category = 'refund_received' then -t.amount_kobo
                           else 0 end), 0)::bigint
  from public.transactions t
  left join public.transactions o on o.id = t.reversal_of
  where t.application_id = p_app
$$;

-- Net amount paid out against an allocation / assignment / beneficiary
create or replace function public.paid_against(p_col text, p_id uuid)
returns bigint language plpgsql stable security definer set search_path = '' as $$
declare v bigint;
begin
  execute format($q$
    select coalesce(sum(case when t.category = 'reversal' then
                          case when o.direction = 'debit' and o.category not in ('refund_received','other_income','internal_transfer') then -t.amount_kobo else 0 end
                        when t.direction = 'debit' and t.category not in ('internal_transfer','bank_charges') then t.amount_kobo
                        else 0 end), 0)
    from public.transactions t left join public.transactions o on o.id = t.reversal_of
    where t.%I = $1 $q$, p_col) into v using p_id;
  return v;
end $$;

-- When refunds are received/reversed, re-compute allocations that use the received basis
create or replace function private.after_transaction_posted()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_app uuid := new.application_id; v_orig_cat text;
begin
  if new.category = 'reversal' then
    select category into v_orig_cat from public.transactions where id = new.reversal_of;
  end if;
  if v_app is not null and (new.category = 'refund_received' or v_orig_cat = 'refund_received') then
    update public.financial_allocations set updated_at = now()
     where application_id = v_app and basis = 'received_amount' and status <> 'cancelled';
  end if;
  return null;
end $$;
create trigger transactions_after_post after insert on public.transactions
  for each row execute function private.after_transaction_posted();

-- ---------------------------------------------------------------------
-- Bank statements & reconciliation
-- ---------------------------------------------------------------------
create table public.bank_statements (
  id                    uuid primary key default gen_random_uuid(),
  bank_account_id       uuid not null references public.bank_accounts(id),
  period_start          date not null,
  period_end            date not null,
  opening_balance_kobo  bigint,
  closing_balance_kobo  bigint not null,
  document_id           uuid,
  source_filename       text,
  uploaded_by           uuid references public.profiles(id) default auth.uid(),
  created_at            timestamptz not null default now(),
  check (period_end >= period_start)
);
create trigger bank_statements_audit after insert or update or delete on public.bank_statements for each row execute function private.audit_row();

create table public.bank_statement_lines (
  id                     uuid primary key default gen_random_uuid(),
  statement_id           uuid not null references public.bank_statements(id) on delete cascade,
  bank_account_id        uuid not null references public.bank_accounts(id),
  line_date              date not null,
  description            text,
  reference              text,
  amount_kobo            bigint not null check (amount_kobo <> 0),  -- + credit / - debit
  balance_kobo           bigint,
  line_hash              text not null,
  status                 text not null default 'unmatched' check (status in ('unmatched','matched','ignored')),
  matched_transaction_id uuid references public.transactions(id),
  matched_by             uuid references public.profiles(id),
  matched_at             timestamptz,
  created_at             timestamptz not null default now(),
  unique (bank_account_id, line_hash)
);
create trigger bank_statement_lines_audit after update on public.bank_statement_lines for each row execute function private.audit_row();

create table public.reconciliations (
  id                     uuid primary key default gen_random_uuid(),
  bank_account_id        uuid not null references public.bank_accounts(id),
  statement_id           uuid references public.bank_statements(id),
  period_end             date not null,
  statement_balance_kobo bigint not null,
  ledger_balance_kobo    bigint not null,
  difference_kobo        bigint generated always as (statement_balance_kobo - ledger_balance_kobo) stored,
  status                 text not null default 'draft' check (status in ('draft','completed')),
  notes                  text,
  completed_by           uuid references public.profiles(id),
  completed_at           timestamptz,
  created_by             uuid references public.profiles(id) default auth.uid(),
  created_at             timestamptz not null default now()
);
create trigger reconciliations_audit after insert or update or delete on public.reconciliations for each row execute function private.audit_row();
alter table public.transactions add constraint transactions_reconciliation_fk foreign key (reconciliation_id) references public.reconciliations(id);
alter table public.transactions add constraint transactions_statement_line_fk foreign key (statement_line_id) references public.bank_statement_lines(id);

-- Ledger (book) balance of a bank account as at a date (inclusive)
create or replace function public.bank_ledger_balance(p_bank uuid, p_as_of timestamptz default null)
returns bigint language sql stable security definer set search_path = '' as $$
  select b.opening_balance_kobo + coalesce((
    select sum(le.debit_kobo - le.credit_kobo)
    from public.ledger_entries le join public.transactions t on t.id = le.transaction_id
    where le.ledger_account_id = b.ledger_account_id and (p_as_of is null or t.txn_date <= p_as_of)), 0)
  from public.bank_accounts b where b.id = p_bank
$$;

-- Import statement lines (rows: [{date, description, reference, amount_kobo, balance_kobo}])
create or replace function public.import_statement_lines(p_statement uuid, p_rows jsonb)
returns table (inserted int, duplicates int)
language plpgsql volatile security definer set search_path = '' as $$
declare v_bank uuid; r jsonb; v_hash text; v_ins int := 0; v_dup int := 0;
begin
  perform private.require_perm('manage_bank_transactions');
  select bank_account_id into v_bank from public.bank_statements where id = p_statement;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_hash := encode(extensions.digest(concat_ws('|', r->>'date', r->>'amount_kobo', coalesce(r->>'reference',''),
                                                 coalesce(r->>'description',''), coalesce(r->>'balance_kobo','')), 'sha256'), 'hex');
    begin
      insert into public.bank_statement_lines (statement_id, bank_account_id, line_date, description, reference,
                                               amount_kobo, balance_kobo, line_hash)
      values (p_statement, v_bank, (r->>'date')::date, r->>'description', nullif(r->>'reference',''),
              (r->>'amount_kobo')::bigint, nullif(r->>'balance_kobo','')::bigint, v_hash);
      v_ins := v_ins + 1;
    exception when unique_violation then v_dup := v_dup + 1;
    end;
  end loop;
  return query select v_ins, v_dup;
end $$;

-- Automatic matching: same account, same signed amount, date within 3 days, reference preferred
create or replace function public.auto_match_statement(p_statement uuid)
returns int language plpgsql volatile security definer set search_path = '' as $$
declare l record; v_txn uuid; v_count int := 0;
begin
  perform private.require_perm('manage_bank_transactions');
  for l in select * from public.bank_statement_lines where statement_id = p_statement and status = 'unmatched' order by line_date loop
    select t.id into v_txn
    from public.transactions t
    where t.bank_account_id = l.bank_account_id
      and public.txn_bank_effect(t) = l.amount_kobo
      and abs((t.txn_date at time zone 'Africa/Lagos')::date - l.line_date) <= 3
      and t.statement_line_id is null
      and not exists (select 1 from public.bank_statement_lines s where s.matched_transaction_id = t.id)
    order by (t.bank_reference is not null and l.reference is not null and t.bank_reference = l.reference) desc,
             abs((t.txn_date at time zone 'Africa/Lagos')::date - l.line_date)
    limit 1;
    if v_txn is not null then
      perform public.match_statement_line(l.id, v_txn);
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end $$;

create or replace function public.match_statement_line(p_line uuid, p_txn uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.require_perm('manage_bank_transactions');
  update public.bank_statement_lines set status = 'matched', matched_transaction_id = p_txn,
         matched_by = auth.uid(), matched_at = now()
   where id = p_line and status = 'unmatched';
  update public.transactions set statement_line_id = p_line, verification_status = 'verified' where id = p_txn;
end $$;

create or replace function public.unmatch_statement_line(p_line uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_txn uuid;
begin
  perform private.require_perm('manage_bank_transactions');
  select matched_transaction_id into v_txn from public.bank_statement_lines where id = p_line;
  if exists (select 1 from public.transactions where id = v_txn and reconciled) then
    raise exception 'Cannot unmatch a line in a completed reconciliation';
  end if;
  update public.bank_statement_lines set status = 'unmatched', matched_transaction_id = null, matched_by = null, matched_at = null where id = p_line;
  update public.transactions set statement_line_id = null where id = v_txn;
end $$;

create or replace function public.complete_reconciliation(p_recon uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare r public.reconciliations;
begin
  perform private.require_perm('manage_bank_transactions');
  perform private.require_perm('approve');
  select * into r from public.reconciliations where id = p_recon for update;
  if r.status = 'completed' then raise exception 'Already completed'; end if;
  update public.reconciliations
     set ledger_balance_kobo = public.bank_ledger_balance(r.bank_account_id, (r.period_end + 1)::timestamp at time zone 'Africa/Lagos'),
         status = 'completed', completed_by = auth.uid(), completed_at = now()
   where id = p_recon;
  update public.transactions t set reconciled = true, reconciliation_id = p_recon
   where t.bank_account_id = r.bank_account_id and t.statement_line_id is not null and not t.reconciled
     and (t.txn_date at time zone 'Africa/Lagos')::date <= r.period_end;
end $$;

-- ---------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------
-- Movements per bank account (internal transfers appear on both accounts)
create or replace view public.v_bank_movements as
select t.id as transaction_id, t.bank_account_id as account_id, public.txn_bank_effect(t) as effect_kobo
from public.transactions t
union all
select t.id, t.counter_bank_account_id,
       case when t.direction = 'debit' then t.amount_kobo else -t.amount_kobo end
from public.transactions t where t.counter_bank_account_id is not null;
revoke all on public.v_bank_movements from anon, authenticated;

-- Cashbook with running balance. Computed over ALL rows so balances are
-- always true; rows are only returned to users with bank permission and
-- confidential details are masked for users without clearance.
create or replace view public.v_cashbook as
with m as (
  select mv.*, t.txn_date, t.created_at,
         b.opening_balance_kobo + sum(mv.effect_kobo) over (
           partition by mv.account_id order by t.txn_date, t.created_at, t.id, mv.effect_kobo
           rows between unbounded preceding and current row)::bigint as running_balance_kobo
  from public.v_bank_movements mv
  join public.transactions t on t.id = mv.transaction_id
  join public.bank_accounts b on b.id = mv.account_id)
select t.id, t.reference, t.txn_date, t.txn_type, t.direction, t.amount_kobo, t.transfer_charges_kobo,
       m.account_id, t.bank_account_id, t.counter_bank_account_id, t.category,
       case when t.is_confidential and not public.has_perm('view_confidential_finance') then 'Confidential' else t.sender_name end as sender_name,
       case when t.is_confidential and not public.has_perm('view_confidential_finance') then 'Confidential' else t.recipient_name end as recipient_name,
       case when t.is_confidential and not public.has_perm('view_confidential_finance') then null else t.recipient_bank end as recipient_bank,
       case when t.is_confidential and not public.has_perm('view_confidential_finance') then null else t.recipient_account_last4 end as recipient_account_last4,
       t.company_id, t.application_id, t.allocation_id, t.facilitator_assignment_id, t.engagement_id,
       case when t.is_confidential and not public.has_perm('view_confidential_finance') then null else t.beneficiary_id end as beneficiary_id,
       t.payment_request_id,
       case when t.is_confidential and not public.has_perm('view_confidential_finance') then 'Confidential payment' else t.purpose end as purpose,
       t.bank_reference, t.session_id, t.payment_method, t.receipt_document_id, t.invoice_document_id,
       t.initiated_by, t.approved_by, t.recorded_by, t.verification_status, t.notes, t.status, t.reversal_of,
       t.reversed_by_txn, t.reversal_reason, t.duplicate_flag, t.is_confidential, t.reconciled, t.reconciliation_id,
       t.statement_line_id, t.created_at,
       m.effect_kobo, m.running_balance_kobo
from m join public.transactions t on t.id = m.transaction_id
where public.is_staff() and public.has_perm('view_bank_transactions')
  and (t.company_id is null or public.can_access_company(t.company_id));

create or replace view public.v_bank_balances as
select b.id, b.bank_name, b.account_name, b.account_number_last4, b.account_type, b.status, b.is_confidential,
       b.opening_balance_kobo, b.opening_date,
       public.bank_ledger_balance(b.id) as calculated_balance_kobo,
       (select r.statement_balance_kobo from public.reconciliations r
         where r.bank_account_id = b.id and r.status = 'completed' order by r.period_end desc limit 1) as reconciled_balance_kobo,
       (select r.period_end from public.reconciliations r
         where r.bank_account_id = b.id and r.status = 'completed' order by r.period_end desc limit 1) as reconciled_to,
       (select count(*) from public.bank_statement_lines l where l.bank_account_id = b.id and l.status = 'unmatched') as unmatched_lines,
       (select count(*) from public.transactions t where t.bank_account_id = b.id and t.statement_line_id is null) as unmatched_transactions
from public.bank_accounts b
where public.is_staff() and public.has_perm('view_bank_transactions')
  and (not b.is_confidential or public.has_perm('view_confidential_finance'));

-- Trial balance (must always net to zero)
create or replace view public.v_trial_balance with (security_invoker = true) as
select la.code, la.name, la.account_type,
       coalesce(sum(le.debit_kobo),0) as debit_kobo, coalesce(sum(le.credit_kobo),0) as credit_kobo
from public.ledger_accounts la left join public.ledger_entries le on le.ledger_account_id = la.id
group by la.id, la.code, la.name, la.account_type;
