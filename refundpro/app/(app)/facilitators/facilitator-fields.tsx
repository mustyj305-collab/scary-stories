import { Field } from '@/components/ui';
import { FACILITATOR_CATEGORIES } from '@/lib/constants';
import { koboToDecimalString } from '@/lib/money';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function FacilitatorFields({ f, canInternal }: { f?: Row; canInternal: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {f && <input type="hidden" name="id" value={f.id} />}
      <Field label="Full name" required><input name="full_name" required defaultValue={f?.full_name} className="input" /></Field>
      <Field label="Category" required><select name="category" defaultValue={f?.category ?? 'external'} className="input">
        {Object.entries(FACILITATOR_CATEGORIES).filter(([k]) => k !== 'internal' || canInternal).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Phone"><input name="phone" defaultValue={f?.phone ?? ''} className="input" /></Field>
      <Field label="Email"><input type="email" name="email" defaultValue={f?.email ?? ''} className="input" /></Field>
      <Field label="Company represented"><input name="company_represented" defaultValue={f?.company_represented ?? ''} className="input" /></Field>
      <Field label="Description of service"><input name="service_description" defaultValue={f?.service_description ?? ''} className="input" /></Field>
      <Field label="Bank name"><input name="bank_name" defaultValue={f?.bank_name ?? ''} className="input" /></Field>
      <Field label="Account name"><input name="account_name" defaultValue={f?.account_name ?? ''} className="input" /></Field>
      <Field label="Account number" hint={f?.account_number_last4 ? `Encrypted; ends ${f.account_number_last4}. Leave blank to keep.` : 'Encrypted at rest'}><input name="account_number" inputMode="numeric" className="input" /></Field>
      <Field label="Agreed percentage (%)"><input name="agreed_percentage" inputMode="decimal" defaultValue={f?.agreed_percentage ?? ''} className="input" /></Field>
      <Field label="Agreed fixed amount (₦)"><input name="agreed_fixed" inputMode="decimal" defaultValue={f?.agreed_fixed_kobo != null ? koboToDecimalString(f.agreed_fixed_kobo) : ''} className="input" /></Field>
      <Field label="Supporting agreement"><input type="file" name="agreement" className="input" /></Field>
      <Field label="Notes" className="sm:col-span-2"><textarea name="notes" rows={2} defaultValue={f?.notes ?? ''} className="input" /></Field>
      {f && <Field label="Reason for change" className="sm:col-span-2"><input name="reason" className="input" /></Field>}
    </div>
  );
}
