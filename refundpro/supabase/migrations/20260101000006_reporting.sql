-- =====================================================================
-- RefundPro :: 0006 Financial figures, dashboards, client portal,
-- alerts, search, scheduled jobs, administration helpers
-- =====================================================================

-- Net amount paid out against each allocation (reversals net off)
create or replace view private.v_allocation_paid as
select fa.id as allocation_id,
       coalesce(sum(case
         when t.category = 'reversal' and o.direction = 'debit' and o.category not in ('internal_transfer','bank_charges') then -t.amount_kobo
         when t.category not in ('reversal','refund_received','other_income','internal_transfer','bank_charges') and t.direction = 'debit' then t.amount_kobo
         else 0 end), 0)::bigint as paid_kobo
from public.financial_allocations fa
left join public.transactions t on t.allocation_id = fa.id
left join public.transactions o on o.id = t.reversal_of
group by fa.id;

-- Core per-application figures (A..P). Internal use only.
create or replace function private.application_figures(p_app uuid default null)
returns table (
  application_id uuid, company_id uuid,
  available_kobo bigint, applied_kobo bigint, approved_kobo bigint, received_kobo bigint,
  client_percentage numeric, client_kobo bigint, rard_kobo bigint, auditor_kobo bigint,
  external_fac_kobo bigint, internal_fac_kobo bigint, operational_kobo bigint, other_deduction_kobo bigint,
  retained_kobo bigint, total_allocated_kobo bigint, authorised_kobo bigint, total_paid_kobo bigint,
  client_paid_kobo bigint, outstanding_kobo bigint, fund_base_kobo bigint, unallocated_kobo bigint,
  revenue_kobo bigint, net_profit_kobo bigint)
language sql stable security definer set search_path = '' as $$
  with apps as (
    select a.*, public.application_received_kobo(a.id) as received
    from public.refund_applications a where p_app is null or a.id = p_app),
  al as (
    select fa.application_id, fa.category, fa.status, fa.effective_kobo, coalesce(p.paid_kobo,0) as paid
    from public.financial_allocations fa left join private.v_allocation_paid p on p.allocation_id = fa.id
    where fa.status <> 'cancelled' and (p_app is null or fa.application_id = p_app))
  select a.id, a.company_id, a.available_credit_kobo, a.applied_amount_kobo, a.approved_amount_kobo, a.received,
    a.client_percentage,
    coalesce(sum(al.effective_kobo) filter (where al.category = 'client'),0)::bigint,
    coalesce(sum(al.effective_kobo) filter (where al.category = 'rard'),0)::bigint,
    coalesce(sum(al.effective_kobo) filter (where al.category = 'auditor'),0)::bigint,
    coalesce(sum(al.effective_kobo) filter (where al.category = 'external_facilitator'),0)::bigint,
    coalesce(sum(al.effective_kobo) filter (where al.category = 'internal_facilitator'),0)::bigint,
    coalesce(sum(al.effective_kobo) filter (where al.category = 'operational'),0)::bigint,
    coalesce(sum(al.effective_kobo) filter (where al.category = 'other_deduction'),0)::bigint,
    coalesce(sum(al.effective_kobo) filter (where al.category = 'company_retained'),0)::bigint,
    coalesce(sum(al.effective_kobo),0)::bigint,
    coalesce(sum(al.effective_kobo) filter (where al.status = 'authorised'),0)::bigint,
    coalesce(sum(al.paid),0)::bigint,
    coalesce(sum(al.paid) filter (where al.category = 'client'),0)::bigint,
    coalesce(sum(greatest(al.effective_kobo - al.paid, 0)) filter (where al.category <> 'company_retained'),0)::bigint,
    (case when a.received > 0 then a.received else a.approved_amount_kobo end)::bigint,
    ((case when a.received > 0 then a.received else a.approved_amount_kobo end) - coalesce(sum(al.effective_kobo),0))::bigint,
    (case when a.received > 0 then coalesce(sum(al.effective_kobo) filter (where al.category <> 'client'),0) else 0 end)::bigint,
    (case when a.received > 0 then coalesce(sum(al.effective_kobo) filter (where al.category = 'company_retained'),0) else 0 end)::bigint
  from apps a left join al on al.application_id = a.id
  group by a.id, a.company_id, a.available_credit_kobo, a.applied_amount_kobo, a.approved_amount_kobo, a.received, a.client_percentage
$$;

-- Staff-facing per-application financials. Totals always include every
-- allocation (so balances are true); confidential components are masked
-- for users without confidential clearance.
create or replace view public.v_application_financials as
select a.id, a.reference, a.company_id, c.name as company_name, c.reference as company_reference,
       a.tax_year, a.tax_period, a.tax_type, a.status, a.current_stage_no, d.name as current_stage_name,
       a.assigned_officer_id, a.submission_date, a.next_action_date, a.expected_next_action, a.created_at, a.archived_at,
       f.available_kobo, f.applied_kobo, f.approved_kobo, f.received_kobo, f.client_percentage, f.client_kobo,
       f.rard_kobo, f.auditor_kobo, f.external_fac_kobo,
       case when public.has_perm('view_confidential_finance') then f.internal_fac_kobo end as internal_fac_kobo,
       f.operational_kobo, f.other_deduction_kobo,
       case when public.has_perm('view_confidential_finance') then f.retained_kobo end as retained_kobo,
       f.total_allocated_kobo, f.authorised_kobo, f.total_paid_kobo, f.client_paid_kobo,
       f.client_kobo - f.client_paid_kobo as client_outstanding_kobo,
       f.outstanding_kobo, f.fund_base_kobo, f.unallocated_kobo,
       case when public.has_perm('view_confidential_finance') then f.revenue_kobo end as revenue_kobo,
       case when public.has_perm('view_confidential_finance') then f.net_profit_kobo end as net_profit_kobo,
       case when f.received_kobo = 0 and a.approved_amount_kobo = 0 then 'not_approved'
            when f.received_kobo = 0 then 'awaiting_payment'
            when f.total_paid_kobo = 0 then 'received'
            when f.outstanding_kobo > 0 then 'part_paid'
            else 'fully_paid' end as payment_status
from public.refund_applications a
join public.companies c on c.id = a.company_id
join public.workflow_stage_definitions d on d.stage_no = a.current_stage_no
join private.application_figures(null) f on f.application_id = a.id
where public.can_company_finance(a.company_id);

-- Applications without amounts, for staff lacking financial access to a company
create or replace view public.v_applications_basic as
select a.id, a.reference, a.company_id, c.name as company_name, a.tax_year, a.tax_period, a.tax_type, a.status,
       a.current_stage_no, d.name as current_stage_name, a.assigned_officer_id, a.submission_date,
       a.expected_next_action, a.next_action_date, a.created_at, a.archived_at
from public.refund_applications a
join public.companies c on c.id = a.company_id
join public.workflow_stage_definitions d on d.stage_no = a.current_stage_no
where public.staff_can_view(a.company_id);

-- Stage view with days spent & SLA
create or replace view public.v_application_stages as
select s.*, d.name as stage_name, d.sla_days, d.skippable, a.reference as application_reference, c.name as company_name,
       case when s.start_date is null then null
            else coalesce(s.actual_completion_date, (now() at time zone 'Africa/Lagos')::date) - s.start_date end as days_spent,
       (s.status not in ('completed','skipped','not_started') and s.expected_completion_date < (now() at time zone 'Africa/Lagos')::date) as is_overdue
from public.application_stages s
join public.workflow_stage_definitions d on d.stage_no = s.stage_no
join public.refund_applications a on a.id = s.application_id
join public.companies c on c.id = s.company_id
where public.staff_can_view(s.company_id);

-- ---------------------------------------------------------------------
-- Alerts (allocation / payment integrity)
-- ---------------------------------------------------------------------
create or replace view public.v_financial_alerts as
with f as (select * from private.application_figures(null))
select a.id as application_id, a.reference, a.company_id, x.severity, x.code, x.message
from f join public.refund_applications a on a.id = f.application_id
cross join lateral (values
  (case when f.total_allocated_kobo > f.fund_base_kobo and f.fund_base_kobo > 0 then 'danger' end, 'over_allocated',
   'Allocations exceed available funds by ' || (f.total_allocated_kobo - f.fund_base_kobo) || ' kobo'),
  (case when f.received_kobo > 0 and f.unallocated_kobo > 0 then 'warning' end, 'unallocated',
   'Unallocated funds remain: ' || f.unallocated_kobo || ' kobo (not treated as profit)'),
  (case when f.received_kobo > 0 and a.approved_amount_kobo > 0 and f.received_kobo <> a.approved_amount_kobo then 'warning' end,
   'received_differs', 'Amount received differs from approved amount by ' || (f.received_kobo - a.approved_amount_kobo) || ' kobo'),
  (case when f.received_kobo > a.approved_amount_kobo and a.approved_amount_kobo > 0 then 'danger' end, 'received_exceeds_approved',
   'Receipts exceed the approved refund')
) as x(severity, code, message)
where x.severity is not null and public.can_company_finance(a.company_id) and a.archived_at is null
union all
-- percentage lines on the same basis that do not total 100%
select a.id, a.reference, a.company_id, 'warning', 'percent_total',
       'Percentage allocations on basis "' || fa.basis || '" total ' || sum(fa.percentage) || '%'
from public.financial_allocations fa join public.refund_applications a on a.id = fa.application_id
where fa.status <> 'cancelled' and fa.method = 'percentage' and public.can_company_finance(a.company_id) and a.archived_at is null
group by a.id, a.reference, a.company_id, fa.basis having sum(fa.percentage) <> 100
union all
-- manual overrides that differ from the calculated percentage
select a.id, a.reference, a.company_id, 'info', 'override',
       fa.label || ': manual amount ' || fa.override_kobo || ' kobo differs from calculated ' || fa.computed_kobo || ' kobo (' || fa.override_reason || ')'
from public.financial_allocations fa join public.refund_applications a on a.id = fa.application_id
where fa.override_kobo is not null and fa.override_kobo <> fa.computed_kobo and fa.status <> 'cancelled'
  and public.can_company_finance(a.company_id) and (not fa.is_confidential or public.has_perm('view_confidential_finance'))
union all
-- overpaid allocations
select a.id, a.reference, a.company_id, 'danger', 'overpaid',
       fa.label || ' paid ' || p.paid_kobo || ' kobo against ' || fa.effective_kobo || ' kobo allocated'
from public.financial_allocations fa join private.v_allocation_paid p on p.allocation_id = fa.id
join public.refund_applications a on a.id = fa.application_id
where p.paid_kobo > fa.effective_kobo and public.can_company_finance(a.company_id)
  and (not fa.is_confidential or public.has_perm('view_confidential_finance'))
union all
-- suspected duplicate transactions
select t.application_id, t.reference, t.company_id, 'danger', 'duplicate', 'Possible duplicate transaction ' || t.reference
from public.transactions t
where t.duplicate_flag and t.status = 'posted' and public.has_perm('view_bank_transactions')
  and (t.company_id is null or public.can_access_company(t.company_id))
union all
-- government engagements awaiting compliance review
select e.application_id, e.reference, e.company_id, 'danger', 'compliance',
       'Engagement ' || e.reference || ' requires compliance review (' || e.compliance_status || ')'
from public.provider_engagements e
where e.compliance_status in ('pending_review','flagged') and public.can_company_finance(e.company_id);

-- ---------------------------------------------------------------------
-- Executive dashboard (requires confidential financial clearance)
-- p: {company_id, date_from, date_to, officer_id, status, stage, payment_status}
-- ---------------------------------------------------------------------
create or replace function private.filtered_apps(p jsonb)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select v.id from public.v_application_financials v
  where v.archived_at is null
    and (nullif(p->>'company_id','') is null or v.company_id = (p->>'company_id')::uuid)
    and (nullif(p->>'officer_id','') is null or v.assigned_officer_id = (p->>'officer_id')::uuid)
    and (nullif(p->>'status','') is null or v.status = p->>'status')
    and (nullif(p->>'stage','') is null or v.current_stage_no = (p->>'stage')::int)
    and (nullif(p->>'payment_status','') is null or v.payment_status = p->>'payment_status')
    and (nullif(p->>'date_from','') is null or coalesce(v.submission_date, v.created_at::date) >= (p->>'date_from')::date)
    and (nullif(p->>'date_to','') is null or coalesce(v.submission_date, v.created_at::date) <= (p->>'date_to')::date)
$$;

create or replace function public.dashboard_summary(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_from timestamptz; v_to timestamptz; v_company uuid;
begin
  perform private.require_perm('view_confidential_finance');
  v_from := coalesce(nullif(p->>'date_from','')::date, '1900-01-01')::timestamp at time zone 'Africa/Lagos';
  v_to := (coalesce(nullif(p->>'date_to','')::date, '2999-12-31') + 1)::timestamp at time zone 'Africa/Lagos';
  v_company := nullif(p->>'company_id','')::uuid;

  with ids as (select * from private.filtered_apps(p) as id),
  f as (select v.* from public.v_application_financials v where v.id in (select id from ids)),
  au as (select fa.category, sum(fa.effective_kobo) as amt from public.financial_allocations fa
         where fa.status = 'authorised' and fa.application_id in (select id from ids) group by fa.category),
  tx as (select t.* from public.transactions t
         where t.txn_date >= v_from and t.txn_date < v_to and (v_company is null or t.company_id = v_company)),
  opex as (select coalesce(sum(case when t.category = 'reversal' then -t.amount_kobo else t.amount_kobo end + t.transfer_charges_kobo * case when t.category='reversal' then -1 else 1 end),0) as amt
           from tx t left join public.transactions o on o.id = t.reversal_of
           where coalesce(o.category, t.category) in ('operational_expenses','transportation','documentation','bank_charges',
                                                    'reimbursement','other_expenses','professional_fees')
              or (t.transfer_charges_kobo > 0 and coalesce(o.category, t.category) not in ('operational_expenses','transportation','documentation','bank_charges','reimbursement','other_expenses','professional_fees'))),
  outflow as (select coalesce(sum(case when t.category = 'reversal' and o.direction = 'debit' then -t.amount_kobo
                                       when t.category <> 'reversal' and t.direction = 'debit' then t.amount_kobo else 0 end),0) as amt
              from tx t left join public.transactions o on o.id = t.reversal_of
              where coalesce(o.category, t.category) <> 'internal_transfer'),
  banks as (select sum(public.bank_ledger_balance(b.id)) as calc,
                   sum((select r.statement_balance_kobo from public.reconciliations r where r.bank_account_id = b.id and r.status='completed'
                        order by r.period_end desc limit 1)) as recon
            from public.bank_accounts b where b.status <> 'closed')
  select jsonb_build_object(
    'companies',            (select count(*) from public.companies c where c.archived_at is null and (v_company is null or c.id = v_company)),
    'active_cases',         (select count(*) from f where f.status = 'active'),
    'total_cases',          (select count(*) from f),
    'available_credit',     (select coalesce(sum(available_kobo),0) from f),
    'applied',              (select coalesce(sum(applied_kobo),0) from f),
    'approved',             (select coalesce(sum(approved_kobo),0) from f),
    'received',             (select coalesce(sum(received_kobo),0) from f),
    'client_entitlement',   (select coalesce(sum(client_kobo),0) from f),
    'rard_authorised',      coalesce((select amt from au where category = 'rard'),0),
    'auditor_authorised',   coalesce((select amt from au where category = 'auditor'),0),
    'external_fac',         (select coalesce(sum(external_fac_kobo),0) from f),
    'internal_fac',         (select coalesce(sum(internal_fac_kobo),0) from f),
    'operational_expenses', (select amt from opex),
    'disbursed',            (select amt from outflow),
    'outstanding_payments', (select coalesce(sum(outstanding_kobo),0) from f),
    'unallocated',          (select coalesce(sum(greatest(unallocated_kobo,0)),0) from f where received_kobo > 0),
    'bank_balance',         coalesce((select calc from banks),0),
    'reconciled_balance',   coalesce((select recon from banks),0),
    'outstanding_receivables', (select coalesce(sum(greatest(approved_kobo - received_kobo,0)),0) from f),
    'revenue',              (select coalesce(sum(revenue_kobo),0) from f),
    'net_profit',           (select coalesce(sum(revenue_kobo),0) - coalesce(sum(rard_kobo + auditor_kobo + external_fac_kobo + internal_fac_kobo
                                    + operational_kobo + other_deduction_kobo) filter (where received_kobo > 0),0) from f)
                            - (select amt from opex)
  ) into v;
  return v;
end $$;

create or replace function public.dashboard_charts(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_company uuid := nullif(p->>'company_id','')::uuid;
begin
  perform private.require_perm('view_confidential_finance');
  with ids as (select * from private.filtered_apps(p) as id),
  f as (select v.* from public.v_application_financials v where v.id in (select id from ids)),
  months as (select generate_series(date_trunc('month', (now() at time zone 'Africa/Lagos')) - interval '11 months',
                                    date_trunc('month', (now() at time zone 'Africa/Lagos')), interval '1 month')::date as m),
  tx as (select t.*, date_trunc('month', t.txn_date at time zone 'Africa/Lagos')::date as m, o.category as orig_category, o.direction as orig_direction
         from public.transactions t left join public.transactions o on o.id = t.reversal_of
         where (v_company is null or t.company_id = v_company))
  select jsonb_build_object(
    'monthly_refunds', (select jsonb_agg(jsonb_build_object('month', to_char(m.m,'Mon YY'),
         'received', coalesce((select sum(case when tx.category='refund_received' then tx.amount_kobo else -tx.amount_kobo end) from tx
                      where tx.m = m.m and (tx.category = 'refund_received' or tx.orig_category = 'refund_received')
                        and (tx.application_id in (select id from ids))),0),
         'applied', coalesce((select sum(applied_kobo) from f where date_trunc('month', coalesce(f.submission_date, f.created_at::date))::date = m.m),0)
       ) order by m.m) from months m),
    'cash_flow', (select jsonb_agg(jsonb_build_object('month', to_char(m.m,'Mon YY'),
         'inflow', coalesce((select sum(case when tx.category <> 'reversal' and tx.direction='credit' then tx.amount_kobo
                                              when tx.category = 'reversal' and tx.orig_direction='credit' then -tx.amount_kobo else 0 end)
                             from tx where tx.m = m.m and coalesce(tx.orig_category, tx.category) <> 'internal_transfer'),0),
         'outflow', coalesce((select sum(case when tx.category <> 'reversal' and tx.direction='debit' then tx.amount_kobo + tx.transfer_charges_kobo
                                               when tx.category = 'reversal' and tx.orig_direction='debit' then -(tx.amount_kobo + tx.transfer_charges_kobo) else 0 end)
                              from tx where tx.m = m.m and coalesce(tx.orig_category, tx.category) <> 'internal_transfer'),0)
       ) order by m.m) from months m),
    'received_vs_pending', jsonb_build_object(
         'received', (select coalesce(sum(received_kobo),0) from f),
         'pending', (select coalesce(sum(greatest(approved_kobo - received_kobo,0)),0) from f),
         'not_yet_approved', (select coalesce(sum(applied_kobo),0) from f where approved_kobo = 0)),
    'allocation_breakdown', jsonb_build_array(
         jsonb_build_object('name','Client','value',(select coalesce(sum(client_kobo),0) from f)),
         jsonb_build_object('name','RARD','value',(select coalesce(sum(rard_kobo),0) from f)),
         jsonb_build_object('name','Auditors','value',(select coalesce(sum(auditor_kobo),0) from f)),
         jsonb_build_object('name','External facilitators','value',(select coalesce(sum(external_fac_kobo),0) from f)),
         jsonb_build_object('name','Internal facilitators','value',(select coalesce(sum(internal_fac_kobo),0) from f)),
         jsonb_build_object('name','Operational','value',(select coalesce(sum(operational_kobo),0) from f)),
         jsonb_build_object('name','Other deductions','value',(select coalesce(sum(other_deduction_kobo),0) from f)),
         jsonb_build_object('name','Company retained','value',(select coalesce(sum(retained_kobo),0) from f)),
         jsonb_build_object('name','Unallocated','value',(select coalesce(sum(greatest(unallocated_kobo,0)),0) from f where received_kobo > 0))),
    'company_performance', (select coalesce(jsonb_agg(x order by x->>'received' desc), '[]') from (
         select jsonb_build_object('company', company_name, 'approved', sum(approved_kobo), 'received', sum(received_kobo),
                                   'outstanding', sum(outstanding_kobo)) as x
         from f group by company_name order by sum(received_kobo) desc, sum(approved_kobo) desc limit 10) q),
    'outstanding_obligations', (select coalesce(jsonb_agg(jsonb_build_object('category', category, 'outstanding', amt)), '[]') from (
         select fa.category, sum(greatest(fa.effective_kobo - coalesce(p.paid_kobo,0),0)) as amt
         from public.financial_allocations fa left join private.v_allocation_paid p on p.allocation_id = fa.id
         where fa.status = 'authorised' and fa.application_id in (select id from ids)
           and (fa.category <> 'internal_facilitator' or public.has_perm('view_confidential_finance'))
           and fa.category <> 'company_retained'
         group by fa.category) q),
    'stages', (select jsonb_agg(jsonb_build_object('stage', d.stage_no, 'name', d.name,
                  'count', (select count(*) from f where f.current_stage_no = d.stage_no and f.status = 'active')) order by d.stage_no)
               from public.workflow_stage_definitions d),
    'avg_processing_days', (select jsonb_agg(jsonb_build_object('stage', d.stage_no, 'name', d.name, 'sla', d.sla_days,
                  'avg_days', (select round(avg(s.actual_completion_date - s.start_date), 1) from public.application_stages s
                               where s.stage_no = d.stage_no and s.status = 'completed' and s.start_date is not null
                                 and s.actual_completion_date is not null and s.application_id in (select id from ids)))
               order by d.stage_no) from public.workflow_stage_definitions d),
    'awaiting_action', (select coalesce(jsonb_agg(jsonb_build_object('status', status, 'count', n)), '[]') from (
         select s.status, count(*) as n from public.application_stages s
         join public.refund_applications a on a.id = s.application_id and a.current_stage_no = s.stage_no
         where s.application_id in (select id from ids)
           and s.status in ('awaiting_documents','awaiting_response','under_review','on_hold','delayed','returned_for_correction')
         group by s.status) q),
    'overdue_stages', (select count(*) from public.application_stages s
         join public.refund_applications a on a.id = s.application_id and a.current_stage_no = s.stage_no
         where s.application_id in (select id from ids) and s.status not in ('completed','skipped')
           and s.expected_completion_date < (now() at time zone 'Africa/Lagos')::date),
    'bank_reconciliation', (select coalesce(jsonb_agg(jsonb_build_object('account', b.bank_name || ' ' || coalesce('••' || b.account_number_last4,''),
           'calculated', public.bank_ledger_balance(b.id),
           'reconciled', (select r.statement_balance_kobo from public.reconciliations r where r.bank_account_id = b.id and r.status='completed' order by r.period_end desc limit 1),
           'reconciled_to', (select r.period_end from public.reconciliations r where r.bank_account_id = b.id and r.status='completed' order by r.period_end desc limit 1),
           'unmatched', (select count(*) from public.transactions t where t.bank_account_id = b.id and t.statement_line_id is null))), '[]')
         from public.bank_accounts b where b.status <> 'closed')
  ) into v;
  return v;
end $$;

-- Operations dashboard (no confidential money figures)
create or replace function public.operations_summary()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when not (public.is_staff() and public.has_perm('view')) then null else jsonb_build_object(
    'active_cases', (select count(*) from public.v_applications_basic where status = 'active'),
    'companies', (select count(*) from public.companies c where c.archived_at is null and public.staff_can_view(c.id)),
    'stages', (select jsonb_agg(jsonb_build_object('stage', d.stage_no, 'name', d.name,
                 'count', (select count(*) from public.v_applications_basic b where b.current_stage_no = d.stage_no and b.status = 'active'))
               order by d.stage_no) from public.workflow_stage_definitions d),
    'overdue_stages', (select count(*) from public.v_application_stages s join public.refund_applications a
                        on a.id = s.application_id and a.current_stage_no = s.stage_no where s.is_overdue),
    'my_open_tasks', (select count(*) from public.tasks t where t.assigned_to = auth.uid() and t.status not in ('done','cancelled')),
    'my_overdue_tasks', (select count(*) from public.tasks t where t.assigned_to = auth.uid() and t.status not in ('done','cancelled')
                           and t.due_date < (now() at time zone 'Africa/Lagos')::date),
    'due_today', (select count(*) from public.tasks t where t.assigned_to = auth.uid() and t.status not in ('done','cancelled')
                    and t.due_date = (now() at time zone 'Africa/Lagos')::date),
    'pending_approvals', (select count(*) from public.payment_requests r where r.status = 'awaiting_approval'
                            and public.has_perm('approve') and r.requested_by <> auth.uid()),
    'next_actions', (select coalesce(jsonb_agg(x), '[]') from (
        select jsonb_build_object('id', b.id, 'reference', b.reference, 'company', b.company_name, 'stage', b.current_stage_name,
                                  'next_action', b.expected_next_action, 'date', b.next_action_date) as x
        from public.v_applications_basic b where b.status = 'active' and b.next_action_date is not null
        order by b.next_action_date limit 10) q)
  ) end
$$;

-- ---------------------------------------------------------------------
-- Client portal (SECURITY DEFINER with explicit, minimal columns)
-- p_user lets an administrator preview exactly what a client sees.
-- ---------------------------------------------------------------------
create or replace function private.portal_user(p_user uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if p_user is null or p_user = auth.uid() then
    if not public.is_active_user() then raise exception 'PERMISSION_DENIED' using errcode = '42501'; end if;
    return auth.uid();
  end if;
  if not public.has_perm('manage_users') then raise exception 'PERMISSION_DENIED: preview requires manage_users' using errcode = '42501'; end if;
  return p_user;
end $$;

create or replace function public.client_applications(p_user uuid default null)
returns table (
  application_id uuid, company_id uuid, company_name text, reference text, tax_year int, tax_period text,
  verified_credit_kobo bigint, applied_kobo bigint, approved_kobo bigint, received_kobo bigint,
  service_charges_kobo bigint, disclosed_deductions jsonb, net_client_entitlement_kobo bigint,
  paid_to_client_kobo bigint, outstanding_client_kobo bigint, current_stage text, stage_no int,
  submission_date date, expected_next_action text, next_action_date date, status text, show_finance boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := private.portal_user(p_user);
begin
  return query
  select a.id, c.id, c.name, a.reference, a.tax_year, a.tax_period,
         case when ca.can_view_finance then coalesce(a.verified_amount_kobo, a.available_credit_kobo) end,
         case when ca.can_view_finance then a.applied_amount_kobo end,
         case when ca.can_view_finance then a.approved_amount_kobo end,
         case when ca.can_view_finance then f.received_kobo end,
         case when ca.can_view_finance then f.fund_base_kobo - f.client_kobo end,
         case when ca.can_view_finance then coalesce((select jsonb_agg(jsonb_build_object('label', fa.label, 'amount_kobo', fa.effective_kobo,
                         'basis', fa.basis, 'percentage', fa.percentage) order by fa.sort)
                  from public.financial_allocations fa where fa.application_id = a.id and fa.status <> 'cancelled'
                    and fa.disclose_to_client and not fa.is_confidential and fa.category <> 'client'), '[]'::jsonb) end,
         case when ca.can_view_finance then f.client_kobo end,
         case when ca.can_view_finance then f.client_paid_kobo end,
         case when ca.can_view_finance then f.client_kobo - f.client_paid_kobo end,
         d.name, a.current_stage_no, a.submission_date, a.expected_next_action, a.next_action_date, a.status,
         ca.can_view_finance
  from public.company_assignments ca
  join public.profiles pr on pr.id = ca.user_id and pr.user_type = 'client' and pr.status = 'active'
  join public.companies c on c.id = ca.company_id and c.archived_at is null
  join public.refund_applications a on a.company_id = c.id and a.client_visible and a.archived_at is null
  join public.workflow_stage_definitions d on d.stage_no = a.current_stage_no
  join private.application_figures(null) f on f.application_id = a.id
  where ca.user_id = v_user
  order by c.name, a.tax_year desc;
end $$;

create or replace function public.client_payments(p_application uuid, p_user uuid default null)
returns table (txn_date timestamptz, reference text, amount_kobo bigint, method text, status text)
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := private.portal_user(p_user);
begin
  if not exists (select 1 from public.client_applications(v_user) x where x.application_id = p_application and x.show_finance) then
    return;
  end if;
  return query
  select t.txn_date, t.reference, case when t.category = 'reversal' then -t.amount_kobo else t.amount_kobo end, t.payment_method,
         case when t.category = 'reversal' then 'reversed' else t.status end
  from public.transactions t
  join public.financial_allocations fa on fa.id = t.allocation_id and fa.category = 'client'
  where fa.application_id = p_application
  order by t.txn_date;
end $$;

create or replace function public.client_timeline(p_application uuid, p_user uuid default null)
returns table (stage_no int, stage_name text, status text, start_date date, completed_on date)
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := private.portal_user(p_user);
begin
  if not exists (select 1 from public.client_applications(v_user) x where x.application_id = p_application) then return; end if;
  return query
  select s.stage_no, d.name, s.status, s.start_date, s.actual_completion_date
  from public.application_stages s join public.workflow_stage_definitions d on d.stage_no = s.stage_no
  where s.application_id = p_application order by s.stage_no;
end $$;

create or replace function public.client_documents(p_user uuid default null)
returns table (id uuid, company_id uuid, company_name text, name text, description text, mime_type text, size_bytes bigint, created_at timestamptz, can_download boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := private.portal_user(p_user);
begin
  return query
  select d.id, c.id, c.name, d.name, d.description, d.mime_type, d.size_bytes, d.created_at, ca.can_download
  from public.documents d
  join public.company_assignments ca on ca.company_id = d.company_id and ca.user_id = v_user and ca.can_view_documents
  join public.companies c on c.id = d.company_id
  where d.client_visible and not d.is_confidential and d.deleted_at is null
  order by d.created_at desc;
end $$;

-- ---------------------------------------------------------------------
-- Statements for facilitators / beneficiaries
-- ---------------------------------------------------------------------
create or replace view public.v_facilitator_statement as
select fa.id as assignment_id, fa.facilitator_id, f.full_name, f.category, f.is_confidential,
       fa.company_id, c.name as company_name, fa.application_id, a.reference as application_reference,
       fa.allocation_id, al.label as allocation_label, al.effective_kobo as pool_kobo,
       fa.distribution_method, fa.share_percentage, fa.amount_kobo as earned_kobo,
       public.paid_against('facilitator_assignment_id', fa.id) as paid_kobo,
       fa.amount_kobo - public.paid_against('facilitator_assignment_id', fa.id) as outstanding_kobo,
       (select max(t.txn_date) from public.transactions t where t.facilitator_assignment_id = fa.id and t.category <> 'reversal' and t.status='posted') as last_payment_date,
       (select t.reference from public.transactions t where t.facilitator_assignment_id = fa.id and t.category <> 'reversal' and t.status='posted' order by t.txn_date desc limit 1) as last_payment_reference
from public.facilitator_assignments fa
join public.facilitators f on f.id = fa.facilitator_id
join public.companies c on c.id = fa.company_id
left join public.refund_applications a on a.id = fa.application_id
left join public.financial_allocations al on al.id = fa.allocation_id
where public.can_company_finance(fa.company_id) and (not f.is_confidential or public.has_perm('view_confidential_finance'));

create or replace view public.v_engagement_statement as
select e.*, sp.name as provider_name, sp.provider_type, sp.is_government, c.name as company_name,
       public.paid_against('engagement_id', e.id) as paid_kobo,
       e.agreed_fee_kobo - public.paid_against('engagement_id', e.id) as outstanding_kobo
from public.provider_engagements e
join public.service_providers sp on sp.id = e.provider_id
join public.companies c on c.id = e.company_id
where public.can_company_finance(e.company_id);

create or replace view public.v_beneficiary_balances as
select b.id, b.name, b.beneficiary_type, b.is_government, b.is_confidential, b.bank_name, b.account_name, b.account_number_last4,
       coalesce((select sum(fa.amount_kobo) from public.facilitator_assignments fa join public.facilitators f on f.id = fa.facilitator_id
                 where f.beneficiary_id = b.id), 0)
     + coalesce((select sum(e.agreed_fee_kobo) from public.provider_engagements e join public.service_providers sp on sp.id = e.provider_id
                 where sp.beneficiary_id = b.id and e.approval_status = 'approved'), 0)
     + coalesce((select sum(fa.effective_kobo) from public.financial_allocations fa
                 where b.beneficiary_type = 'client' and fa.company_id = b.company_id and fa.category = 'client' and fa.status = 'authorised'), 0)
       as earned_kobo,
       public.paid_against('beneficiary_id', b.id) as paid_kobo
from public.beneficiaries b
where public.is_staff() and public.has_perm('view') and (not b.is_confidential or public.has_perm('view_confidential_finance'))
  and (b.company_id is null or public.can_access_company(b.company_id));

-- ---------------------------------------------------------------------
-- Global search
-- ---------------------------------------------------------------------
create or replace function public.global_search(q text)
returns table (kind text, id uuid, title text, subtitle text, link text)
language sql stable security invoker set search_path = '' as $$
  with s as (select '%' || replace(replace(trim(q), '%', ''), '_', '') || '%' as pat)
  (select 'company', c.id, c.name, c.reference || coalesce(' · TIN ' || c.tin, ''), '/companies/' || c.id
   from public.companies c, s where length(trim(q)) >= 2 and (c.name ilike s.pat or c.reference ilike s.pat or c.tin ilike s.pat or c.registration_number ilike s.pat) limit 8)
  union all
  (select 'application', a.id, a.reference, a.company_name || ' · ' || a.tax_year, '/applications/' || a.id
   from public.v_applications_basic a, s where length(trim(q)) >= 2 and (a.reference ilike s.pat or a.company_name ilike s.pat) limit 8)
  union all
  (select 'facilitator', f.id, f.full_name, f.reference || ' · ' || f.category, '/facilitators/' || f.id
   from public.facilitators f, s where length(trim(q)) >= 2 and (f.full_name ilike s.pat or f.reference ilike s.pat) limit 5)
  union all
  (select 'beneficiary', b.id, b.name, b.beneficiary_type, '/beneficiaries/' || b.id
   from public.beneficiaries b, s where length(trim(q)) >= 2 and b.name ilike s.pat limit 5)
  union all
  (select 'transaction', t.id, t.reference, coalesce(t.recipient_name, t.sender_name, t.category), '/bank/transactions/' || t.id
   from public.transactions t, s where length(trim(q)) >= 2 and (t.reference ilike s.pat or t.bank_reference ilike s.pat or t.recipient_name ilike s.pat) limit 5)
  union all
  (select 'payment', r.id, r.reference, r.beneficiary_name, '/payments/' || r.id
   from public.payment_requests r, s where length(trim(q)) >= 2 and (r.reference ilike s.pat or r.beneficiary_name ilike s.pat) limit 5)
  union all
  (select 'document', d.id, d.name, coalesce(d.description, d.mime_type), '/documents?doc=' || d.id
   from public.documents d, s where length(trim(q)) >= 2 and d.deleted_at is null and d.name ilike s.pat limit 5)
  union all
  (select 'task', t.id, t.title, t.status, '/tasks?task=' || t.id
   from public.tasks t, s where length(trim(q)) >= 2 and t.title ilike s.pat limit 5)
$$;

-- ---------------------------------------------------------------------
-- Scheduled jobs (pg_cron / cron route). Service role only.
-- ---------------------------------------------------------------------
create or replace function public.run_scheduled_jobs()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Africa/Lagos')::date;
        v_esc int := coalesce((select (value->>'task_overdue_escalation_days')::int from public.system_settings where key = 'escalation'), 2);
        v_doc_days int := coalesce((select (value->>'document_expiry_days')::int from public.system_settings where key = 'notifications'), 30);
        n_rem int := 0; n_task int := 0; n_esc int := 0; n_sla int := 0; n_doc int := 0; n_next int := 0;
begin
  -- personal reminders
  with due as (
    update public.reminders r set last_sent_at = now(),
      remind_at = case r.recurrence when 'daily' then r.remind_at + interval '1 day' when 'weekly' then r.remind_at + interval '7 days'
                                    when 'monthly' then r.remind_at + interval '1 month' else r.remind_at end,
      is_active = r.recurrence <> 'none'
    where r.is_active and r.remind_at <= now() returning r.*)
  insert into public.notifications (user_id, kind, title, body, link)
  select user_id, 'reminder', 'Reminder: ' || title, note, coalesce('/tasks?task=' || task_id, '/tasks') from due;
  get diagnostics n_rem = row_count;

  -- task reminders
  with due as (update public.tasks t set reminder_sent_at = now()
               where t.reminder_at <= now() and t.reminder_sent_at is null and t.status not in ('done','cancelled') and t.assigned_to is not null
               returning t.*)
  insert into public.notifications (user_id, kind, title, body, link)
  select assigned_to, 'reminder', 'Task reminder: ' || title, 'Due ' || coalesce(to_char(due_date,'DD/MM/YYYY'),'-'), '/tasks?task=' || id from due;

  -- overdue tasks
  with od as (update public.tasks t set overdue_notified_at = now()
              where t.due_date < v_today and t.status not in ('done','cancelled') and t.overdue_notified_at is null and t.assigned_to is not null
              returning t.*)
  insert into public.notifications (user_id, kind, title, body, link)
  select assigned_to, 'overdue', 'Overdue task: ' || title, 'Was due ' || to_char(due_date,'DD/MM/YYYY'), '/tasks?task=' || id from od;
  get diagnostics n_task = row_count;

  -- escalate long-overdue tasks to management
  with esc as (update public.tasks t set escalated_at = now()
               where t.due_date < v_today - v_esc and t.status not in ('done','cancelled') and t.escalated_at is null returning t.*)
  insert into public.notifications (user_id, kind, title, body, link)
  select p.id, 'escalation', 'Escalation: overdue task "' || esc.title || '"',
         'Overdue since ' || to_char(esc.due_date,'DD/MM/YYYY'), '/tasks?task=' || esc.id
  from esc cross join public.profiles p join public.roles r on r.id = p.role_id
  where p.status = 'active' and r.key in ('super_admin','administrator','operations_manager');
  get diagnostics n_esc = row_count;

  -- workflow stages beyond their configured processing time
  with late as (
    update public.application_stages s set sla_notified_at = now(),
           status = case when s.status = 'in_progress' then 'delayed' else s.status end
    from public.refund_applications a
    where a.id = s.application_id and a.current_stage_no = s.stage_no and a.status = 'active'
      and s.status not in ('completed','skipped','not_started') and s.expected_completion_date < v_today and s.sla_notified_at is null
    returning s.*, a.reference, a.assigned_officer_id as app_officer)
  insert into public.notifications (user_id, kind, title, body, link)
  select distinct u, 'sla', 'Stage overdue: ' || l.reference, 'Stage ' || l.stage_no || ' exceeded its processing time (expected ' ||
         to_char(l.expected_completion_date,'DD/MM/YYYY') || ')', '/applications/' || l.application_id
  from late l cross join lateral unnest(array[l.assigned_officer_id, l.app_officer,
                                               (select case_officer_id from public.companies where id = l.company_id)]) u
  where u is not null;
  get diagnostics n_sla = row_count;

  -- stage reminder dates
  insert into public.notifications (user_id, kind, title, body, link)
  select s.assigned_officer_id, 'reminder', 'Stage follow-up due', coalesce(s.next_action, 'Follow up stage ' || s.stage_no), '/applications/' || s.application_id
  from public.application_stages s where s.reminder_date = v_today and s.assigned_officer_id is not null
    and not exists (select 1 from public.notifications n where n.user_id = s.assigned_officer_id and n.link = '/applications/' || s.application_id
                    and n.kind = 'reminder' and n.created_at::date = current_date);

  -- company next actions due today
  insert into public.notifications (user_id, kind, title, body, link)
  select c.case_officer_id, 'reminder', 'Next action due: ' || c.name, c.next_action, '/companies/' || c.id
  from public.companies c where c.next_action_date = v_today and c.case_officer_id is not null and c.archived_at is null
    and not exists (select 1 from public.notifications n where n.user_id = c.case_officer_id and n.link = '/companies/' || c.id
                    and n.kind = 'reminder' and n.created_at::date = current_date);
  get diagnostics n_next = row_count;

  -- documents expiring within the configured window (default 30 days)
  with ex as (update public.documents d set expiry_notified_at = now()
              where d.expires_on is not null and d.expires_on <= v_today + v_doc_days and d.expiry_notified_at is null and d.deleted_at is null
              returning d.*)
  insert into public.notifications (user_id, kind, title, body, link)
  select uploaded_by, 'document', 'Document expiring: ' || name, 'Expires ' || to_char(expires_on,'DD/MM/YYYY'), '/documents?doc=' || id
  from ex where uploaded_by is not null;
  get diagnostics n_doc = row_count;

  return jsonb_build_object('reminders', n_rem, 'overdue_tasks', n_task, 'escalations', n_esc, 'sla', n_sla,
                            'documents', n_doc, 'next_actions', n_next);
end $$;

-- ---------------------------------------------------------------------
-- Administration helpers
-- ---------------------------------------------------------------------
create or replace function public.record_login()
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null then return; end if;
  update public.profiles set last_seen_at = now() where id = auth.uid();
  perform private.write_audit('auth.login', 'profiles', auth.uid()::text, null, null,
                              jsonb_build_object('aal', auth.jwt() ->> 'aal'), null);
end $$;

create or replace function public.admin_user_sessions(p_user uuid)
returns table (session_id uuid, created_at timestamptz, updated_at timestamptz, user_agent text, ip text, aal text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_perm('manage_users');
  return query select s.id, s.created_at, s.updated_at, s.user_agent::text, s.ip::text, s.aal::text
               from auth.sessions s where s.user_id = p_user order by s.updated_at desc nulls last;
end $$;

create or replace function public.admin_revoke_sessions(p_user uuid, p_reason text)
returns int language plpgsql volatile security definer set search_path = '' as $$
declare n int;
begin
  perform private.require_perm('manage_users');
  if p_user <> auth.uid() and exists (select 1 from public.profiles p join public.roles r on r.id = p.role_id
                                      where p.id = p_user and r.key = 'super_admin') and not public.is_super_admin() then
    raise exception 'PERMISSION_DENIED' using errcode = '42501';
  end if;
  delete from auth.refresh_tokens where user_id::text = p_user::text;
  delete from auth.sessions where user_id = p_user;
  get diagnostics n = row_count;
  perform private.write_audit('auth.sessions_revoked', 'profiles', p_user::text, null, null, jsonb_build_object('sessions', n), null, p_reason);
  return n;
end $$;

create or replace function public.login_history(p_user uuid default null, p_limit int default 100)
returns setof public.audit_logs language sql stable security definer set search_path = '' as $$
  select * from public.audit_logs
  where action = 'auth.login' and (public.has_perm('manage_users') or public.has_perm('view_audit_logs') or actor_id = auth.uid())
    and (p_user is null or actor_id = p_user)
    and (p_user = auth.uid() or public.has_perm('manage_users') or public.has_perm('view_audit_logs'))
  order by id desc limit least(p_limit, 1000)
$$;

-- Restore archived records
create or replace function public.restore_record(p_table text, p_id uuid, p_reason text)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.require_perm('archive');
  if p_table not in ('companies','refund_applications','facilitators','service_providers','beneficiaries') then
    raise exception 'Unsupported table';
  end if;
  perform set_config('app.change_reason', p_reason, true);
  execute format('update public.%I set archived_at = null where id = $1', p_table) using p_id;
end $$;

-- Clear demo data (demo environment only; audit trail is preserved)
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

-- Allow bypass of append-only triggers only during demo clear (never audit_logs)
create or replace function private.block_mutation()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and tg_table_name <> 'audit_logs' and current_setting('app.demo_clear', true) = 'on' then
    return old;
  end if;
  raise exception 'IMMUTABLE: % rows cannot be modified or deleted', tg_table_name using errcode = '42501';
end $$;

-- pg_cron schedule (Supabase): every 15 minutes
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.schedule('refundpro-scheduled-jobs', '*/15 * * * *', 'select public.run_scheduled_jobs()');
    exception when others then raise notice 'pg_cron not scheduled: %', sqlerrm;
    end;
  end if;
end $$;
