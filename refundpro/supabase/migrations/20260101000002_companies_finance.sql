-- =====================================================================
-- RefundPro :: 0002 Companies, refund applications, allocation engine,
-- facilitators, service providers (auditors etc.) and beneficiaries
-- =====================================================================

-- ---------------------------------------------------------------------
-- Companies
-- ---------------------------------------------------------------------
create table public.companies (
  id                     uuid primary key default gen_random_uuid(),
  reference              text not null unique default public.next_reference('COMP'),
  name                   text not null check (length(trim(name)) > 1),
  registration_number    text,
  tin                    text,
  address                text,
  contact_name           text,
  phone                  text,
  email                  text,
  bank_name              text,
  account_name           text,
  account_number_enc     text,           -- AES-256-GCM ciphertext (application key)
  account_number_last4   text check (account_number_last4 is null or account_number_last4 ~ '^[0-9]{1,4}$'),
  tax_office             text,
  tax_jurisdiction       text,
  verification_platform  text check (verification_platform in ('TaxProMax','REV360','Other')),
  onboarding_date        date default (now() at time zone 'Africa/Lagos')::date,
  case_officer_id        uuid references public.profiles(id),
  facilitator_id         uuid,           -- FK added after facilitators exists
  current_stage          text,
  internal_notes         text,
  next_action            text,
  next_action_date       date,
  archived_at            timestamptz,
  archived_by            uuid references public.profiles(id),
  created_by             uuid references public.profiles(id) default auth.uid(),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index companies_name_trgm on public.companies using gin (name extensions.gin_trgm_ops);
create index companies_tin_idx on public.companies (lower(tin));
create index companies_reg_idx on public.companies (lower(registration_number));
create trigger companies_touch before update on public.companies for each row execute function private.touch_updated_at();
create trigger companies_audit after insert or update or delete on public.companies for each row execute function private.audit_row();

-- Per-user company access (staff and clients)
create table public.company_assignments (
  user_id             uuid not null references public.profiles(id) on delete cascade,
  company_id          uuid not null references public.companies(id) on delete cascade,
  can_view_finance    boolean not null default true,
  can_view_documents  boolean not null default true,
  can_download        boolean not null default true,
  assigned_by         uuid references public.profiles(id) default auth.uid(),
  created_at          timestamptz not null default now(),
  primary key (user_id, company_id)
);
create trigger company_assignments_audit after insert or update or delete on public.company_assignments
  for each row execute function private.audit_row();

create or replace function public.can_access_company(p_company uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_active_user() and (
    public.is_super_admin()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.all_companies and p.user_type = 'staff')
    or exists (select 1 from public.company_assignments a where a.user_id = auth.uid() and a.company_id = p_company))
$$;

create or replace function public.can_company_finance(p_company uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_staff() and public.has_perm('view') and (
    public.is_super_admin()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.all_companies)
    or exists (select 1 from public.company_assignments a
               where a.user_id = auth.uid() and a.company_id = p_company and a.can_view_finance))
$$;

-- Staff with view permission on the company (clients never use base tables)
create or replace function public.staff_can_view(p_company uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_staff() and public.has_perm('view') and public.can_access_company(p_company)
$$;

-- Duplicate warning (name similarity, registration number, TIN)
create or replace function public.find_company_duplicates(p_name text, p_reg text, p_tin text, p_exclude uuid default null)
returns table (id uuid, reference text, name text, registration_number text, tin text, reason text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.reference, c.name, c.registration_number, c.tin,
         concat_ws(', ',
           case when extensions.similarity(lower(c.name), lower(coalesce(p_name,''))) > 0.55 then 'similar name' end,
           case when nullif(trim(p_reg),'') is not null and lower(trim(c.registration_number)) = lower(trim(p_reg)) then 'same registration number' end,
           case when nullif(trim(p_tin),'') is not null and lower(trim(c.tin)) = lower(trim(p_tin)) then 'same TIN' end)
  from public.companies c
  where public.is_staff() and public.has_perm('view')
    and (p_exclude is null or c.id <> p_exclude)
    and (extensions.similarity(lower(c.name), lower(coalesce(p_name,''))) > 0.55
      or (nullif(trim(p_reg),'') is not null and lower(trim(c.registration_number)) = lower(trim(p_reg)))
      or (nullif(trim(p_tin),'') is not null and lower(trim(c.tin)) = lower(trim(p_tin))))
  limit 10
$$;

-- ---------------------------------------------------------------------
-- Refund applications (a company can have many, per year / tax period)
-- ---------------------------------------------------------------------
create table public.refund_applications (
  id                       uuid primary key default gen_random_uuid(),
  reference                text not null unique default public.next_reference('REF'),
  company_id               uuid not null references public.companies(id),
  tax_year                 int  not null check (tax_year between 1990 and 2100),
  tax_period               text,
  tax_type                 text,
  available_credit_kobo    bigint not null default 0 check (available_credit_kobo >= 0),  -- A
  applied_amount_kobo      bigint not null default 0 check (applied_amount_kobo >= 0),    -- B
  approved_amount_kobo     bigint not null default 0 check (approved_amount_kobo >= 0),   -- C
  service_fee_kobo         bigint not null default 0 check (service_fee_kobo >= 0),       -- agreed service fee basis
  client_percentage        numeric(7,4) not null default 50 check (client_percentage between 0 and 100), -- E
  current_stage_no         int not null default 1 check (current_stage_no between 1 and 17),
  status                   text not null default 'active' check (status in ('active','on_hold','closed','rejected','withdrawn')),
  submission_date          date,
  assigned_officer_id      uuid references public.profiles(id),
  expected_next_action     text,
  next_action_date         date,
  verified_amount_kobo     bigint check (verified_amount_kobo is null or verified_amount_kobo >= 0),
  verified_at              date,
  verified_by              uuid references public.profiles(id),
  client_visible           boolean not null default true,
  notes                    text,
  archived_at              timestamptz,
  created_by               uuid references public.profiles(id) default auth.uid(),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index refund_applications_company_idx on public.refund_applications (company_id);
create trigger refund_applications_touch before update on public.refund_applications for each row execute function private.touch_updated_at();
create trigger refund_applications_audit after insert or update or delete on public.refund_applications for each row execute function private.audit_row();

-- ---------------------------------------------------------------------
-- Allocation templates (configurable defaults, e.g. 50/25/10/10/5)
-- ---------------------------------------------------------------------
create table public.allocation_templates (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  description text,
  is_default  boolean not null default false,
  created_by  uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create unique index allocation_templates_one_default on public.allocation_templates (is_default) where is_default;

create table public.allocation_template_lines (
  id            uuid primary key default gen_random_uuid(),
  template_id   uuid not null references public.allocation_templates(id) on delete cascade,
  category      text not null,
  label         text not null,
  method        text not null check (method in ('percentage','fixed')),
  percentage    numeric(7,4) check (percentage is null or percentage between 0 and 100),
  fixed_kobo    bigint check (fixed_kobo is null or fixed_kobo >= 0),
  basis         text not null,
  is_confidential   boolean not null default false,
  disclose_to_client boolean not null default false,
  sort          int not null default 0
);
create trigger allocation_templates_audit after insert or update or delete on public.allocation_templates for each row execute function private.audit_row();
create trigger allocation_template_lines_audit after insert or update or delete on public.allocation_template_lines for each row execute function private.audit_row();

-- ---------------------------------------------------------------------
-- Financial allocations per application
-- ---------------------------------------------------------------------
create table public.financial_allocations (
  id                    uuid primary key default gen_random_uuid(),
  application_id        uuid not null references public.refund_applications(id),
  company_id            uuid not null references public.companies(id),
  category              text not null check (category in ('client','rard','auditor','external_facilitator',
                              'internal_facilitator','operational','other_deduction','company_retained')),
  label                 text not null,
  method                text not null check (method in ('percentage','fixed')),
  percentage            numeric(7,4) check (percentage is null or percentage between 0 and 100),
  fixed_kobo            bigint check (fixed_kobo is null or fixed_kobo >= 0),
  basis                 text not null check (basis in ('available_credit','applied_amount','approved_amount',
                              'received_amount','service_fee','fixed','custom')),
  custom_basis_kobo     bigint check (custom_basis_kobo is null or custom_basis_kobo >= 0),
  custom_basis_note     text,
  computed_kobo         bigint not null default 0,
  override_kobo         bigint check (override_kobo is null or override_kobo >= 0),
  override_reason       text,
  override_document_id  uuid,          -- FK added in documents migration
  effective_kobo        bigint generated always as (coalesce(override_kobo, computed_kobo)) stored,
  is_confidential       boolean not null default false,
  disclose_to_client    boolean not null default false,
  requires_lawful_basis boolean not null default false,
  lawful_basis_verified boolean not null default false,
  lawful_basis_note     text,
  official_invoice_ref  text,
  agreement_reference   text,
  status                text not null default 'proposed' check (status in ('proposed','authorised','cancelled')),
  authorised_by         uuid references public.profiles(id),
  authorised_at         timestamptz,
  sort                  int not null default 0,
  created_by            uuid references public.profiles(id) default auth.uid(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint method_fields check (
    (method = 'percentage' and percentage is not null) or (method = 'fixed' and fixed_kobo is not null)),
  constraint custom_basis_fields check (basis <> 'custom' or (custom_basis_kobo is not null and length(coalesce(custom_basis_note,'')) >= 3)),
  constraint override_justified check (
    override_kobo is null or (length(trim(coalesce(override_reason,''))) >= 5 and override_document_id is not null)),
  constraint lawful_basis_before_authorise check (
    status <> 'authorised' or not requires_lawful_basis or lawful_basis_verified)
);
create index financial_allocations_app_idx on public.financial_allocations (application_id);
create trigger financial_allocations_touch before update on public.financial_allocations for each row execute function private.touch_updated_at();
create trigger financial_allocations_audit after insert or update or delete on public.financial_allocations for each row execute function private.audit_row();

-- Basis amount for an allocation line. received_amount comes from the ledger
-- (defined in the ledger migration; this stub is replaced there).
create or replace function public.application_received_kobo(p_app uuid)
returns bigint language sql stable as $$ select 0::bigint $$;

create or replace function private.basis_amount(p_app public.refund_applications, p_basis text, p_custom bigint)
returns bigint language sql stable as $$
  select case p_basis
    when 'available_credit' then p_app.available_credit_kobo
    when 'applied_amount'   then p_app.applied_amount_kobo
    when 'approved_amount'  then p_app.approved_amount_kobo
    when 'received_amount'  then public.application_received_kobo(p_app.id)
    when 'service_fee'      then p_app.service_fee_kobo
    when 'custom'           then coalesce(p_custom, 0)
    else 0 end
$$;

-- Exact decimal arithmetic, half-up rounding to the nearest kobo
create or replace function public.pct_of(p_base bigint, p_pct numeric)
returns bigint language sql immutable as $$
  select round(p_base::numeric * p_pct / 100)::bigint
$$;

create or replace function private.compute_allocation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare a public.refund_applications;
begin
  select * into a from public.refund_applications where id = new.application_id;
  new.company_id := a.company_id;
  if new.method = 'fixed' then
    new.computed_kobo := coalesce(new.fixed_kobo, 0);
    if new.basis <> 'custom' then new.basis := 'fixed'; end if;
  else
    new.computed_kobo := public.pct_of(private.basis_amount(a, new.basis, new.custom_basis_kobo), new.percentage);
  end if;
  if tg_op = 'INSERT' and new.category = 'internal_facilitator' then new.is_confidential := true; end if;
  if tg_op = 'INSERT' and new.category = 'rard' then new.requires_lawful_basis := true; end if;
  if new.status = 'authorised' and (tg_op = 'INSERT' or old.status <> 'authorised') then
    if not public.has_perm('manage_allocations') and auth.uid() is not null then
      raise exception 'PERMISSION_DENIED: manage_allocations required to authorise' using errcode = '42501';
    end if;
    new.authorised_by := auth.uid();
    new.authorised_at := now();
  end if;
  if tg_op = 'UPDATE' and new.override_kobo is distinct from old.override_kobo and new.override_kobo is not null then
    if auth.uid() is not null and not public.has_perm('approve') then
      raise exception 'PERMISSION_DENIED: approve permission required to override a calculated amount' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create trigger financial_allocations_compute before insert or update on public.financial_allocations
  for each row execute function private.compute_allocation();

-- Recompute all allocation lines of an application (touching rows fires the compute trigger)
create or replace function public.recalc_application(p_app uuid)
returns void language sql volatile security definer set search_path = '' as $$
  update public.financial_allocations set updated_at = now() where application_id = p_app and status <> 'cancelled';
$$;

create or replace function private.application_amounts_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.available_credit_kobo, new.applied_amount_kobo, new.approved_amount_kobo, new.service_fee_kobo)
     is distinct from (old.available_credit_kobo, old.applied_amount_kobo, old.approved_amount_kobo, old.service_fee_kobo) then
    perform public.recalc_application(new.id);
  end if;
  if new.client_percentage is distinct from old.client_percentage then
    update public.financial_allocations set percentage = new.client_percentage
     where application_id = new.id and category = 'client' and method = 'percentage' and status <> 'cancelled';
  end if;
  return new;
end $$;

create trigger refund_applications_recalc after update on public.refund_applications
  for each row execute function private.application_amounts_changed();

-- Apply an allocation template to an application (replaces proposed lines only)
create or replace function public.apply_allocation_template(p_app uuid, p_template uuid default null)
returns int language plpgsql volatile security definer set search_path = '' as $$
declare
  v_tpl uuid := coalesce(p_template, (select id from public.allocation_templates where is_default));
  v_company uuid := (select company_id from public.refund_applications where id = p_app);
  v_count int;
begin
  perform private.require_perm('manage_allocations');
  if not public.can_access_company(v_company) then raise exception 'PERMISSION_DENIED' using errcode = '42501'; end if;
  if exists (select 1 from public.financial_allocations where application_id = p_app and status = 'authorised') then
    raise exception 'Application already has authorised allocations; edit lines individually';
  end if;
  perform set_config('app.change_reason', 'Applied allocation template', true);
  update public.financial_allocations set status = 'cancelled' where application_id = p_app and status = 'proposed';
  insert into public.financial_allocations (application_id, company_id, category, label, method, percentage, fixed_kobo,
                                            basis, is_confidential, disclose_to_client, sort)
  select p_app, v_company, l.category, l.label, l.method,
         case when l.category = 'client' and l.method = 'percentage'
              then (select client_percentage from public.refund_applications where id = p_app) else l.percentage end,
         l.fixed_kobo, l.basis, l.is_confidential, l.disclose_to_client, l.sort
  from public.allocation_template_lines l where l.template_id = v_tpl order by l.sort;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function private.seed_application_allocations()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_tpl uuid := (select id from public.allocation_templates where is_default);
begin
  if v_tpl is not null then
    insert into public.financial_allocations (application_id, company_id, category, label, method, percentage, fixed_kobo,
                                              basis, is_confidential, disclose_to_client, sort)
    select new.id, new.company_id, l.category, l.label, l.method,
           case when l.category = 'client' and l.method = 'percentage' then new.client_percentage else l.percentage end,
           l.fixed_kobo, l.basis, l.is_confidential, l.disclose_to_client, l.sort
    from public.allocation_template_lines l where l.template_id = v_tpl order by l.sort;
  end if;
  return new;
end $$;

create trigger refund_applications_seed_allocations after insert on public.refund_applications
  for each row execute function private.seed_application_allocations();

-- Default proposed template. Subject to documented agreements and lawful authorisation.
with t as (
  insert into public.allocation_templates (name, description, is_default)
  values ('Standard proposal (50/25/10/10/5)',
          'Proposed default. Must be confirmed against each company''s signed agreement and lawful authorisation.', true)
  returning id)
insert into public.allocation_template_lines (template_id, category, label, method, percentage, basis, is_confidential, disclose_to_client, sort)
select t.id, v.category, v.label, 'percentage', v.pct, 'received_amount', v.conf, v.disc, v.sort
from t, (values
  ('client',               'Client entitlement',               50::numeric, false, true,  1),
  ('rard',                 'RARD allocation',                  25::numeric, false, false, 2),
  ('auditor',              'Auditor fees',                     10::numeric, false, false, 3),
  ('external_facilitator', 'External facilitator fees',        10::numeric, false, false, 4),
  ('internal_facilitator', 'Internal facilitator fees',         5::numeric, true,  false, 5)
) as v(category, label, pct, conf, disc, sort);

-- ---------------------------------------------------------------------
-- Beneficiaries (unified payee registry)
-- ---------------------------------------------------------------------
create table public.beneficiaries (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null,
  beneficiary_type     text not null check (beneficiary_type in ('client','facilitator','auditor','professional',
                             'government','staff','vendor','other')),
  bank_name            text,
  account_name         text,
  account_number_enc   text,
  account_number_last4 text,
  phone                text,
  email                text,
  company_id           uuid references public.companies(id),
  facilitator_id       uuid,
  provider_id          uuid,
  is_confidential      boolean not null default false,
  is_government        boolean not null default false,
  notes                text,
  archived_at          timestamptz,
  created_by           uuid references public.profiles(id) default auth.uid(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create trigger beneficiaries_touch before update on public.beneficiaries for each row execute function private.touch_updated_at();
create trigger beneficiaries_audit after insert or update or delete on public.beneficiaries for each row execute function private.audit_row();

-- ---------------------------------------------------------------------
-- Facilitators
-- ---------------------------------------------------------------------
create table public.facilitators (
  id                    uuid primary key default gen_random_uuid(),
  reference             text not null unique default public.next_reference('FAC'),
  full_name             text not null,
  phone                 text,
  email                 text,
  category              text not null check (category in ('external','internal','introducing_agent','consultant','other_provider')),
  company_represented   text,
  bank_name             text,
  account_name          text,
  account_number_enc    text,
  account_number_last4  text,
  agreed_percentage     numeric(7,4) check (agreed_percentage is null or agreed_percentage between 0 and 100),
  agreed_fixed_kobo     bigint check (agreed_fixed_kobo is null or agreed_fixed_kobo >= 0),
  service_description   text,
  agreement_document_id uuid,
  is_confidential       boolean not null default false,
  beneficiary_id        uuid references public.beneficiaries(id),
  notes                 text,
  archived_at           timestamptz,
  created_by            uuid references public.profiles(id) default auth.uid(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create trigger facilitators_touch before update on public.facilitators for each row execute function private.touch_updated_at();
create trigger facilitators_audit after insert or update or delete on public.facilitators for each row execute function private.audit_row();
alter table public.companies add constraint companies_facilitator_fk foreign key (facilitator_id) references public.facilitators(id);
alter table public.beneficiaries add constraint beneficiaries_facilitator_fk foreign key (facilitator_id) references public.facilitators(id);

create or replace function private.facilitator_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_b uuid;
begin
  if new.category = 'internal' then new.is_confidential := true; end if;
  if tg_op = 'INSERT' then
    insert into public.beneficiaries (name, beneficiary_type, bank_name, account_name, account_number_enc,
                                      account_number_last4, phone, email, is_confidential)
    values (new.full_name, 'facilitator', new.bank_name, new.account_name, new.account_number_enc,
            new.account_number_last4, new.phone, new.email, new.is_confidential)
    returning id into v_b;
    new.beneficiary_id := v_b;
  elsif new.beneficiary_id is not null then
    update public.beneficiaries set name = new.full_name, bank_name = new.bank_name, account_name = new.account_name,
      account_number_enc = new.account_number_enc, account_number_last4 = new.account_number_last4,
      phone = new.phone, email = new.email, is_confidential = new.is_confidential
    where id = new.beneficiary_id;
  end if;
  return new;
end $$;
create trigger facilitators_defaults before insert or update on public.facilitators
  for each row execute function private.facilitator_defaults();
create or replace function private.link_facilitator_beneficiary()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.beneficiaries set facilitator_id = new.id where id = new.beneficiary_id and facilitator_id is null;
  return new;
end $$;
create trigger facilitators_link_beneficiary after insert on public.facilitators
  for each row execute function private.link_facilitator_beneficiary();

-- Distribution of an allocation pool among facilitators
create table public.facilitator_assignments (
  id                   uuid primary key default gen_random_uuid(),
  facilitator_id       uuid not null references public.facilitators(id),
  company_id           uuid not null references public.companies(id),
  application_id       uuid references public.refund_applications(id),
  allocation_id        uuid references public.financial_allocations(id),
  distribution_method  text not null default 'fixed' check (distribution_method in ('equal','percentage','fixed','custom')),
  share_percentage     numeric(7,4) check (share_percentage is null or share_percentage between 0 and 100),
  amount_kobo          bigint not null default 0 check (amount_kobo >= 0),   -- amount earned
  notes                text,
  approved_by          uuid references public.profiles(id),
  approved_at          timestamptz,
  created_by           uuid references public.profiles(id) default auth.uid(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (facilitator_id, allocation_id)
);
create trigger facilitator_assignments_touch before update on public.facilitator_assignments for each row execute function private.touch_updated_at();
create trigger facilitator_assignments_audit after insert or update or delete on public.facilitator_assignments for each row execute function private.audit_row();

-- Compute share amounts and refuse distributions that exceed the pool
create or replace function private.facilitator_assignment_compute()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_pool bigint;
begin
  if new.allocation_id is not null then
    select effective_kobo, application_id, company_id into v_pool, new.application_id, new.company_id
    from public.financial_allocations where id = new.allocation_id;
    if new.distribution_method = 'percentage' then
      new.amount_kobo := public.pct_of(v_pool, coalesce(new.share_percentage, 0));
    end if;
  end if;
  return new;
end $$;
create trigger facilitator_assignments_compute before insert or update on public.facilitator_assignments
  for each row execute function private.facilitator_assignment_compute();

create or replace function private.facilitator_pool_check()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_pool bigint; v_total bigint;
begin
  if new.allocation_id is null then return null; end if;
  select effective_kobo into v_pool from public.financial_allocations where id = new.allocation_id;
  select coalesce(sum(amount_kobo),0) into v_total from public.facilitator_assignments where allocation_id = new.allocation_id;
  if v_total > v_pool then
    raise exception 'POOL_EXCEEDED: distributions (% kobo) exceed approved facilitator pool (% kobo)', v_total, v_pool
      using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger facilitator_assignments_pool after insert or update on public.facilitator_assignments
  deferrable initially deferred for each row execute function private.facilitator_pool_check();

-- Redistribute an allocation pool equally among its facilitators (remainder kobo to the first)
create or replace function public.distribute_pool_equally(p_allocation uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_pool bigint; v_n int; v_each bigint; v_rem bigint; r record; i int := 0;
begin
  perform private.require_perm('manage_allocations');
  select effective_kobo into v_pool from public.financial_allocations where id = p_allocation;
  select count(*) into v_n from public.facilitator_assignments where allocation_id = p_allocation;
  if v_n = 0 then return; end if;
  v_each := v_pool / v_n; v_rem := v_pool - v_each * v_n;
  for r in select id from public.facilitator_assignments where allocation_id = p_allocation order by created_at, id loop
    update public.facilitator_assignments
       set amount_kobo = v_each + case when i < v_rem then 1 else 0 end, distribution_method = 'equal'
     where id = r.id;
    i := i + 1;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Service providers: auditors, professional firms, government bodies
-- ---------------------------------------------------------------------
create table public.service_providers (
  id                   uuid primary key default gen_random_uuid(),
  reference            text not null unique default public.next_reference('SPV'),
  name                 text not null,
  provider_type        text not null check (provider_type in ('auditor','professional','government','statutory','other')),
  service_type         text,
  is_government        boolean not null default false,
  contact_name         text,
  phone                text,
  email                text,
  bank_name            text,
  account_name         text,
  account_number_enc   text,
  account_number_last4 text,
  beneficiary_id       uuid references public.beneficiaries(id),
  notes                text,
  archived_at          timestamptz,
  created_by           uuid references public.profiles(id) default auth.uid(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create trigger service_providers_touch before update on public.service_providers for each row execute function private.touch_updated_at();
create trigger service_providers_audit after insert or update or delete on public.service_providers for each row execute function private.audit_row();
alter table public.beneficiaries add constraint beneficiaries_provider_fk foreign key (provider_id) references public.service_providers(id);

create or replace function private.provider_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_b uuid;
begin
  if new.provider_type in ('government','statutory') then new.is_government := true; end if;
  if tg_op = 'INSERT' then
    insert into public.beneficiaries (name, beneficiary_type, bank_name, account_name, account_number_enc,
                                      account_number_last4, phone, email, is_government)
    values (new.name, case when new.is_government then 'government'
                           when new.provider_type = 'auditor' then 'auditor' else 'professional' end,
            new.bank_name, new.account_name, new.account_number_enc, new.account_number_last4, new.phone, new.email,
            new.is_government)
    returning id into v_b;
    new.beneficiary_id := v_b;
  elsif new.beneficiary_id is not null then
    update public.beneficiaries set name = new.name, bank_name = new.bank_name, account_name = new.account_name,
      account_number_enc = new.account_number_enc, account_number_last4 = new.account_number_last4,
      phone = new.phone, email = new.email, is_government = new.is_government
    where id = new.beneficiary_id;
  end if;
  return new;
end $$;
create trigger service_providers_defaults before insert or update on public.service_providers
  for each row execute function private.provider_defaults();
create or replace function private.link_provider_beneficiary()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.beneficiaries set provider_id = new.id where id = new.beneficiary_id and provider_id is null;
  return new;
end $$;
create trigger service_providers_link_beneficiary after insert on public.service_providers
  for each row execute function private.link_provider_beneficiary();

create table public.provider_engagements (
  id                        uuid primary key default gen_random_uuid(),
  reference                 text not null unique default public.next_reference('ENG'),
  provider_id               uuid not null references public.service_providers(id),
  company_id                uuid not null references public.companies(id),
  application_id            uuid references public.refund_applications(id),
  allocation_id             uuid references public.financial_allocations(id),
  service_description       text not null,
  agreed_fee_kobo           bigint not null check (agreed_fee_kobo >= 0),
  calculation_basis         text,
  invoice_number            text,
  invoice_document_id       uuid,
  approval_status           text not null default 'pending' check (approval_status in ('pending','approved','rejected')),
  -- Compliance: payments to government departments, public officials or regulators
  legal_basis               text,
  official_invoice_ref      text,
  official_payment_channel  text,
  beneficiary_verified      boolean not null default false,
  compliance_status         text not null default 'not_required'
                            check (compliance_status in ('not_required','pending_review','cleared','flagged')),
  compliance_notes          text,
  compliance_reviewed_by    uuid references public.profiles(id),
  compliance_reviewed_at    timestamptz,
  approved_by               uuid references public.profiles(id),
  approved_at               timestamptz,
  created_by                uuid references public.profiles(id) default auth.uid(),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);
create trigger provider_engagements_touch before update on public.provider_engagements for each row execute function private.touch_updated_at();
create trigger provider_engagements_audit after insert or update or delete on public.provider_engagements for each row execute function private.audit_row();

create or replace function private.engagement_compliance()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_gov boolean := (select is_government from public.service_providers where id = new.provider_id);
begin
  if v_gov then
    if new.compliance_status = 'not_required' then new.compliance_status := 'pending_review'; end if;
    if new.compliance_status = 'cleared' and (tg_op = 'INSERT' or old.compliance_status <> 'cleared') then
      if nullif(trim(new.legal_basis),'') is null or nullif(trim(new.official_invoice_ref),'') is null
         or nullif(trim(new.official_payment_channel),'') is null or not new.beneficiary_verified then
        raise exception 'COMPLIANCE: government payments need a legal basis, official invoice/assessment, verified beneficiary and official payment channel'
          using errcode = '23514';
      end if;
      if auth.uid() is not null and not public.has_perm('approve') then
        raise exception 'PERMISSION_DENIED: approve required to clear compliance' using errcode = '42501';
      end if;
      new.compliance_reviewed_by := auth.uid(); new.compliance_reviewed_at := now();
    end if;
  end if;
  if new.approval_status = 'approved' and (tg_op = 'INSERT' or old.approval_status <> 'approved') then
    if new.compliance_status in ('pending_review','flagged') then
      raise exception 'COMPLIANCE: engagement must be cleared by compliance review before approval' using errcode = '23514';
    end if;
    if auth.uid() is not null and not public.has_perm('approve') then
      raise exception 'PERMISSION_DENIED: approve required' using errcode = '42501';
    end if;
    new.approved_by := auth.uid(); new.approved_at := now();
  end if;
  if new.allocation_id is not null then
    select application_id, company_id into new.application_id, new.company_id
    from public.financial_allocations where id = new.allocation_id;
  end if;
  return new;
end $$;
create trigger provider_engagements_compliance before insert or update on public.provider_engagements
  for each row execute function private.engagement_compliance();
