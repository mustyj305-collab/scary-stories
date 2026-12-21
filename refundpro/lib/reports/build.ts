/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SessionContext } from '../auth';
import type { Permission } from '../constants';
import { ALLOCATION_BASES, ALLOCATION_CATEGORIES, TXN_CATEGORIES, label } from '../constants';
import { formatDate, formatDateTime, todayLagos } from '../dates';
import { formatNaira } from '../money';
import { accountDisplay } from '../bank';
import type { Col, ReportData, Row, Section } from './types';

type R = Record<string, any>;
export interface TemplateConfig {
  key: string; name: string; description: string | null; confidential: boolean; requires_perm: Permission;
  header_text: string | null; footer_text: string | null; show_signatures: boolean; watermark: string | null;
  orientation: 'portrait' | 'landscape'; enabled: boolean;
}
export interface BuildCtx { s: SessionContext; supabase: SupabaseClient; params: URLSearchParams; names: Map<string, string> }
interface Built { title?: string; subtitle?: string; period?: string; sections: Section[]; approvedBy?: string | null; confidential?: boolean }

export class ReportError extends Error { constructor(message: string, public status = 400) { super(message); } }

/** Templates an external (client) user may generate; everything else is staff-only. */
export const CLIENT_TEMPLATES = new Set(['client_statement', 'third_party_progress']);

const ok = <T>(res: { data: T; error: { message: string } | null }): NonNullable<T> => {
  if (res.error) throw new ReportError(res.error.message, 500);
  return (res.data ?? []) as NonNullable<T>;
};
const uuid = (v: string | null) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
const day = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const need = (ctx: BuildCtx, k: string, what: string) => {
  const v = uuid(ctx.params.get(k));
  if (!v) throw new ReportError(`Choose ${what} for this report.`);
  return v;
};
const startOf = (d: string) => `${d}T00:00:00+01:00`;
const endOf = (d: string) => `${d}T23:59:59.999+01:00`;
function periodOf(ctx: BuildCtx) {
  const from = day(ctx.params.get('from')); const to = day(ctx.params.get('to'));
  return { from, to, label: from || to ? `${from ? formatDate(from) : 'Start'} – ${to ? formatDate(to) : formatDate(todayLagos())}` : 'All dates to ' + formatDate(todayLagos()) };
}
const money = (k: string, l: string, total = true): Col => ({ key: k, label: l, kind: 'money', total });
const txt = (k: string, l: string): Col => ({ key: k, label: l });
const nm = (ctx: BuildCtx, id: string | null | undefined) => (id ? ctx.names.get(id) ?? '—' : '—');
const cat = (c: string) => label(TXN_CATEGORIES, c);
const signed = (t: R) => (t.category === 'reversal' ? 'Reversal' : t.direction === 'credit' ? 'Receipt' : 'Payment');

// ---------------------------------------------------------------------------
// Shared fetchers
// ---------------------------------------------------------------------------
async function appFinancials(ctx: BuildCtx, id: string): Promise<R> {
  const { data } = await ctx.supabase.from('v_application_financials').select('*').eq('id', id).maybeSingle();
  if (!data) throw new ReportError('Application not found or you do not have financial access to this company.', 404);
  return data;
}
async function cashbook(ctx: BuildCtx, filter: (q: any) => any, opts: { account?: string | null } = {}): Promise<R[]> {
  let q = ctx.supabase.from('v_cashbook').select('*').order('txn_date').order('created_at').limit(10000);
  q = filter(q);
  const rows = ok(await q) as R[];
  // internal transfers appear once per side; keep one row per transaction unless a single account is selected
  return opts.account ? rows.filter((r) => r.account_id === opts.account) : rows.filter((r) => r.account_id === r.bank_account_id);
}
const txnRow = (ctx: BuildCtx, t: R, withBalance = false): Row => ({
  date: t.txn_date, reference: t.reference, type: signed(t), category: cat(t.category),
  party: t.direction === 'credit' ? t.sender_name : t.recipient_name, purpose: t.purpose, bank_ref: t.bank_reference,
  receipts: (withBalance ? t.effect_kobo > 0 : t.direction === 'credit') ? Math.abs(withBalance ? t.effect_kobo : t.amount_kobo) : null,
  payments: (withBalance ? t.effect_kobo < 0 : t.direction === 'debit') ? Math.abs(withBalance ? t.effect_kobo : t.amount_kobo) : null,
  charges: t.transfer_charges_kobo || null, balance: withBalance ? t.running_balance_kobo : null, status: t.verification_status,
  recorded_by: nm(ctx, t.recorded_by),
});
const TXN_COLS = (withBalance: boolean): Col[] => [
  { key: 'date', label: 'Date', kind: 'datetime' }, txt('reference', 'Txn ID'), txt('category', 'Category'), txt('party', 'Sender / recipient'),
  txt('purpose', 'Purpose'), txt('bank_ref', 'Bank ref'), money('receipts', 'Receipts (Cr)'), money('payments', 'Payments (Dr)'), money('charges', 'Charges'),
  ...(withBalance ? [money('balance', 'Running balance', false)] : []), txt('status', 'Verification'),
];

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------
const B: Record<string, (ctx: BuildCtx) => Promise<Built>> = {
  async executive_summary(ctx) {
    const { from, to, label: period } = periodOf(ctx);
    const company = uuid(ctx.params.get('company_id'));
    const filt = { date_from: from, date_to: to, company_id: company };
    const sum = ok(await ctx.supabase.rpc('dashboard_summary', { p: filt })) as R;
    let q = ctx.supabase.from('v_application_financials').select('*').is('archived_at', null);
    if (company) q = q.eq('company_id', company);
    const apps = ok(await q) as R[];
    const by = new Map<string, R>();
    for (const a of apps) {
      const r = by.get(a.company_id) ?? { company: a.company_name, cases: 0, approved: 0, received: 0, client: 0, paid: 0, outstanding: 0, unallocated: 0 };
      r.cases++; r.approved += a.approved_kobo; r.received += a.received_kobo; r.client += a.client_kobo; r.paid += a.total_paid_kobo;
      r.outstanding += a.outstanding_kobo; if (a.received_kobo > 0) r.unallocated += Math.max(a.unallocated_kobo, 0);
      by.set(a.company_id, r);
    }
    const m = (k: string) => formatNaira(Number(sum[k] ?? 0));
    return {
      period,
      sections: [
        { type: 'kv', heading: 'Portfolio', items: [['Registered companies', String(sum.companies)], ['Active refund cases', String(sum.active_cases)], ['Total cases in scope', String(sum.total_cases)]] },
        { type: 'kv', heading: 'Refund pipeline', items: [['Total available tax credit', m('available_credit')], ['Total amount applied for', m('applied')], ['Total approved refund', m('approved')], ['Total amount received', m('received')], ['Outstanding receivables (approved, not received)', m('outstanding_receivables')]] },
        { type: 'kv', heading: 'Allocations & obligations', items: [['Client entitlement', m('client_entitlement')], ['Authorised RARD allocations', m('rard_authorised')], ['Authorised auditor fees', m('auditor_authorised')], ['External facilitator fees', m('external_fac')], ['Internal facilitator fees', m('internal_fac')], ['Operational expenses (cashbook)', m('operational_expenses')], ['Total disbursed', m('disbursed')], ['Outstanding payments', m('outstanding_payments')], ['Unallocated funds (held, not profit)', m('unallocated')]] },
        { type: 'kv', heading: 'Cash & results', items: [['Calculated bank balance', m('bank_balance')], ['Last reconciled bank balance', m('reconciled_balance')], ['Company revenue', m('revenue')], ['Net profit after expenses', m('net_profit')]] },
        { type: 'table', heading: 'By company', totals: true, columns: [txt('company', 'Company'), { key: 'cases', label: 'Cases', kind: 'int', total: true }, money('approved', 'Approved'), money('received', 'Received'), money('client', 'Client entitlement'), money('paid', 'Paid out'), money('outstanding', 'Outstanding'), money('unallocated', 'Unallocated')], rows: [...by.values()].sort((a, b) => b.received - a.received) },
      ],
    };
  },

  async internal_financial(ctx) {
    const company = uuid(ctx.params.get('company_id'));
    let q = ctx.supabase.from('v_application_financials').select('*').is('archived_at', null).order('company_name');
    if (company) q = q.eq('company_id', company);
    if (ctx.params.get('year')) q = q.eq('tax_year', Number(ctx.params.get('year')));
    const apps = ok(await q) as R[];
    const ids = apps.map((a) => a.id);
    const lines = ids.length ? ok(await ctx.supabase.from('v_allocations').select('*').in('application_id', ids).neq('status', 'cancelled').order('sort')) as R[] : [];
    const internal = ok(await ctx.supabase.from('v_facilitator_statement').select('*').eq('category', 'internal')) as R[];
    const ref = new Map(apps.map((a) => [a.id, `${a.reference} · ${a.company_name}`]));
    return {
      sections: [
        { type: 'table', heading: 'Application financial position', totals: true, columns: [txt('reference', 'Application'), txt('company_name', 'Company'), money('received_kobo', 'Received'), money('client_kobo', 'Client'), money('rard_kobo', 'RARD'), money('auditor_kobo', 'Auditors'), money('external_fac_kobo', 'Ext. facilitators'), money('internal_fac_kobo', 'Int. facilitators'), money('operational_kobo', 'Operational'), money('other_deduction_kobo', 'Other'), money('retained_kobo', 'Retained'), money('total_paid_kobo', 'Paid'), money('outstanding_kobo', 'Outstanding'), money('unallocated_kobo', 'Unallocated'), money('revenue_kobo', 'Revenue'), money('net_profit_kobo', 'Net profit')], rows: apps },
        { type: 'table', heading: 'Allocation lines (all, including confidential)', totals: true, columns: [txt('app', 'Application'), txt('label', 'Line'), txt('category', 'Category'), txt('basis', 'Basis'), { key: 'percentage', label: '%', kind: 'pct' }, money('effective_kobo', 'Amount'), money('paid_kobo', 'Paid'), money('outstanding_kobo', 'Outstanding'), txt('status', 'Status'), txt('override_reason', 'Override reason')],
          rows: lines.map((l) => ({ ...l, app: ref.get(l.application_id), category: label(ALLOCATION_CATEGORIES, l.category), basis: label(ALLOCATION_BASES, l.basis), percentage: l.method === 'percentage' ? Number(l.percentage) : null })) },
        { type: 'table', heading: 'Internal facilitator distribution', totals: true, columns: [txt('full_name', 'Beneficiary'), txt('company_name', 'Company'), txt('application_reference', 'Application'), txt('distribution_method', 'Method'), money('earned_kobo', 'Earned'), money('paid_kobo', 'Paid'), money('outstanding_kobo', 'Outstanding'), { key: 'last_payment_date', label: 'Last paid', kind: 'date' }], rows: internal },
        { type: 'text', heading: 'Basis of preparation', text: 'Figures come from the single financial ledger. Unallocated funds are held and are never treated as profit. Revenue and profit are recognised only for applications whose refund has been received.' },
      ],
    };
  },

  async client_statement(ctx) {
    const id = need(ctx, 'application_id', 'an application');
    let a: R; let deductions: { label: string; amount_kobo: number; basis: string; percentage: number | null }[]; let payments: R[];
    if (!ctx.s.isStaff) {
      const rows = ok(await ctx.supabase.rpc('client_applications')) as R[];
      a = rows.find((r) => r.application_id === id) as R;
      if (!a) throw new ReportError('Application not found.', 404);
      if (!a.show_finance) throw new ReportError('Financial statements are not enabled for your access. Please contact your case officer.', 403);
      deductions = a.disclosed_deductions ?? [];
      payments = ok(await ctx.supabase.rpc('client_payments', { p_application: id })) as R[];
    } else {
      const f = await appFinancials(ctx, id);
      const lines = ok(await ctx.supabase.from('financial_allocations').select('label, effective_kobo, basis, percentage, method, disclose_to_client, is_confidential, category, sort').eq('application_id', id).neq('status', 'cancelled').order('sort')) as R[];
      const { data: app } = await ctx.supabase.from('refund_applications').select('verified_amount_kobo, tax_period').eq('id', id).single();
      a = { company_name: f.company_name, reference: f.reference, tax_year: f.tax_year, tax_period: app?.tax_period, verified_credit_kobo: app?.verified_amount_kobo ?? f.available_kobo, applied_kobo: f.applied_kobo, approved_kobo: f.approved_kobo, received_kobo: f.received_kobo, service_charges_kobo: f.fund_base_kobo - f.client_kobo, net_client_entitlement_kobo: f.client_kobo, paid_to_client_kobo: f.client_paid_kobo, outstanding_client_kobo: f.client_kobo - f.client_paid_kobo, current_stage: f.current_stage_name, submission_date: f.submission_date, expected_next_action: f.expected_next_action, next_action_date: f.next_action_date };
      deductions = lines.filter((l) => l.disclose_to_client && !l.is_confidential && l.category !== 'client').map((l) => ({ label: l.label, amount_kobo: l.effective_kobo, basis: l.basis, percentage: l.method === 'percentage' ? Number(l.percentage) : null }));
      payments = (ok(await ctx.supabase.from('transactions').select('txn_date, reference, amount_kobo, payment_method, status, category, allocation_id, financial_allocations!inner(category, application_id)').eq('financial_allocations.application_id', id).eq('financial_allocations.category', 'client').order('txn_date')) as R[])
        .map((t) => ({ txn_date: t.txn_date, reference: t.reference, amount_kobo: t.category === 'reversal' ? -t.amount_kobo : t.amount_kobo, method: t.payment_method, status: t.category === 'reversal' ? 'reversed' : t.status }));
    }
    const disclosed = deductions.reduce((s, d) => s + Number(d.amount_kobo), 0);
    const other = Number(a.service_charges_kobo) - disclosed;
    const dedRows: Row[] = deductions.map((d) => ({ label: d.label, basis: label(ALLOCATION_BASES, d.basis), pct: d.percentage, amount: d.amount_kobo }));
    if (other !== 0) dedRows.push({ label: other > 0 ? 'Other agreed service charges' : 'Funds not yet allocated', basis: 'Per service agreement', pct: null, amount: other });
    return {
      title: `Client Refund Statement — ${a.company_name}`,
      subtitle: `Application ${a.reference} · Tax year ${a.tax_year}${a.tax_period ? ` (${a.tax_period})` : ''}`,
      period: `As at ${formatDate(todayLagos())}`,
      sections: [
        { type: 'kv', heading: 'Refund summary', items: [['Verified tax credit', formatNaira(a.verified_credit_kobo)], ['Amount applied for', formatNaira(a.applied_kobo)], ['Approved refund', formatNaira(a.approved_kobo)], ['Refund received', formatNaira(a.received_kobo)]] },
        { type: 'table', heading: 'Agreed service charges and disclosed deductions', totals: true, columns: [txt('label', 'Charge'), txt('basis', 'Calculation basis'), { key: 'pct', label: 'Rate', kind: 'pct' }, money('amount', 'Amount')], rows: dedRows, note: 'Charges are as set out in your service agreement. Total charges equal the refund base less your net entitlement.' },
        { type: 'kv', heading: 'Your entitlement', items: [['Net client entitlement', formatNaira(a.net_client_entitlement_kobo)], ['Paid to you', formatNaira(a.paid_to_client_kobo)], ['Balance outstanding to you', formatNaira(a.outstanding_client_kobo)]] },
        { type: 'table', heading: 'Payments to you', totals: true, columns: [{ key: 'txn_date', label: 'Date', kind: 'date' }, txt('reference', 'Payment reference'), txt('method', 'Method'), txt('status', 'Status'), money('amount_kobo', 'Amount')], rows: payments },
        { type: 'kv', heading: 'Progress', items: [['Current stage', a.current_stage ?? '—'], ['Submitted', formatDate(a.submission_date)], ['Expected next action', a.expected_next_action ?? '—'], ['Next action date', formatDate(a.next_action_date)]] },
      ],
    };
  },

  async third_party_progress(ctx) {
    const id = need(ctx, 'application_id', 'an application');
    let head: R; let stages: R[];
    if (!ctx.s.isStaff) {
      const rows = ok(await ctx.supabase.rpc('client_applications')) as R[];
      head = rows.find((r) => r.application_id === id) as R;
      if (!head) throw new ReportError('Application not found.', 404);
      stages = (ok(await ctx.supabase.rpc('client_timeline', { p_application: id })) as R[]);
    } else {
      const { data } = await ctx.supabase.from('v_applications_basic').select('*').eq('id', id).maybeSingle();
      if (!data) throw new ReportError('Application not found.', 404);
      head = { ...data, current_stage: data.current_stage_name };
      stages = (ok(await ctx.supabase.from('v_application_stages').select('stage_no, stage_name, status, start_date, actual_completion_date').eq('application_id', id).order('stage_no')) as R[])
        .map((s) => ({ ...s, completed_on: s.actual_completion_date }));
    }
    return {
      title: `Third-Party Progress Report — ${head.company_name}`, subtitle: `Application ${head.reference} · Tax year ${head.tax_year}`,
      period: `As at ${formatDate(todayLagos())}`,
      sections: [
        { type: 'kv', items: [['Current stage', head.current_stage ?? '—'], ['Case status', head.status], ['Submitted', formatDate(head.submission_date)], ['Expected next action', head.expected_next_action ?? '—'], ['Next action date', formatDate(head.next_action_date)]] },
        { type: 'table', heading: 'Processing stages', columns: [{ key: 'stage_no', label: 'No.', kind: 'int' }, txt('stage_name', 'Stage'), txt('status', 'Status'), { key: 'start_date', label: 'Started', kind: 'date' }, { key: 'completed_on', label: 'Completed', kind: 'date' }], rows: stages.map((s) => ({ ...s, status: String(s.status).replace(/_/g, ' ') })) },
        { type: 'text', text: 'This report shows processing progress only and contains no financial information.' },
      ],
    };
  },

  async company_breakdown(ctx) {
    const id = need(ctx, 'application_id', 'an application');
    const f = await appFinancials(ctx, id);
    const [lines, fac, eng] = await Promise.all([
      ctx.supabase.from('v_allocations').select('*').eq('application_id', id).neq('status', 'cancelled').order('sort'),
      ctx.supabase.from('v_facilitator_statement').select('*').eq('application_id', id),
      ctx.supabase.from('v_engagement_statement').select('*').eq('application_id', id),
    ]);
    const clearance = ctx.s.can('view_confidential_finance');
    return {
      title: `Company Financial Breakdown — ${f.company_name}`, subtitle: `Application ${f.reference} · Tax year ${f.tax_year} · Stage ${f.current_stage_no}: ${f.current_stage_name}`,
      period: `As at ${formatDate(todayLagos())}`,
      sections: [
        { type: 'kv', heading: 'Refund figures', items: [['A. Available tax credit', formatNaira(f.available_kobo)], ['B. Amount applied for', formatNaira(f.applied_kobo)], ['C. Approved refund', formatNaira(f.approved_kobo)], ['D. Actual amount received', formatNaira(f.received_kobo)], ['E. Client agreed percentage', `${Number(f.client_percentage).toFixed(2)}%`], ['F. Client entitlement', formatNaira(f.client_kobo)], ['M. Outstanding balance', formatNaira(f.outstanding_kobo)], ['N. Unallocated balance (held, not profit)', formatNaira(f.unallocated_kobo)], ...(clearance ? [['O. Company revenue', formatNaira(f.revenue_kobo)], ['P. Net profit', formatNaira(f.net_profit_kobo)]] as [string, string][] : [])] },
        { type: 'table', heading: 'Allocations', totals: true, columns: [txt('label', 'Line'), txt('category', 'Category'), txt('basis', 'Calculation basis'), money('basis_kobo', 'Basis amount', false), { key: 'pct', label: '%', kind: 'pct' }, money('computed_kobo', 'Calculated'), money('effective_kobo', 'Effective'), money('paid_kobo', 'Paid'), money('outstanding_kobo', 'Outstanding'), txt('status', 'Status'), txt('override_reason', 'Override reason')],
          rows: (ok(lines) as R[]).map((l) => ({ ...l, category: label(ALLOCATION_CATEGORIES, l.category), basis: label(ALLOCATION_BASES, l.basis), pct: l.method === 'percentage' ? Number(l.percentage) : null })),
          note: clearance ? undefined : 'Confidential internal lines are not itemised for your access level; totals elsewhere include them.' },
        { type: 'table', heading: 'Facilitator shares', totals: true, columns: [txt('full_name', 'Facilitator'), txt('category', 'Category'), txt('distribution_method', 'Method'), { key: 'share_percentage', label: 'Share %', kind: 'pct' }, money('earned_kobo', 'Earned'), money('paid_kobo', 'Paid'), money('outstanding_kobo', 'Outstanding')], rows: ok(fac) as R[] },
        { type: 'table', heading: 'Auditors & professional engagements', totals: true, columns: [txt('reference', 'Ref'), txt('provider_name', 'Provider'), txt('service_description', 'Service'), txt('approval_status', 'Approval'), txt('compliance_status', 'Compliance'), money('agreed_fee_kobo', 'Agreed fee'), money('paid_kobo', 'Paid'), money('outstanding_kobo', 'Outstanding')], rows: ok(eng) as R[] },
      ],
    };
  },

  async facilitator_statement(ctx) {
    const id = need(ctx, 'facilitator_id', 'a facilitator');
    const { data: fac } = await ctx.supabase.from('facilitators').select('*').eq('id', id).maybeSingle();
    if (!fac) throw new ReportError('Facilitator not found.', 404);
    const rows = ok(await ctx.supabase.from('v_facilitator_statement').select('*').eq('facilitator_id', id).order('company_name')) as R[];
    const ids = rows.map((r) => r.assignment_id);
    const pays = ids.length ? await cashbook(ctx, (q) => q.in('facilitator_assignment_id', ids)) : [];
    return {
      title: `Facilitator Payment Statement — ${fac.full_name}`, subtitle: `${fac.reference} · ${String(fac.category).replace(/_/g, ' ')}${fac.bank_name ? ` · ${fac.bank_name} ${accountDisplay(null, fac.account_number_last4, false)}` : ''}`,
      period: `As at ${formatDate(todayLagos())}`, confidential: fac.is_confidential,
      sections: [
        { type: 'table', heading: 'Earnings by company', totals: true, columns: [txt('company_name', 'Company'), txt('application_reference', 'Application'), txt('distribution_method', 'Method'), { key: 'share_percentage', label: 'Share %', kind: 'pct' }, money('earned_kobo', 'Earned'), money('paid_kobo', 'Paid'), money('outstanding_kobo', 'Outstanding'), { key: 'last_payment_date', label: 'Last paid', kind: 'date' }, txt('last_payment_reference', 'Last payment ref')], rows },
        { type: 'table', heading: 'Payments (instalments)', totals: true, columns: [{ key: 'date', label: 'Date', kind: 'date' }, txt('reference', 'Txn ID'), txt('type', 'Type'), txt('bank_ref', 'Bank ref'), txt('purpose', 'Purpose'), money('amt', 'Amount')], rows: pays.map((t) => ({ ...txnRow(ctx, t), amt: t.category === 'reversal' ? -t.amount_kobo : t.amount_kobo })) },
      ],
    };
  },

  async auditor_statement(ctx) {
    const id = need(ctx, 'provider_id', 'an auditor or service provider');
    const { data: p } = await ctx.supabase.from('service_providers').select('*').eq('id', id).maybeSingle();
    if (!p) throw new ReportError('Provider not found.', 404);
    const rows = ok(await ctx.supabase.from('v_engagement_statement').select('*').eq('provider_id', id).order('created_at')) as R[];
    const ids = rows.map((r) => r.id);
    const pays = ids.length ? await cashbook(ctx, (q) => q.in('engagement_id', ids)) : [];
    return {
      title: `Auditor Payment Statement — ${p.name}`, subtitle: `${p.reference} · ${String(p.provider_type).replace(/_/g, ' ')}${p.is_government ? ' · Government body (official channel payments only)' : ''}`,
      period: `As at ${formatDate(todayLagos())}`,
      sections: [
        { type: 'table', heading: 'Engagements', totals: true, columns: [txt('reference', 'Ref'), txt('company_name', 'Company'), txt('service_description', 'Service'), txt('calculation_basis', 'Basis'), txt('invoice_number', 'Invoice'), txt('approval_status', 'Approval'), txt('compliance_status', 'Compliance'), money('agreed_fee_kobo', 'Agreed fee'), money('paid_kobo', 'Paid'), money('outstanding_kobo', 'Outstanding')], rows },
        { type: 'table', heading: 'Payments', totals: true, columns: [{ key: 'date', label: 'Date', kind: 'date' }, txt('reference', 'Txn ID'), txt('type', 'Type'), txt('bank_ref', 'Bank ref'), txt('purpose', 'Purpose'), money('amt', 'Amount')], rows: pays.map((t) => ({ ...txnRow(ctx, t), amt: t.category === 'reversal' ? -t.amount_kobo : t.amount_kobo })) },
      ],
    };
  },

  async bank_transactions(ctx) {
    const { from, to, label: period } = periodOf(ctx);
    const account = uuid(ctx.params.get('bank_account_id'));
    const rows = await cashbook(ctx, (q) => {
      if (account) q = q.eq('account_id', account);
      if (from) q = q.gte('txn_date', startOf(from));
      if (to) q = q.lte('txn_date', endOf(to));
      if (ctx.params.get('category')) q = q.eq('category', ctx.params.get('category'));
      if (uuid(ctx.params.get('company_id'))) q = q.eq('company_id', ctx.params.get('company_id'));
      return q;
    }, { account });
    let subtitle = 'All registered bank accounts. Internal transfers between registered accounts are shown once and are not income or expense.';
    if (account) { const { data: b } = await ctx.supabase.from('v_bank_balances').select('*').eq('id', account).maybeSingle(); if (b) subtitle = `${b.bank_name} · ${b.account_name} ••${b.account_number_last4 ?? ''}`; }
    return { period, subtitle, sections: [{ type: 'table', totals: true, columns: TXN_COLS(!!account), rows: rows.map((t) => txnRow(ctx, t, !!account)) }] };
  },

  async daily_cashbook(ctx) {
    const d = day(ctx.params.get('from')) ?? todayLagos();
    const only = uuid(ctx.params.get('bank_account_id'));
    let bq = ctx.supabase.from('v_bank_balances').select('*').order('bank_name');
    if (only) bq = bq.eq('id', only);
    const banks = ok(await bq) as R[];
    const sections: Section[] = [];
    const summary: Row[] = [];
    for (const b of banks) {
      const all = await cashbook(ctx, (q) => q.eq('account_id', b.id).lte('txn_date', endOf(d)), { account: b.id });
      const before = all.filter((t) => t.txn_date < startOf(d) && new Date(t.txn_date) < new Date(startOf(d)));
      const today = all.filter((t) => new Date(t.txn_date) >= new Date(startOf(d)));
      const opening = before.length ? before[before.length - 1].running_balance_kobo : b.opening_balance_kobo;
      const receipts = today.filter((t) => t.effect_kobo > 0).reduce((s, t) => s + t.effect_kobo, 0);
      const payments = today.filter((t) => t.effect_kobo < 0).reduce((s, t) => s - t.effect_kobo, 0);
      const closing = opening + receipts - payments;
      const name = `${b.bank_name} ••${b.account_number_last4 ?? ''}`;
      summary.push({ account: name, opening, receipts, payments, closing });
      sections.push({ type: 'table', heading: name, totals: true, columns: TXN_COLS(true), rows: today.map((t) => txnRow(ctx, t, true)), note: `Opening ${formatNaira(opening)} · Closing ${formatNaira(closing)}` });
    }
    return { period: formatDate(d), sections: [{ type: 'table', heading: 'Summary', totals: true, columns: [txt('account', 'Account'), money('opening', 'Opening balance'), money('receipts', 'Receipts'), money('payments', 'Payments'), money('closing', 'Closing balance')], rows: summary }, ...sections] };
  },

  async monthly_financial(ctx) {
    const month = /^\d{4}-\d{2}$/.test(ctx.params.get('month') ?? '') ? ctx.params.get('month')! : todayLagos().slice(0, 7);
    const [y, m] = month.split('-').map(Number);
    const from = `${month}-01`; const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const rows = await cashbook(ctx, (q) => q.gte('txn_date', startOf(from)).lte('txn_date', endOf(to)));
    const origCat = new Map<string, string>();
    const revIds = rows.filter((r) => r.reversal_of).map((r) => r.reversal_of);
    if (revIds.length) for (const o of ok(await ctx.supabase.from('transactions').select('id, category').in('id', revIds)) as R[]) origCat.set(o.id, o.category);
    const byCat = new Map<string, { inflow: number; outflow: number; count: number }>();
    let charges = 0;
    for (const t of rows) {
      const c = t.category === 'reversal' ? origCat.get(t.reversal_of) ?? 'other_expenses' : t.category;
      if (c === 'internal_transfer') continue;
      const e = byCat.get(c) ?? { inflow: 0, outflow: 0, count: 0 };
      const amt = t.amount_kobo;
      if (t.direction === 'credit') e.inflow += amt; else e.outflow += amt;
      e.count++; charges += t.category === 'reversal' ? 0 : t.transfer_charges_kobo;
      byCat.set(c, e);
    }
    // a reversal of a debit is a credit row; net them so categories show net movement
    const catRows: Row[] = [...byCat.entries()].map(([c, v]) => ({ category: cat(c), count: v.count, inflow: v.inflow, outflow: v.outflow, net: v.inflow - v.outflow }));
    const refunds = rows.filter((t) => t.category === 'refund_received');
    const inflow = catRows.reduce((s, r) => s + Number(r.inflow), 0); const outflow = catRows.reduce((s, r) => s + Number(r.outflow), 0);
    return {
      period: new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1))),
      sections: [
        { type: 'kv', heading: 'Summary', items: [['Total inflows (excl. internal transfers)', formatNaira(inflow)], ['Total outflows (excl. internal transfers)', formatNaira(outflow)], ['Transfer charges', formatNaira(charges)], ['Net cash movement', formatNaira(inflow - outflow - charges)], ['Refunds received', `${refunds.length} · ${formatNaira(refunds.reduce((s, t) => s + t.amount_kobo, 0))}`]] },
        { type: 'table', heading: 'By category', totals: true, columns: [txt('category', 'Category'), { key: 'count', label: 'Txns', kind: 'int', total: true }, money('inflow', 'Inflows'), money('outflow', 'Outflows'), money('net', 'Net')], rows: catRows },
        { type: 'table', heading: 'Refunds received', totals: true, columns: [{ key: 'date', label: 'Date', kind: 'date' }, txt('reference', 'Txn ID'), txt('party', 'From'), txt('purpose', 'Purpose'), money('receipts', 'Amount')], rows: refunds.map((t) => txnRow(ctx, t)) },
      ],
    };
  },

  async outstanding_payments(ctx) {
    const company = uuid(ctx.params.get('company_id'));
    let al = ctx.supabase.from('v_allocations').select('*, refund_applications(reference), companies(name)').eq('status', 'authorised').gt('outstanding_kobo', 0).neq('category', 'company_retained');
    let fa = ctx.supabase.from('v_facilitator_statement').select('*').gt('outstanding_kobo', 0);
    let en = ctx.supabase.from('v_engagement_statement').select('*').eq('approval_status', 'approved').gt('outstanding_kobo', 0);
    let pr = ctx.supabase.from('payment_requests').select('*, companies(name)').in('status', ['approved', 'processing']);
    if (company) { al = al.eq('company_id', company); fa = fa.eq('company_id', company); en = en.eq('company_id', company); pr = pr.eq('company_id', company); }
    const [a, f, e, p] = await Promise.all([al, fa, en, pr]);
    return {
      period: `As at ${formatDate(todayLagos())}`,
      sections: [
        { type: 'table', heading: 'Authorised allocations not fully paid', totals: true, columns: [txt('company', 'Company'), txt('app', 'Application'), txt('label', 'Allocation'), txt('category', 'Category'), money('effective_kobo', 'Authorised'), money('paid_kobo', 'Paid'), money('outstanding_kobo', 'Outstanding')], rows: (ok(a) as R[]).map((l) => ({ ...l, company: l.companies?.name, app: l.refund_applications?.reference, category: label(ALLOCATION_CATEGORIES, l.category) })) },
        { type: 'table', heading: 'Facilitators', totals: true, columns: [txt('full_name', 'Facilitator'), txt('company_name', 'Company'), txt('application_reference', 'Application'), money('earned_kobo', 'Earned'), money('paid_kobo', 'Paid'), money('outstanding_kobo', 'Outstanding')], rows: ok(f) as R[] },
        { type: 'table', heading: 'Auditors & service providers', totals: true, columns: [txt('provider_name', 'Provider'), txt('company_name', 'Company'), txt('reference', 'Engagement'), money('agreed_fee_kobo', 'Agreed fee'), money('paid_kobo', 'Paid'), money('outstanding_kobo', 'Outstanding')], rows: ok(e) as R[] },
        { type: 'table', heading: 'Approved payment requests awaiting payment', totals: true, columns: [txt('reference', 'Request'), txt('beneficiary_name', 'Beneficiary'), txt('company', 'Company'), txt('purpose', 'Purpose'), txt('status', 'Status'), { key: 'final_approved_at', label: 'Approved', kind: 'date' }, money('amount_kobo', 'Amount')], rows: (ok(p) as R[]).map((r) => ({ ...r, company: r.companies?.name })) },
      ],
    };
  },

  async application_status(ctx) {
    const fin = ctx.s.can('view_confidential_finance') || ctx.s.can('view');
    let q = ctx.supabase.from('v_applications_basic').select('*').is('archived_at', null).order('company_name');
    if (ctx.params.get('status')) q = q.eq('status', ctx.params.get('status'));
    if (uuid(ctx.params.get('company_id'))) q = q.eq('company_id', ctx.params.get('company_id'));
    if (ctx.params.get('year')) q = q.eq('tax_year', Number(ctx.params.get('year')));
    const apps = ok(await q) as R[];
    const ids = apps.map((a) => a.id);
    const [fins, stages] = await Promise.all([
      fin && ids.length ? ctx.supabase.from('v_application_financials').select('id, approved_kobo, received_kobo, payment_status').in('id', ids) : Promise.resolve({ data: [] as R[], error: null }),
      ids.length ? ctx.supabase.from('v_application_stages').select('application_id, stage_no, status, start_date, expected_completion_date, days_spent, is_overdue').in('application_id', ids) : Promise.resolve({ data: [] as R[], error: null }),
    ]);
    const fm = new Map((ok(fins) as R[]).map((f) => [f.id, f]));
    const sm = new Map((ok(stages) as R[]).map((s) => [`${s.application_id}:${s.stage_no}`, s]));
    return {
      period: `As at ${formatDate(todayLagos())}`,
      sections: [{ type: 'table', totals: true, columns: [txt('reference', 'Application'), txt('company_name', 'Company'), { key: 'tax_year', label: 'Year', kind: 'int' }, txt('stage', 'Current stage'), txt('stage_status', 'Stage status'), { key: 'days', label: 'Days at stage', kind: 'int' }, { key: 'expected', label: 'Expected', kind: 'date' }, txt('status', 'Case status'), txt('officer', 'Officer'), txt('next', 'Next action'), { key: 'next_action_date', label: 'Next date', kind: 'date' }, money('approved', 'Approved'), money('received', 'Received'), txt('payment', 'Payment')],
        rows: apps.map((a) => { const st = sm.get(`${a.id}:${a.current_stage_no}`); const f = fm.get(a.id); return { ...a, stage: `${a.current_stage_no}. ${a.current_stage_name}`, stage_status: `${String(st?.status ?? '').replace(/_/g, ' ')}${st?.is_overdue ? ' (overdue)' : ''}`, days: st?.days_spent, expected: st?.expected_completion_date, officer: nm(ctx, a.assigned_officer_id), next: a.expected_next_action, approved: f?.approved_kobo ?? null, received: f?.received_kobo ?? null, payment: f?.payment_status?.replace(/_/g, ' ') ?? '' }; }) }],
    };
  },

  async payment_voucher(ctx) {
    const prId = uuid(ctx.params.get('payment_request_id'));
    const txId = uuid(ctx.params.get('transaction_id'));
    let req: R | null = null; let txn: R | null = null;
    if (prId) req = (await ctx.supabase.from('payment_requests').select('*, companies(name), refund_applications(reference)').eq('id', prId).maybeSingle()).data;
    if (txId) txn = (await ctx.supabase.from('v_cashbook').select('*').eq('id', txId).maybeSingle()).data;
    if (!req && txn?.payment_request_id) req = (await ctx.supabase.from('payment_requests').select('*, companies(name), refund_applications(reference)').eq('id', txn.payment_request_id).maybeSingle()).data;
    if (!txn && req?.paid_transaction_id) txn = (await ctx.supabase.from('v_cashbook').select('*').eq('id', req.paid_transaction_id).maybeSingle()).data;
    if (!req && !txn) throw new ReportError('Payment not found or not accessible.', 404);
    if (req && !['approved', 'processing', 'paid', 'reconciled'].includes(req.status)) throw new ReportError('A payment voucher can only be issued for an approved payment request.');
    const approvals = req ? ok(await ctx.supabase.from('payment_approvals').select('*').eq('request_id', req.id).eq('round', req.submission_round).order('level')) as R[] : [];
    const canBank = ctx.s.can('view_confidential_finance') || ctx.s.can('manage_bank_transactions');
    const items: [string, string][] = [
      ['Voucher for', req ? `Payment request ${req.reference}` : `Transaction ${txn!.reference}`],
      ['Beneficiary', req?.beneficiary_name ?? txn?.recipient_name ?? '—'],
      ['Bank', [req?.bank_name ?? txn?.recipient_bank, req?.account_name].filter(Boolean).join(' · ') || '—'],
      ['Account number', req ? accountDisplay(req.account_number_enc, req.account_number_last4, canBank) : txn?.recipient_account_last4 ? `••••${txn.recipient_account_last4}` : '—'],
      ['Amount', formatNaira(req?.amount_kobo ?? txn?.amount_kobo)],
      ['Purpose', req?.purpose ?? txn?.purpose ?? '—'],
      ['Category', cat(req?.category ?? txn?.category)],
      ['Company / case', [req?.companies?.name, req?.refund_applications?.reference].filter(Boolean).join(' · ') || '—'],
      ['Requested by', nm(ctx, req?.requested_by ?? txn?.initiated_by)],
      ['Approved by', nm(ctx, req?.final_approved_by ?? txn?.approved_by)],
      ['Approval date', formatDateTime(req?.final_approved_at)],
    ];
    if (txn) items.push(['Paid on', formatDateTime(txn.txn_date)], ['Transaction ID', txn.reference], ['Bank reference / session ID', [txn.bank_reference, txn.session_id].filter(Boolean).join(' / ') || '—'], ['Method', txn.payment_method ?? '—']);
    return {
      title: `Payment Voucher ${req?.reference ?? txn?.reference}`, period: formatDate(txn?.txn_date ?? req?.final_approved_at ?? todayLagos()),
      approvedBy: nm(ctx, req?.final_approved_by ?? txn?.approved_by), confidential: !!(req?.is_confidential || txn?.is_confidential),
      sections: [
        { type: 'kv', heading: 'Payment details', items },
        { type: 'table', heading: 'Approval trail', columns: [{ key: 'level', label: 'Level', kind: 'int' }, txt('approver', 'Approver'), txt('decision', 'Decision'), txt('comments', 'Comments'), { key: 'decided_at', label: 'Date', kind: 'datetime' }], rows: approvals.map((a) => ({ ...a, approver: nm(ctx, a.approver_id) })) },
      ],
    };
  },

  async payment_receipt(ctx) {
    const id = need(ctx, 'transaction_id', 'a transaction');
    const { data: t } = await ctx.supabase.from('v_cashbook').select('*').eq('id', id).maybeSingle();
    if (!t) throw new ReportError('Transaction not found or not accessible.', 404);
    if (t.status !== 'posted' && t.category !== 'reversal') throw new ReportError('Receipts are only issued for posted transactions.');
    const { data: acct } = await ctx.supabase.from('v_bank_balances').select('bank_name, account_name, account_number_last4').eq('id', t.bank_account_id).maybeSingle();
    const { data: co } = t.company_id ? await ctx.supabase.from('companies').select('name').eq('id', t.company_id).maybeSingle() : { data: null };
    const isIn = t.direction === 'credit';
    return {
      title: `${t.category === 'reversal' ? 'Reversal Confirmation' : isIn ? 'Payment Receipt' : 'Payment Confirmation'} ${t.reference}`, period: formatDate(t.txn_date),
      confidential: t.is_confidential, approvedBy: nm(ctx, t.approved_by),
      sections: [{ type: 'kv', items: [
        ['Transaction ID', t.reference], ['Date & time', formatDateTime(t.txn_date)], ['Type', `${signed(t)} · ${cat(t.category)}`],
        ['Amount', formatNaira(t.amount_kobo)], ['Transfer charges', formatNaira(t.transfer_charges_kobo)],
        [isIn ? 'Received from' : 'Paid to', (isIn ? t.sender_name : t.recipient_name) ?? '—'],
        ...(!isIn ? [['Recipient bank', [t.recipient_bank, t.recipient_account_last4 ? `••••${t.recipient_account_last4}` : null].filter(Boolean).join(' ') || '—']] as [string, string][] : []),
        [isIn ? 'Credited to' : 'Paid from', acct ? `${acct.bank_name} · ${acct.account_name} ••${acct.account_number_last4 ?? ''}` : '—'],
        ['Company', co?.name ?? '—'], ['Purpose', t.purpose ?? '—'], ['Bank reference', t.bank_reference ?? '—'], ['Session ID', t.session_id ?? '—'],
        ['Method', t.payment_method ?? '—'], ['Verification', t.verification_status], ['Recorded by', nm(ctx, t.recorded_by)],
        ...(t.reversal_reason ? [['Reversal reason', t.reversal_reason]] as [string, string][] : []),
      ] }],
    };
  },

  async audit_trail(ctx) {
    const { from, to, label: period } = periodOf(ctx);
    let q = ctx.supabase.from('audit_logs').select('*').order('occurred_at', { ascending: false }).limit(5000);
    if (from) q = q.gte('occurred_at', startOf(from));
    if (to) q = q.lte('occurred_at', endOf(to));
    if (ctx.params.get('table')) q = q.eq('table_name', ctx.params.get('table'));
    if (uuid(ctx.params.get('actor_id'))) q = q.eq('actor_id', ctx.params.get('actor_id'));
    if (uuid(ctx.params.get('company_id'))) q = q.eq('company_id', ctx.params.get('company_id'));
    if (ctx.params.get('action')) q = q.eq('action', ctx.params.get('action'));
    const rows = ok(await q) as R[];
    const { data: chain } = await ctx.supabase.rpc('verify_audit_chain');
    const brief = (v: unknown) => { if (v === null || v === undefined) return ''; const s = typeof v === 'object' ? JSON.stringify(v) : String(v); return s.length > 60 ? `${s.slice(0, 57)}…` : s; };
    return {
      period, subtitle: `Tamper check: ${chain === null ? 'hash chain intact' : `CHAIN BROKEN at entry #${chain}`}. Showing up to 5,000 most recent entries.`,
      sections: [{ type: 'table', columns: [{ key: 'occurred_at', label: 'When', kind: 'datetime' }, txt('actor', 'Who'), txt('action', 'Action'), txt('table_name', 'Record type'), txt('changes', 'Changed (previous → new)'), txt('reason', 'Reason'), txt('ip', 'IP')],
        rows: rows.map((r) => ({ ...r, actor: r.actor_email ?? nm(ctx, r.actor_id), changes: (r.changed_fields ?? []).filter((f: string) => !['updated_at'].includes(f)).slice(0, 4).map((f: string) => `${f}: ${brief(r.old_data?.[f])} → ${brief(r.new_data?.[f])}`).join('; ') })) }],
    };
  },

  async bank_reconciliation(ctx) {
    const acct = need(ctx, 'bank_account_id', 'a bank account');
    const { data: b } = await ctx.supabase.from('v_bank_balances').select('*').eq('id', acct).maybeSingle();
    if (!b) throw new ReportError('Bank account not found or not accessible.', 404);
    let stId = uuid(ctx.params.get('statement_id'));
    if (!stId) stId = (await ctx.supabase.from('bank_statements').select('id').eq('bank_account_id', acct).order('period_end', { ascending: false }).limit(1).maybeSingle()).data?.id ?? null;
    const st = stId ? (await ctx.supabase.from('bank_statements').select('*').eq('id', stId).maybeSingle()).data : null;
    const lines = st ? ok(await ctx.supabase.from('bank_statement_lines').select('*').eq('statement_id', st.id).order('line_date')) as R[] : [];
    const recon = st ? (await ctx.supabase.from('reconciliations').select('*').eq('statement_id', st.id).order('created_at', { ascending: false }).limit(1).maybeSingle()).data : null;
    const unmatchedTx = await cashbook(ctx, (q) => { q = q.eq('account_id', acct).is('statement_line_id', null); if (st) q = q.lte('txn_date', endOf(st.period_end)); return q; }, { account: acct });
    const ledgerAtEnd = st ? ((await cashbook(ctx, (q) => q.eq('account_id', acct).lte('txn_date', endOf(st.period_end)), { account: acct })).at(-1)?.running_balance_kobo ?? b.opening_balance_kobo) : b.calculated_balance_kobo;
    const stmtBal = st?.closing_balance_kobo ?? null;
    return {
      title: `Bank Reconciliation — ${b.bank_name} ••${b.account_number_last4 ?? ''}`, period: st ? `${formatDate(st.period_start)} – ${formatDate(st.period_end)}` : 'No statement imported',
      approvedBy: recon?.completed_by ? nm(ctx, recon.completed_by) : null,
      sections: [
        { type: 'kv', heading: 'Position', items: [['Statement closing balance', stmtBal === null ? '—' : formatNaira(stmtBal)], ['Ledger balance at statement date', formatNaira(ledgerAtEnd)], ['Difference', stmtBal === null ? '—' : formatNaira(stmtBal - ledgerAtEnd)], ['Current calculated balance', formatNaira(b.calculated_balance_kobo)], ['Last reconciled balance', `${formatNaira(b.reconciled_balance_kobo)}${b.reconciled_to ? ` (to ${formatDate(b.reconciled_to)})` : ''}`], ['Reconciliation status', recon ? `${recon.status}${recon.completed_at ? ` on ${formatDateTime(recon.completed_at)}` : ''}` : 'Not started']] },
        { type: 'table', heading: 'Statement lines', totals: true, columns: [{ key: 'line_date', label: 'Date', kind: 'date' }, txt('description', 'Description'), txt('reference', 'Reference'), money('amount_kobo', 'Amount'), money('balance_kobo', 'Balance', false), txt('status', 'Status')], rows: lines },
        { type: 'table', heading: 'Ledger transactions not on the statement', totals: true, columns: TXN_COLS(false), rows: unmatchedTx.map((t) => txnRow(ctx, t)) },
      ],
    };
  },

  async beneficiary_statement(ctx) {
    const id = need(ctx, 'beneficiary_id', 'a beneficiary');
    const { data: b } = await ctx.supabase.from('v_beneficiary_balances').select('*').eq('id', id).maybeSingle();
    if (!b) throw new ReportError('Beneficiary not found or not accessible.', 404);
    const pays = await cashbook(ctx, (q) => q.eq('beneficiary_id', id));
    return {
      title: `Beneficiary Statement — ${b.name}`, subtitle: `${String(b.beneficiary_type).replace(/_/g, ' ')}${b.bank_name ? ` · ${b.bank_name} ••${b.account_number_last4 ?? ''}` : ''}`,
      period: `As at ${formatDate(todayLagos())}`, confidential: b.is_confidential,
      sections: [
        { type: 'kv', items: [['Total entitled / earned', formatNaira(b.earned_kobo)], ['Total paid', formatNaira(b.paid_kobo)], ['Outstanding', formatNaira(b.earned_kobo - b.paid_kobo)]] },
        { type: 'table', heading: 'Payments', totals: true, columns: [{ key: 'date', label: 'Date', kind: 'date' }, txt('reference', 'Txn ID'), txt('category', 'Category'), txt('purpose', 'Purpose'), txt('bank_ref', 'Bank ref'), money('amt', 'Amount')], rows: pays.map((t) => ({ ...txnRow(ctx, t), amt: t.category === 'reversal' ? -t.amount_kobo : t.amount_kobo })) },
      ],
    };
  },

  async profit_and_loss(ctx) {
    const { from, to, label: period } = periodOf(ctx);
    const company = uuid(ctx.params.get('company_id'));
    const sum = ok(await ctx.supabase.rpc('dashboard_summary', { p: { date_from: from, date_to: to, company_id: company } })) as R;
    let q = ctx.supabase.from('v_application_financials').select('*').gt('received_kobo', 0).order('company_name');
    if (company) q = q.eq('company_id', company);
    const apps = ok(await q) as R[];
    const direct = apps.reduce((s, a) => s + a.rard_kobo + a.auditor_kobo + a.external_fac_kobo + (a.internal_fac_kobo ?? 0) + a.operational_kobo + a.other_deduction_kobo, 0);
    const revenue = apps.reduce((s, a) => s + (a.revenue_kobo ?? 0), 0);
    return {
      period, subtitle: 'Revenue is recognised only on refunds actually received. Unallocated funds are held separately and are not profit.',
      sections: [
        { type: 'kv', heading: 'Profit and loss', items: [['Company revenue (allocations other than client entitlement)', formatNaira(revenue)], ['Less: RARD, auditor, facilitator, operational & other authorised allocations', formatNaira(direct)], ['Gross margin (company retained)', formatNaira(revenue - direct)], ['Less: operating expenses paid (cashbook, in period)', formatNaira(sum.operational_expenses)], ['Net profit after expenses', formatNaira(sum.net_profit)], ['Memo: unallocated funds held (not profit)', formatNaira(sum.unallocated)]] },
        { type: 'table', heading: 'By application', totals: true, columns: [txt('reference', 'Application'), txt('company_name', 'Company'), money('received_kobo', 'Received'), money('client_kobo', 'Client'), money('revenue_kobo', 'Revenue'), money('costs', 'Allocated costs'), money('retained_kobo', 'Retained'), money('unallocated_kobo', 'Unallocated (held)')],
          rows: apps.map((a) => ({ ...a, costs: a.rard_kobo + a.auditor_kobo + a.external_fac_kobo + (a.internal_fac_kobo ?? 0) + a.operational_kobo + a.other_deduction_kobo })) },
      ],
    };
  },

  async process_timeline(ctx) {
    const id = need(ctx, 'application_id', 'an application');
    const { data: a } = await ctx.supabase.from('v_applications_basic').select('*').eq('id', id).maybeSingle();
    if (!a) throw new ReportError('Application not found or not accessible.', 404);
    const [stages, hist] = await Promise.all([
      ctx.supabase.from('v_application_stages').select('*').eq('application_id', id).order('stage_no'),
      ctx.supabase.from('workflow_history').select('*').eq('application_id', id).order('created_at'),
    ]);
    return {
      title: `Company Process Timeline — ${a.company_name}`, subtitle: `Application ${a.reference} · Tax year ${a.tax_year} · Current stage ${a.current_stage_no}: ${a.current_stage_name}`,
      period: `As at ${formatDate(todayLagos())}`,
      sections: [
        { type: 'table', heading: 'Stages', columns: [{ key: 'stage_no', label: 'No.', kind: 'int' }, txt('stage_name', 'Stage'), txt('status', 'Status'), txt('officer', 'Officer'), { key: 'start_date', label: 'Start', kind: 'date' }, { key: 'expected_completion_date', label: 'Expected', kind: 'date' }, { key: 'actual_completion_date', label: 'Completed', kind: 'date' }, { key: 'days_spent', label: 'Days', kind: 'int' }, { key: 'sla_days', label: 'SLA', kind: 'int' }, txt('responsible_office', 'Office'), txt('comments', 'Comments')],
          rows: (ok(stages) as R[]).map((s) => ({ ...s, status: `${String(s.status).replace(/_/g, ' ')}${s.is_overdue ? ' (overdue)' : ''}`, officer: nm(ctx, s.assigned_officer_id) })) },
        { type: 'table', heading: 'Movement history', columns: [{ key: 'created_at', label: 'When', kind: 'datetime' }, txt('move', 'Movement'), txt('reason', 'Reason'), txt('by', 'By')],
          rows: (ok(hist) as R[]).map((h) => ({ ...h, move: h.from_stage !== h.to_stage ? `Stage ${h.from_stage ?? '—'} → ${h.to_stage}` : `Stage ${h.to_stage}: ${String(h.from_status ?? '').replace(/_/g, ' ')} → ${String(h.to_status ?? '').replace(/_/g, ' ')}`, by: nm(ctx, h.actor_id) })) },
      ],
    };
  },

  async consolidated_schedule(ctx) {
    const external = ctx.params.get('view') === 'external';
    let q = ctx.supabase.from('v_application_financials').select('*').is('archived_at', null).order('company_name');
    if (ctx.params.get('year')) q = q.eq('tax_year', Number(ctx.params.get('year')));
    if (uuid(ctx.params.get('company_id'))) q = q.eq('company_id', ctx.params.get('company_id'));
    if (ctx.params.get('status')) q = q.eq('status', ctx.params.get('status'));
    const apps = ok(await q) as R[];
    const rows = apps.map((a, i) => ({ ...a, sn: i + 1, taxpayer: `${a.company_name} (${a.reference})`, other: a.operational_kobo + a.other_deduction_kobo, charges: a.total_allocated_kobo - a.client_kobo, payment: String(a.payment_status).replace(/_/g, ' ') }));
    const cols: Col[] = external
      ? [{ key: 'sn', label: 'S/N', kind: 'int' }, txt('taxpayer', 'Taxpayer'), money('available_kobo', 'Available'), money('applied_kobo', 'Applied'), money('approved_kobo', 'Approved'), money('received_kobo', 'Received'), { key: 'client_percentage', label: 'Client %', kind: 'pct' }, money('client_kobo', 'Client entitlement'), money('charges', 'Agreed service charges & deductions'), money('client_paid_kobo', 'Paid to client'), money('client_outstanding_kobo', 'Client balance outstanding'), txt('payment', 'Status')]
      : [{ key: 'sn', label: 'S/N', kind: 'int' }, txt('taxpayer', 'Taxpayer'), money('available_kobo', 'Available'), money('applied_kobo', 'Applied'), money('approved_kobo', 'Approved'), money('received_kobo', 'Received'), { key: 'client_percentage', label: 'Client %', kind: 'pct' }, money('client_kobo', 'Client'), money('rard_kobo', 'RARD'), money('auditor_kobo', 'Auditors'), money('external_fac_kobo', 'Ext. fac.'), money('internal_fac_kobo', 'Int. fac.'), money('other', 'Other exp.'), money('total_allocated_kobo', 'Total allocated'), money('total_paid_kobo', 'Total paid'), money('outstanding_kobo', 'Outstanding'), money('unallocated_kobo', 'Unallocated'), txt('payment', 'Status')];
    return {
      title: `Consolidated Company Refund Schedule (${external ? 'external' : 'internal'} view)`, period: ctx.params.get('year') ? `Tax year ${ctx.params.get('year')}` : `As at ${formatDate(todayLagos())}`,
      confidential: !external,
      sections: [{ type: 'table', totals: true, columns: cols, rows, note: external ? 'External view: client entitlements, total agreed charges and payments from the same ledger as the internal schedule, without internal distribution detail.' : 'Unallocated balances are held funds and are not profit.' }],
    };
  },
};

export function templateExists(key: string) { return key in B; }

/** Build a report after enforcing permissions. Data is read with the user's own session (RLS applies). */
export async function buildReport(t: TemplateConfig, ctx: BuildCtx): Promise<ReportData> {
  if (!t.enabled) throw new ReportError('This report template is disabled.', 403);
  const { s } = ctx;
  if (!s.isStaff && !CLIENT_TEMPLATES.has(t.key)) throw new ReportError('Not authorised for this report.', 403);
  if (s.isStaff && !s.can(t.requires_perm)) throw new ReportError(`Not authorised: ${t.requires_perm} permission required.`, 403);
  if (t.confidential && !s.can('view_confidential_finance') && t.requires_perm !== 'view_audit_logs') throw new ReportError('This report requires confidential financial clearance.', 403);
  if (t.key === 'consolidated_schedule' && ctx.params.get('view') !== 'external' && !s.can('view_confidential_finance') && !s.can('view')) throw new ReportError('Not authorised.', 403);
  const built = await B[t.key](ctx);
  const confidential = t.confidential || !!built.confidential;
  return {
    key: t.key, title: built.title ?? t.name, subtitle: built.subtitle, period: built.period ?? periodOf(ctx).label,
    sections: built.sections, confidential, watermark: t.watermark ?? (confidential ? 'CONFIDENTIAL' : null),
    orientation: t.orientation, showSignatures: t.show_signatures, header: t.header_text, footer: t.footer_text,
    generatedAt: new Date(), preparedBy: s.profile.full_name ?? s.profile.email, approvedBy: built.approvedBy ?? null,
  };
}

export function countRows(r: ReportData) { return r.sections.reduce((n, s) => n + (s.type === 'table' ? s.rows.length : 0), 0); }
