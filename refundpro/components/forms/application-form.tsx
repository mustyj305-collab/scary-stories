import { Field } from '@/components/ui';
import { SubmitButton } from '@/components/client-ui';
import type { Option } from './company-form';

export function ApplicationFields({ companies, companyId, officers }: { companies?: Option[]; companyId?: string; officers: Option[] }) {
  const year = new Date().getFullYear();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {companyId ? <input type="hidden" name="company_id" value={companyId} /> : (
        <Field label="Company" name="company_id" required className="sm:col-span-2">
          <select id="company_id" name="company_id" required className="input"><option value="">Select…</option>{companies?.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>)}
      <Field label="Tax year" name="tax_year" required><input id="tax_year" name="tax_year" type="number" min={1990} max={2100} defaultValue={year - 1} required className="input" /></Field>
      <Field label="Tax period" name="tax_period"><input id="tax_period" name="tax_period" placeholder="e.g. Jan–Dec 2025" className="input" /></Field>
      <Field label="Tax type" name="tax_type"><input id="tax_type" name="tax_type" placeholder="WHT, VAT, CIT…" className="input" /></Field>
      <Field label="Client agreed percentage (%)" name="client_percentage" hint="Per the signed agreement"><input id="client_percentage" name="client_percentage" inputMode="decimal" defaultValue="50" className="input" /></Field>
      <Field label="Total available tax credit (₦)" name="available_credit"><input id="available_credit" name="available_credit" inputMode="decimal" placeholder="0.00" className="input" /></Field>
      <Field label="Amount applied for (₦)" name="applied_amount"><input id="applied_amount" name="applied_amount" inputMode="decimal" placeholder="0.00" className="input" /></Field>
      <Field label="Approved refund amount (₦)" name="approved_amount"><input id="approved_amount" name="approved_amount" inputMode="decimal" placeholder="0.00" className="input" /></Field>
      <Field label="Agreed service fee (₦)" name="service_fee" hint="Only if a fee basis is used"><input id="service_fee" name="service_fee" inputMode="decimal" placeholder="0.00" className="input" /></Field>
      <Field label="Assigned officer" name="assigned_officer_id"><select id="assigned_officer_id" name="assigned_officer_id" className="input"><option value="">—</option>{officers.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></Field>
      <Field label="Submission date" name="submission_date"><input id="submission_date" name="submission_date" type="date" className="input" /></Field>
      <Field label="Expected next action" name="expected_next_action"><input id="expected_next_action" name="expected_next_action" className="input" /></Field>
      <Field label="Next action date" name="next_action_date"><input id="next_action_date" name="next_action_date" type="date" className="input" /></Field>
      <Field label="Notes" name="notes" className="sm:col-span-2"><textarea id="notes" name="notes" rows={2} className="input" /></Field>
      <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="client_visible" defaultChecked /> Visible on the client portal</label>
      <p className="text-xs text-slate-500 sm:col-span-2">Actual amount received is never typed in: it is taken from posted bank receipts. The default allocation template is applied as a proposal and must be confirmed against the signed agreement.</p>
      <div className="sm:col-span-2"><SubmitButton>Create application</SubmitButton></div>
    </div>
  );
}
