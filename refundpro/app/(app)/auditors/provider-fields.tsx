import { Field } from '@/components/ui';
import { PROVIDER_TYPES } from '@/lib/constants';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export function ProviderFields({ p }: { p?: Row }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {p && <input type="hidden" name="id" value={p.id} />}
      <Field label="Name of individual or organisation" required className="sm:col-span-2"><input name="name" required defaultValue={p?.name} className="input" /></Field>
      <Field label="Provider type" required hint="Government and statutory bodies trigger compliance review on every engagement"><select name="provider_type" defaultValue={p?.provider_type ?? 'auditor'} className="input">{Object.entries(PROVIDER_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Type of service"><input name="service_type" defaultValue={p?.service_type ?? ''} className="input" /></Field>
      <Field label="Contact person"><input name="contact_name" defaultValue={p?.contact_name ?? ''} className="input" /></Field>
      <Field label="Phone"><input name="phone" defaultValue={p?.phone ?? ''} className="input" /></Field>
      <Field label="Email"><input type="email" name="email" defaultValue={p?.email ?? ''} className="input" /></Field>
      <Field label="Bank name"><input name="bank_name" defaultValue={p?.bank_name ?? ''} className="input" /></Field>
      <Field label="Account name"><input name="account_name" defaultValue={p?.account_name ?? ''} className="input" /></Field>
      <Field label="Account number" hint={p?.account_number_last4 ? `Encrypted; ends ${p.account_number_last4}` : 'Encrypted at rest'}><input name="account_number" inputMode="numeric" className="input" /></Field>
      <Field label="Notes" className="sm:col-span-2"><textarea name="notes" rows={2} defaultValue={p?.notes ?? ''} className="input" /></Field>
      {p && <Field label="Reason for change" className="sm:col-span-2"><input name="reason" className="input" /></Field>}
    </div>
  );
}
