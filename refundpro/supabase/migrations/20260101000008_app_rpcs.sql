-- =====================================================================
-- RefundPro :: 0008 Audited edits with a mandatory reason
-- SECURITY INVOKER: row-level security and all triggers still apply.
-- =====================================================================
create or replace function public.update_with_reason(p_table text, p_id uuid, p_patch jsonb, p_reason text)
returns void language plpgsql volatile security invoker set search_path = '' as $$
declare v_cols text; v_n int;
begin
  if p_table not in ('refund_applications','financial_allocations','companies','facilitator_assignments','provider_engagements',
                     'application_stages','facilitators','service_providers','bank_accounts','beneficiaries','documents','folders') then
    raise exception 'Table not editable through this function';
  end if;
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'A reason for the change is required'; end if;
  if exists (select 1 from jsonb_object_keys(p_patch) k where k in ('id','reference','created_by','created_at','company_id','application_id',
             'effective_kobo','computed_kobo','authorised_by','authorised_at','approved_by','approved_at')) then
    raise exception 'Protected field in update';
  end if;
  perform set_config('app.change_reason', p_reason, true);
  select string_agg(format('%I = r.%I', k, k), ', ') into v_cols from jsonb_object_keys(p_patch) k;
  if v_cols is null then return; end if;
  execute format('update public.%I t set %s from jsonb_populate_record(null::public.%I, $1) r where t.id = $2', p_table, v_cols, p_table)
    using p_patch, p_id;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'PERMISSION_DENIED: record not found or not editable' using errcode = '42501'; end if;
end $$;
grant execute on function public.update_with_reason(text, uuid, jsonb, text) to authenticated;

-- Allocation lines with basis amount, paid and outstanding (masked by permission)
create or replace view public.v_allocations as
select fa.*, public.paid_against('allocation_id', fa.id) as paid_kobo,
       fa.effective_kobo - public.paid_against('allocation_id', fa.id) as outstanding_kobo,
       case when fa.method = 'fixed' then null
            else private.basis_amount(a, fa.basis, fa.custom_basis_kobo) end as basis_kobo,
       coalesce((select sum(x.amount_kobo) from public.facilitator_assignments x where x.allocation_id = fa.id), 0)::bigint as distributed_kobo
from public.financial_allocations fa
join public.refund_applications a on a.id = fa.application_id
where public.can_company_finance(fa.company_id) and (not fa.is_confidential or public.has_perm('view_confidential_finance'));
grant select on public.v_allocations to authenticated;
