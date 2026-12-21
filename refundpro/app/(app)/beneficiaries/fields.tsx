import { Field } from '@/components/ui';
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const TYPES = ['client', 'facilitator', 'auditor', 'professional', 'government', 'staff', 'vendor', 'other'];
export function BeneficiaryFields({ b, companies, canConf }: { b?: Row; companies: { id: string; label: string }[]; canConf: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {b && <input type="hidden" name="id" value={b.id} />}
      <Field label="Name" required className="sm:col-span-2"><input name="name" required defaultValue={b?.name} className="input" /></Field>
      <Field label="Type" hint="Facilitators and providers are created from their own modules"><select name="beneficiary_type" defaultValue={b?.beneficiary_type ?? 'client'} className="input">{TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
      {!b && <Field label="Company (for client beneficiaries)"><select name="company_id" className="input"><option value="">—</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>}
      <Field label="Bank name"><input name="bank_name" defaultValue={b?.bank_name ?? ''} className="input" /></Field>
      <Field label="Account name"><input name="account_name" defaultValue={b?.account_name ?? ''} className="input" /></Field>
      <Field label="Account number" hint={b?.account_number_last4 ? `Encrypted; ends ${b.account_number_last4}` : 'Encrypted at rest'}><input name="account_number" inputMode="numeric" className="input" /></Field>
      <Field label="Phone"><input name="phone" defaultValue={b?.phone ?? ''} className="input" /></Field>
      <Field label="Email"><input type="email" name="email" defaultValue={b?.email ?? ''} className="input" /></Field>
      {canConf && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_confidential" defaultChecked={b?.is_confidential} /> Confidential beneficiary</label>}
      <Field label="Notes" className="sm:col-span-2"><input name="notes" defaultValue={b?.notes ?? ''} className="input" /></Field>
      {b && <Field label="Reason for change" className="sm:col-span-2"><input name="reason" className="input" /></Field>}
    </div>
  );
}
