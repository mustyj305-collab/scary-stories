-- =====================================================================
-- RefundPro :: 0009 Report templates, report register, internal
-- finance notes
-- =====================================================================

-- Configurable report templates (branding/text per template)
create table public.report_templates (
  key              text primary key,
  name             text not null,
  description      text,
  confidential     boolean not null default false,    -- requires view_confidential_finance
  requires_perm    text not null default 'export' references public.permissions(key),
  header_text      text,
  footer_text      text,
  show_signatures  boolean not null default true,
  watermark        text,                               -- e.g. CONFIDENTIAL; null = none
  orientation      text not null default 'portrait' check (orientation in ('portrait','landscape')),
  enabled          boolean not null default true,
  sort             int not null default 0,
  updated_at       timestamptz not null default now()
);
create trigger report_templates_touch before update on public.report_templates for each row execute function private.touch_updated_at();
create trigger report_templates_audit after insert or update or delete on public.report_templates for each row execute function private.audit_row();

insert into public.report_templates (key, name, description, confidential, requires_perm, watermark, orientation, sort) values
 ('executive_summary',      'Executive Financial Summary',            'Portfolio-wide financial position for management.', true, 'view_confidential_finance', 'CONFIDENTIAL', 'portrait', 1),
 ('internal_financial',     'Confidential Internal Financial Report',  'Full allocation detail including internal distributions and profit.', true, 'view_confidential_finance', 'STRICTLY CONFIDENTIAL', 'landscape', 2),
 ('client_statement',       'Client Refund Statement',                 'Client entitlement, disclosed charges and payments.', false, 'export', null, 'portrait', 3),
 ('third_party_progress',   'Third-Party Progress Report',             'Processing progress without financial detail.', false, 'export', null, 'portrait', 4),
 ('company_breakdown',      'Company Financial Breakdown',             'All allocations for one application.', false, 'export', null, 'portrait', 5),
 ('facilitator_statement',  'Facilitator Payment Statement',           'Earnings, payments and balances for a facilitator.', false, 'export', null, 'portrait', 6),
 ('auditor_statement',      'Auditor Payment Statement',               'Engagements, fees, payments and balances for a provider.', false, 'export', null, 'portrait', 7),
 ('bank_transactions',      'Bank Transaction Report',                 'Transactions for an account and period.', false, 'view_bank_transactions', null, 'landscape', 8),
 ('daily_cashbook',         'Daily Cashbook',                          'Opening balance, receipts, payments and closing balance for a day.', false, 'view_bank_transactions', null, 'landscape', 9),
 ('monthly_financial',      'Monthly Financial Report',                'Inflows, outflows, refunds received and distributions for a month.', false, 'view_bank_transactions', null, 'portrait', 10),
 ('outstanding_payments',   'Outstanding Payment Report',              'Every unpaid authorised obligation.', false, 'export', null, 'landscape', 11),
 ('application_status',     'Refund Application Status Report',        'Stage and status of each application.', false, 'export', null, 'landscape', 12),
 ('payment_voucher',        'Payment Voucher',                         'Voucher for an approved payment.', false, 'export', null, 'portrait', 13),
 ('payment_receipt',        'Payment Receipt',                         'Confirmation of a posted payment or receipt.', false, 'export', null, 'portrait', 14),
 ('audit_trail',            'Audit Trail Report',                      'Activity log extract.', true, 'view_audit_logs', 'CONFIDENTIAL', 'landscape', 15),
 ('bank_reconciliation',    'Bank Reconciliation Report',              'Statement vs ledger with matched and unmatched items.', false, 'view_bank_transactions', null, 'portrait', 16),
 ('beneficiary_statement',  'Individual Beneficiary Statement',        'Entitlements and payments for one beneficiary.', false, 'export', null, 'portrait', 17),
 ('profit_and_loss',        'Profit and Loss Report',                  'Revenue, expenses and net profit (unallocated funds excluded).', true, 'view_confidential_finance', 'CONFIDENTIAL', 'portrait', 18),
 ('process_timeline',       'Company Process Timeline',                'All workflow stages with dates for an application.', false, 'export', null, 'portrait', 19),
 ('consolidated_schedule',  'Consolidated Company Refund Schedule',    'Allocation schedule across companies (internal or external view).', false, 'export', null, 'landscape', 20);

-- Register of every generated report (who generated what, when, with which parameters)
create table public.reports (
  id            uuid primary key default gen_random_uuid(),
  reference     text not null unique default public.next_reference('RPT'),
  template_key  text not null references public.report_templates(key),
  title         text not null,
  params        jsonb not null default '{}'::jsonb,
  format        text not null check (format in ('pdf','xlsx','csv','print')),
  is_confidential boolean not null default false,
  row_count     int,
  generated_by  uuid not null references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create index reports_created_idx on public.reports (created_at desc);
create trigger reports_audit after insert on public.reports for each row execute function private.audit_row();
create trigger reports_immutable before update or delete on public.reports for each row execute function private.block_mutation();

-- Confidential internal financial notes
create table public.internal_finance_notes (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid references public.companies(id),
  application_id uuid references public.refund_applications(id),
  body           text not null check (length(trim(body)) > 0),
  created_by     uuid not null references public.profiles(id) default auth.uid(),
  created_at     timestamptz not null default now()
);
create trigger internal_finance_notes_audit after insert or update or delete on public.internal_finance_notes for each row execute function private.audit_row();
create trigger internal_finance_notes_immutable before update or delete on public.internal_finance_notes for each row execute function private.block_mutation();

alter table public.report_templates enable row level security;
alter table public.reports enable row level security;
alter table public.internal_finance_notes enable row level security;

grant select on public.report_templates to authenticated;
grant update on public.report_templates to authenticated;
grant select, insert on public.reports to authenticated;
grant select, insert on public.internal_finance_notes to authenticated;

create policy report_templates_select on public.report_templates for select to authenticated using (public.is_staff());
create policy report_templates_update on public.report_templates for update to authenticated
  using (public.has_perm('manage_settings')) with check (public.has_perm('manage_settings'));
create policy reports_select on public.reports for select to authenticated
  using (generated_by = auth.uid() or (public.has_perm('view_audit_logs') and (not is_confidential or public.has_perm('view_confidential_finance'))));
create policy reports_insert on public.reports for insert to authenticated
  with check (generated_by = auth.uid() and (public.has_perm('export') or public.has_perm('download')));
create policy ifn_select on public.internal_finance_notes for select to authenticated
  using (public.has_perm('view_confidential_finance') and (company_id is null or public.can_access_company(company_id)));
create policy ifn_insert on public.internal_finance_notes for insert to authenticated
  with check (public.has_perm('view_confidential_finance') and created_by = auth.uid() and (company_id is null or public.can_access_company(company_id)));

-- Demo clear also removes the tables added in this migration
create or replace function public.admin_clear_demo_data()
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.is_super_admin() and auth.uid() is not null then raise exception 'PERMISSION_DENIED' using errcode = '42501'; end if;
  if (select value #>> '{}' from public.system_settings where key = 'environment') <> 'demo' then
    raise exception 'Demo data can only be cleared in an environment configured as "demo"';
  end if;
  perform set_config('app.demo_clear', 'on', true);
  perform set_config('app.payment_fsm', 'on', true);
  perform private.write_audit('demo.clear', null, null, null, null, null, null, 'Demo data cleared');
  delete from public.internal_finance_notes; delete from public.reports;
  delete from public.task_comments; delete from public.reminders; delete from public.tasks;
  delete from public.message_reads; delete from public.messages where true;
  delete from public.chat_rooms where company_id is not null or room_type = 'direct';
  delete from public.announcement_reads; delete from public.announcements;
  delete from public.notifications;
  delete from public.share_links; delete from public.document_events; delete from public.document_permissions;
  delete from public.payment_approvals;
  delete from public.payment_requests;
  update public.bank_statement_lines set matched_transaction_id = null;
  delete from public.ledger_entries;
  delete from public.transactions;
  delete from public.reconciliations; delete from public.bank_statement_lines; delete from public.bank_statements;
  update public.bank_accounts set ledger_account_id = null;
  delete from public.ledger_accounts where bank_account_id is not null;
  delete from public.bank_accounts;
  delete from public.workflow_history; delete from public.application_stages;
  delete from public.facilitator_assignments; delete from public.provider_engagements;
  delete from public.financial_allocations; delete from public.refund_applications;
  update public.facilitators set agreement_document_id = null;
  delete from public.document_versions; delete from public.documents;
  update public.companies set facilitator_id = null;
  update public.beneficiaries set facilitator_id = null, provider_id = null;
  delete from public.facilitators; delete from public.service_providers;
  delete from public.beneficiaries where true;
  delete from public.company_assignments;
  delete from public.folders where company_id is not null;
  delete from public.companies;
end $$;
revoke execute on function public.admin_clear_demo_data() from authenticated;

-- ---------------------------------------------------------------------
-- Privilege hardening for objects created after 0007, and for the future.
-- (Supabase grants anon/public on new objects by default.)
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
revoke execute on function public.redeem_share_link(text) from authenticated;
revoke execute on function public.run_scheduled_jobs() from authenticated;
revoke execute on function public.admin_clear_demo_data() from authenticated;
grant all on public.report_templates, public.reports, public.internal_finance_notes to service_role;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on functions from public, anon;
