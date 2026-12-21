import { Field } from '@/components/ui';
import { SubmitButton } from '@/components/client-ui';

export interface Option { id: string; label: string }
type Company = Record<string, string | null | undefined>;

export function CompanyFields({ c, officers, facilitators, accountDisplay, isNew }: {
  c?: Company; officers: Option[]; facilitators: Option[]; accountDisplay?: string; isNew?: boolean;
}) {
  const v = (k: string) => c?.[k] ?? '';
  return (
    <div className="space-y-5">
      <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <legend className="mb-2 text-sm font-semibold text-navy dark:text-white">Company</legend>
        <Field label="Company name" name="name" required><input id="name" name="name" required defaultValue={v('name')} className="input" /></Field>
        <Field label="Registration number (RC)" name="registration_number"><input id="registration_number" name="registration_number" defaultValue={v('registration_number')} className="input" /></Field>
        <Field label="Tax Identification Number (TIN)" name="tin"><input id="tin" name="tin" defaultValue={v('tin')} className="input" /></Field>
        <Field label="Registered address" name="address" className="sm:col-span-2 lg:col-span-3"><input id="address" name="address" defaultValue={v('address')} className="input" /></Field>
        <Field label="Contact person" name="contact_name"><input id="contact_name" name="contact_name" defaultValue={v('contact_name')} className="input" /></Field>
        <Field label="Phone" name="phone"><input id="phone" name="phone" type="tel" defaultValue={v('phone')} className="input" /></Field>
        <Field label="Email" name="email"><input id="email" name="email" type="email" defaultValue={v('email')} className="input" /></Field>
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <legend className="mb-2 text-sm font-semibold text-navy dark:text-white">Bank details (encrypted)</legend>
        <Field label="Bank name" name="bank_name"><input id="bank_name" name="bank_name" defaultValue={v('bank_name')} className="input" /></Field>
        <Field label="Account name" name="account_name"><input id="account_name" name="account_name" defaultValue={v('account_name')} className="input" /></Field>
        <Field label="Account number" name="account_number" hint={accountDisplay ? `Current: ${accountDisplay}. Leave blank to keep.` : undefined}>
          <input id="account_number" name="account_number" inputMode="numeric" autoComplete="off" className="input" /></Field>
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <legend className="mb-2 text-sm font-semibold text-navy dark:text-white">Tax & case management</legend>
        <Field label="Tax office" name="tax_office"><input id="tax_office" name="tax_office" defaultValue={v('tax_office')} className="input" /></Field>
        <Field label="Tax jurisdiction" name="tax_jurisdiction"><input id="tax_jurisdiction" name="tax_jurisdiction" defaultValue={v('tax_jurisdiction')} className="input" /></Field>
        <Field label="Tax credit verification platform" name="verification_platform">
          <select id="verification_platform" name="verification_platform" defaultValue={v('verification_platform')} className="input">
            <option value="">—</option><option>TaxProMax</option><option>REV360</option><option>Other</option></select></Field>
        <Field label="Date of onboarding" name="onboarding_date"><input id="onboarding_date" name="onboarding_date" type="date" defaultValue={v('onboarding_date')} className="input" /></Field>
        <Field label="Assigned case officer" name="case_officer_id">
          <select id="case_officer_id" name="case_officer_id" defaultValue={v('case_officer_id')} className="input"><option value="">—</option>{officers.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></Field>
        <Field label="Assigned facilitator" name="facilitator_id">
          <select id="facilitator_id" name="facilitator_id" defaultValue={v('facilitator_id')} className="input"><option value="">—</option>{facilitators.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></Field>
        <Field label="Next action" name="next_action" className="sm:col-span-2"><input id="next_action" name="next_action" defaultValue={v('next_action')} className="input" /></Field>
        <Field label="Next action date" name="next_action_date"><input id="next_action_date" name="next_action_date" type="date" defaultValue={v('next_action_date')} className="input" /></Field>
        <Field label="Internal notes" name="internal_notes" className="sm:col-span-2 lg:col-span-3"><textarea id="internal_notes" name="internal_notes" rows={3} defaultValue={v('internal_notes')} className="input" /></Field>
      </fieldset>
      {isNew && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm_duplicate" /> This is not a duplicate (override duplicate warning)</label>}
      <SubmitButton>{isNew ? 'Create company' : 'Save changes'}</SubmitButton>
    </div>
  );
}
