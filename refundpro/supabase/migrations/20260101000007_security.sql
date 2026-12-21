-- =====================================================================
-- RefundPro :: 0007 Row-Level Security, grants, storage, realtime
-- Every table has RLS enabled. Clients (user_type = 'client') never read
-- base tables; they use the client_* SECURITY DEFINER functions.
-- =====================================================================

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from public, anon;
revoke all on all sequences in schema public from anon;
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
grant execute on all functions in schema private to authenticated, service_role;

revoke execute on function public.redeem_share_link(text) from authenticated;
revoke execute on function public.run_scheduled_jobs() from authenticated;
revoke execute on function public.admin_clear_demo_data() from authenticated;
-- direct writes to the append-only tables are never allowed
revoke insert, update, delete on public.audit_logs, public.ledger_entries, public.workflow_history,
  public.payment_approvals, public.reference_counters, public.document_versions from authenticated;
revoke insert, delete on public.transactions from authenticated;
grant insert on public.document_versions to authenticated;

-- ---------------------------------------------------------------------
-- Identity & access
-- ---------------------------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or (public.is_staff() and public.has_perm('view')) or public.has_perm('manage_users'));
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.has_perm('manage_users')) with check (id = auth.uid() or public.has_perm('manage_users'));

create policy permissions_select on public.permissions for select to authenticated using (public.is_active_user());
create policy roles_select on public.roles for select to authenticated using (public.is_active_user());
create policy roles_write on public.roles for all to authenticated
  using (public.has_perm('manage_users') and not is_system) with check (public.has_perm('manage_users') and not is_system);
create policy roles_update_system on public.roles for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
create policy role_permissions_select on public.role_permissions for select to authenticated using (public.is_active_user());
create policy role_permissions_write on public.role_permissions for all to authenticated
  using (public.has_perm('manage_users') and (public.is_super_admin() or role_id not in (select id from public.roles where key = 'super_admin')))
  with check (public.has_perm('manage_users') and (public.is_super_admin() or role_id not in (select id from public.roles where key = 'super_admin')));

create policy user_permissions_select on public.user_permissions for select to authenticated
  using (user_id = auth.uid() or public.has_perm('manage_users'));
create policy user_permissions_write on public.user_permissions for all to authenticated
  using (public.has_perm('manage_users')) with check (public.has_perm('manage_users')
    and (public.is_super_admin() or permission_key <> 'view_confidential_finance'));

create policy settings_select on public.system_settings for select to authenticated using (public.is_active_user());
create policy settings_write on public.system_settings for all to authenticated
  using (public.has_perm('manage_settings') and key not in ('super_admin_email'))
  with check (public.has_perm('manage_settings') and key not in ('super_admin_email'));

create policy audit_select on public.audit_logs for select to authenticated using (public.has_perm('view_audit_logs'));

-- ---------------------------------------------------------------------
-- Companies & applications
-- ---------------------------------------------------------------------
create policy companies_select on public.companies for select to authenticated
  using (public.staff_can_view(id) or (created_by = auth.uid() and public.is_staff()));
create policy companies_insert on public.companies for insert to authenticated
  with check (public.is_staff() and public.has_perm('create'));
create policy companies_update on public.companies for update to authenticated
  using (public.is_staff() and public.can_access_company(id) and (public.has_perm('edit') or public.has_perm('archive')))
  with check (public.is_staff() and public.can_access_company(id));

create policy company_assignments_select on public.company_assignments for select to authenticated
  using (user_id = auth.uid() or public.has_perm('manage_users'));
create policy company_assignments_write on public.company_assignments for all to authenticated
  using (public.has_perm('manage_users')) with check (public.has_perm('manage_users'));

create policy applications_select on public.refund_applications for select to authenticated
  using (public.can_company_finance(company_id));
create policy applications_insert on public.refund_applications for insert to authenticated
  with check (public.is_staff() and public.has_perm('create') and public.can_access_company(company_id));
create policy applications_update on public.refund_applications for update to authenticated
  using (public.is_staff() and public.has_perm('edit') and public.can_company_finance(company_id))
  with check (public.can_company_finance(company_id));

create policy alloc_templates_select on public.allocation_templates for select to authenticated using (public.is_staff());
create policy alloc_templates_write on public.allocation_templates for all to authenticated
  using (public.has_perm('manage_allocations') and public.has_perm('manage_settings'))
  with check (public.has_perm('manage_allocations') and public.has_perm('manage_settings'));
create policy alloc_template_lines_select on public.allocation_template_lines for select to authenticated using (public.is_staff());
create policy alloc_template_lines_write on public.allocation_template_lines for all to authenticated
  using (public.has_perm('manage_allocations') and public.has_perm('manage_settings'))
  with check (public.has_perm('manage_allocations') and public.has_perm('manage_settings'));

create policy allocations_select on public.financial_allocations for select to authenticated
  using (public.can_company_finance(company_id) and (not is_confidential or public.has_perm('view_confidential_finance')));
create policy allocations_insert on public.financial_allocations for insert to authenticated
  with check (public.has_perm('manage_allocations') and public.can_company_finance(company_id)
              and (not is_confidential or public.has_perm('view_confidential_finance')));
create policy allocations_update on public.financial_allocations for update to authenticated
  using (public.has_perm('manage_allocations') and public.can_company_finance(company_id)
         and (not is_confidential or public.has_perm('view_confidential_finance')))
  with check (public.can_company_finance(company_id) and (not is_confidential or public.has_perm('view_confidential_finance')));

-- ---------------------------------------------------------------------
-- Payees
-- ---------------------------------------------------------------------
create policy beneficiaries_select on public.beneficiaries for select to authenticated
  using (public.is_staff() and public.has_perm('view') and (not is_confidential or public.has_perm('view_confidential_finance'))
         and (company_id is null or public.can_access_company(company_id)));
create policy beneficiaries_insert on public.beneficiaries for insert to authenticated
  with check (public.is_staff() and public.has_perm('create') and (not is_confidential or public.has_perm('view_confidential_finance')));
create policy beneficiaries_update on public.beneficiaries for update to authenticated
  using (public.is_staff() and public.has_perm('edit') and (not is_confidential or public.has_perm('view_confidential_finance')))
  with check (not is_confidential or public.has_perm('view_confidential_finance'));

create policy facilitators_select on public.facilitators for select to authenticated
  using (public.is_staff() and public.has_perm('view') and (not is_confidential or public.has_perm('view_confidential_finance')));
create policy facilitators_insert on public.facilitators for insert to authenticated
  with check (public.is_staff() and public.has_perm('create') and
              (category <> 'internal' and not is_confidential or public.has_perm('view_confidential_finance')));
create policy facilitators_update on public.facilitators for update to authenticated
  using (public.is_staff() and public.has_perm('edit') and (not is_confidential or public.has_perm('view_confidential_finance')))
  with check (category <> 'internal' and not is_confidential or public.has_perm('view_confidential_finance'));

create policy fac_assign_select on public.facilitator_assignments for select to authenticated
  using (public.can_company_finance(company_id) and exists (select 1 from public.facilitators f where f.id = facilitator_id
         and (not f.is_confidential or public.has_perm('view_confidential_finance'))));
create policy fac_assign_write on public.facilitator_assignments for all to authenticated
  using (public.has_perm('manage_allocations') and public.can_company_finance(company_id)
         and exists (select 1 from public.facilitators f where f.id = facilitator_id and (not f.is_confidential or public.has_perm('view_confidential_finance'))))
  with check (public.has_perm('manage_allocations') and public.can_company_finance(company_id)
         and exists (select 1 from public.facilitators f where f.id = facilitator_id and (not f.is_confidential or public.has_perm('view_confidential_finance'))));

create policy providers_select on public.service_providers for select to authenticated using (public.is_staff() and public.has_perm('view'));
create policy providers_insert on public.service_providers for insert to authenticated with check (public.is_staff() and public.has_perm('create'));
create policy providers_update on public.service_providers for update to authenticated using (public.is_staff() and public.has_perm('edit'));

create policy engagements_select on public.provider_engagements for select to authenticated using (public.can_company_finance(company_id));
create policy engagements_insert on public.provider_engagements for insert to authenticated
  with check (public.has_perm('create') and public.can_company_finance(company_id));
create policy engagements_update on public.provider_engagements for update to authenticated
  using ((public.has_perm('edit') or public.has_perm('approve')) and public.can_company_finance(company_id))
  with check (public.can_company_finance(company_id));

-- ---------------------------------------------------------------------
-- Banking & ledger
-- ---------------------------------------------------------------------
create policy ledger_accounts_select on public.ledger_accounts for select to authenticated
  using (public.is_staff() and public.has_perm('view_bank_transactions'));
create policy bank_accounts_select on public.bank_accounts for select to authenticated
  using (public.is_staff() and public.has_perm('view_bank_transactions') and (not is_confidential or public.has_perm('view_confidential_finance')));
create policy bank_accounts_insert on public.bank_accounts for insert to authenticated
  with check (public.has_perm('manage_bank_transactions') and public.has_perm('manage_settings'));
create policy bank_accounts_update on public.bank_accounts for update to authenticated
  using (public.has_perm('manage_bank_transactions') and public.has_perm('manage_settings'));

create policy transactions_select on public.transactions for select to authenticated
  using (public.is_staff() and public.has_perm('view_bank_transactions')
         and (company_id is null or public.can_access_company(company_id))
         and (not is_confidential or public.has_perm('view_confidential_finance')));
create policy transactions_update on public.transactions for update to authenticated
  using (public.has_perm('manage_bank_transactions') and (company_id is null or public.can_access_company(company_id))
         and (not is_confidential or public.has_perm('view_confidential_finance')));

create policy ledger_entries_select on public.ledger_entries for select to authenticated
  using (exists (select 1 from public.transactions t where t.id = transaction_id));  -- inherits transaction RLS

create policy statements_select on public.bank_statements for select to authenticated using (public.has_perm('view_bank_transactions'));
create policy statements_insert on public.bank_statements for insert to authenticated with check (public.has_perm('manage_bank_transactions'));
create policy statement_lines_select on public.bank_statement_lines for select to authenticated using (public.has_perm('view_bank_transactions'));
create policy statement_lines_update on public.bank_statement_lines for update to authenticated using (public.has_perm('manage_bank_transactions'));
create policy reconciliations_select on public.reconciliations for select to authenticated using (public.has_perm('view_bank_transactions'));
create policy reconciliations_insert on public.reconciliations for insert to authenticated with check (public.has_perm('manage_bank_transactions'));
create policy reconciliations_update on public.reconciliations for update to authenticated
  using (public.has_perm('manage_bank_transactions') and status = 'draft');

-- ---------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------
create policy approval_rules_select on public.approval_rules for select to authenticated using (public.is_staff());
create policy approval_rules_write on public.approval_rules for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

create policy payment_requests_select on public.payment_requests for select to authenticated
  using (public.is_staff() and public.has_perm('view') and (company_id is null or public.can_company_finance(company_id))
         and (not is_confidential or public.has_perm('view_confidential_finance')));
create policy payment_requests_insert on public.payment_requests for insert to authenticated
  with check (public.is_staff() and public.has_perm('create') and (company_id is null or public.can_company_finance(company_id))
              and (not is_confidential or public.has_perm('view_confidential_finance')));
create policy payment_requests_update on public.payment_requests for update to authenticated
  using (public.is_staff() and (requested_by = auth.uid() or public.has_perm('approve'))
         and (company_id is null or public.can_company_finance(company_id)))
  with check (not is_confidential or public.has_perm('view_confidential_finance'));
create policy payment_requests_delete on public.payment_requests for delete to authenticated
  using (requested_by = auth.uid() and status = 'draft');

create policy payment_approvals_select on public.payment_approvals for select to authenticated
  using (exists (select 1 from public.payment_requests r where r.id = request_id));

-- ---------------------------------------------------------------------
-- Workflow
-- ---------------------------------------------------------------------
create policy stage_defs_select on public.workflow_stage_definitions for select to authenticated using (public.is_active_user());
create policy stage_defs_write on public.workflow_stage_definitions for update to authenticated using (public.has_perm('manage_settings'));
create policy app_stages_select on public.application_stages for select to authenticated using (public.staff_can_view(company_id));
create policy app_stages_update on public.application_stages for update to authenticated
  using (public.has_perm('manage_workflow') and public.staff_can_view(company_id))
  with check (public.staff_can_view(company_id));
create policy workflow_history_select on public.workflow_history for select to authenticated using (public.staff_can_view(company_id));

-- ---------------------------------------------------------------------
-- Documents
-- ---------------------------------------------------------------------
create policy folders_select on public.folders for select to authenticated
  using (private.folder_visible(id, parent_id, company_id, is_confidential, restricted));
create policy folders_insert on public.folders for insert to authenticated
  with check (public.has_perm('manage_documents') and (company_id is null or public.can_access_company(company_id))
              and (parent_id is null or public.can_view_folder(parent_id)));
create policy folders_update on public.folders for update to authenticated
  using (public.has_perm('manage_documents') and private.folder_visible(id, parent_id, company_id, is_confidential, restricted) and (not is_system or public.has_perm('manage_settings')));

create policy documents_select on public.documents for select to authenticated using (private.document_visible(documents, false));
create policy documents_insert on public.documents for insert to authenticated
  with check (public.is_staff() and public.has_perm('manage_documents')
              and (company_id is null or public.can_access_company(company_id))
              and (folder_id is null or public.can_view_folder(folder_id))
              and (not is_confidential or public.has_perm('view_confidential_finance')));
create policy documents_update on public.documents for update to authenticated
  using (public.has_perm('manage_documents') and private.document_visible(documents, false))
  with check (not is_confidential or public.has_perm('view_confidential_finance'));

create policy doc_versions_select on public.document_versions for select to authenticated using (public.can_view_document(document_id));
create policy doc_versions_insert on public.document_versions for insert to authenticated
  with check (public.has_perm('manage_documents') and public.can_view_document(document_id));
create policy doc_perms_select on public.document_permissions for select to authenticated
  using (user_id = auth.uid() or public.has_perm('manage_documents'));
create policy doc_perms_write on public.document_permissions for all to authenticated
  using (public.has_perm('manage_documents') and public.has_perm('manage_users'))
  with check (public.has_perm('manage_documents') and public.has_perm('manage_users'));
create policy doc_events_select on public.document_events for select to authenticated
  using ((public.has_perm('manage_documents') or public.has_perm('view_audit_logs')) and public.can_view_document(document_id));
create policy doc_events_insert on public.document_events for insert to authenticated
  with check (actor_id = auth.uid() and public.can_view_document(document_id));
create policy share_links_select on public.share_links for select to authenticated
  using (created_by = auth.uid() or public.has_perm('manage_documents'));
create policy share_links_insert on public.share_links for insert to authenticated
  with check (public.has_perm('manage_documents') and public.can_view_document(document_id, true) and created_by = auth.uid());
create policy share_links_update on public.share_links for update to authenticated
  using (created_by = auth.uid() or public.has_perm('manage_documents'));

-- ---------------------------------------------------------------------
-- Communication, tasks, notifications
-- ---------------------------------------------------------------------
create policy notifications_own on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_update_own on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notifications_delete_own on public.notifications for delete to authenticated using (user_id = auth.uid());

create policy rooms_select on public.chat_rooms for select to authenticated
  using (public.can_access_room(id) or (created_by = auth.uid() and public.is_staff()));
create policy rooms_insert on public.chat_rooms for insert to authenticated
  with check (public.is_staff() and (room_type = 'direct' or public.has_perm('manage_users'))
              and (company_id is null or public.can_access_company(company_id)));
create policy rooms_update on public.chat_rooms for update to authenticated
  using (public.has_perm('manage_users') or exists (select 1 from public.chat_room_members m where m.room_id = id
         and m.user_id = auth.uid() and m.member_role = 'admin'));

create policy members_select on public.chat_room_members for select to authenticated using (public.can_access_room(room_id));
create policy members_insert on public.chat_room_members for insert to authenticated
  with check (public.is_staff() and (public.has_perm('manage_users')
    or exists (select 1 from public.chat_room_members m where m.room_id = chat_room_members.room_id and m.user_id = auth.uid() and m.member_role = 'admin')
    or exists (select 1 from public.chat_rooms r where r.id = room_id and r.room_type = 'direct' and r.created_by = auth.uid()
               and (select count(*) from public.chat_room_members m2 where m2.room_id = r.id) < 2)));
create policy members_update on public.chat_room_members for update to authenticated
  using (user_id = auth.uid() or public.has_perm('manage_users'));
create policy members_delete on public.chat_room_members for delete to authenticated
  using (user_id = auth.uid() or public.has_perm('manage_users'));

create policy messages_select on public.messages for select to authenticated using (public.can_access_room(room_id));
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.can_access_room(room_id));
create policy messages_update on public.messages for update to authenticated
  using (public.can_access_room(room_id) and (sender_id = auth.uid() or public.has_perm('manage_users')
         or exists (select 1 from public.chat_room_members m where m.room_id = messages.room_id and m.user_id = auth.uid() and m.member_role = 'admin')));

create policy message_reads_select on public.message_reads for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id));
create policy message_reads_insert on public.message_reads for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.messages m where m.id = message_id));

create policy announcements_select on public.announcements for select to authenticated
  using (public.is_staff() and (public.has_perm('approve') or (published_at <= now() and (expires_at is null or expires_at > now())
         and (audience_roles is null or exists (select 1 from public.profiles p join public.roles r on r.id = p.role_id
                                                 where p.id = auth.uid() and r.key = any(audience_roles))))));
create policy announcements_write on public.announcements for all to authenticated
  using (public.has_perm('approve')) with check (public.has_perm('approve'));
create policy announcement_reads_own on public.announcement_reads for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy tasks_select on public.tasks for select to authenticated
  using (public.is_staff() and (assigned_to = auth.uid() or created_by = auth.uid()
         or (public.has_perm('view') and (company_id is null or public.can_access_company(company_id)))));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (public.is_staff() and public.has_perm('create') and (company_id is null or public.can_access_company(company_id)));
create policy tasks_update on public.tasks for update to authenticated
  using (public.is_staff() and (assigned_to = auth.uid() or created_by = auth.uid()
         or (public.has_perm('edit') and (company_id is null or public.can_access_company(company_id)))));
create policy tasks_delete on public.tasks for delete to authenticated using (created_by = auth.uid() and status <> 'done');

create policy task_comments_select on public.task_comments for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id));
create policy task_comments_insert on public.task_comments for insert to authenticated
  with check (author_id = auth.uid() and exists (select 1 from public.tasks t where t.id = task_id));

create policy reminders_own on public.reminders for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_active_user());

-- ---------------------------------------------------------------------
-- Views: security-invoker views inherit table RLS; definer views filter
-- themselves. Lock private views.
-- ---------------------------------------------------------------------
revoke all on private.v_allocation_paid from public, authenticated;
grant select on public.v_application_financials, public.v_applications_basic, public.v_application_stages,
  public.v_financial_alerts, public.v_facilitator_statement, public.v_engagement_statement, public.v_beneficiary_balances,
  public.v_cashbook, public.v_bank_balances, public.v_trial_balance to authenticated;

-- ---------------------------------------------------------------------
-- Storage buckets (Supabase). Files are private; the server checks
-- permissions then issues short-lived signed URLs with the service role.
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('documents', 'documents', false, 52428800),
           ('chat', 'chat', false, 26214400),
           ('branding', 'branding', true, 2097152)
    on conflict (id) do nothing;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Realtime (Supabase): RLS applies to postgres_changes subscriptions
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages, public.notifications, public.transactions,
      public.refund_applications, public.financial_allocations, public.application_stages, public.message_reads,
      public.payment_requests, public.tasks, public.announcements;
  end if;
end $$;
