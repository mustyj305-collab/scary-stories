'use client';
import { useMemo, useState } from 'react';
import { ActionForm, SubmitButton } from '@/components/client-ui';
import { Field } from '@/components/ui';
import { TXN_CATEGORIES, PAYMENT_REQUEST_CATEGORIES } from '@/lib/constants';
import { createPaymentRequest } from '../actions';
import type { TxnFormData } from '../../bank/new/txn-form';

type Props = Omit<TxnFormData, 'staff' | 'today'>;

export function RequestForm(d: Props) {
  const [category, setCategory] = useState(d.defaults.category ?? 'client_payment');
  const [company, setCompany] = useState(d.defaults.company_id ?? '');
  const [app, setApp] = useState(d.defaults.application_id ?? '');
  const [alloc, setAlloc] = useState(d.defaults.allocation_id ?? '');
  const apps = useMemo(() => d.applications.filter((a) => !company || a.company_id === company), [d.applications, company]);
  const allocs = d.allocations.filter((a) => a.application_id === app);
  const assigns = d.assignments.filter((a) => (app ? a.application_id === app : a.company_id === company));
  const engs = d.engagements.filter((e) => (app ? e.application_id === app : e.company_id === company));
  const selected = allocs.find((a) => a.id === alloc);

  return (
    <ActionForm action={createPaymentRequest} className="space-y-5">
      <section className="card grid gap-3 p-4 sm:grid-cols-3">
        <h2 className="text-sm font-semibold sm:col-span-3">Payment</h2>
        <Field label="Category" required><select name="category" value={category} onChange={(e) => setCategory(e.target.value)} className="input">
          {PAYMENT_REQUEST_CATEGORIES.map((k) => <option key={k} value={k}>{TXN_CATEGORIES[k]}</option>)}</select></Field>
        <Field label="Amount (₦)" required hint={selected ? `Outstanding on allocation: ₦${selected.outstanding}` : undefined}><input name="amount" required inputMode="decimal" defaultValue={d.defaults.amount} className="input" /></Field>
        <Field label="Pay from account"><select name="source_bank_account_id" className="input"><option value="">Choose at payment</option>{d.accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></Field>
        <Field label="Purpose of payment" required className="sm:col-span-3"><input name="purpose" required defaultValue={d.defaults.purpose} className="input" /></Field>
      </section>
      <section className="card grid gap-3 p-4 sm:grid-cols-3">
        <h2 className="text-sm font-semibold sm:col-span-3">Associated case &amp; entitlement</h2>
        <Field label="Company"><select name="company_id" value={company} onChange={(e) => { setCompany(e.target.value); setApp(''); setAlloc(''); }} className="input"><option value="">— general operations —</option>
          {d.companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
        <Field label="Refund application"><select name="application_id" value={app} onChange={(e) => { setApp(e.target.value); setAlloc(''); }} className="input"><option value="">— none —</option>
          {apps.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></Field>
        <Field label="Authorised allocation"><select name="allocation_id" value={alloc} onChange={(e) => setAlloc(e.target.value)} className="input"><option value="">— none —</option>
          {allocs.map((a) => <option key={a.id} value={a.id}>{a.label} · ₦{a.outstanding}</option>)}</select></Field>
        {category === 'facilitator_payment' && <Field label="Facilitator share" className="sm:col-span-3"><select name="facilitator_assignment_id" defaultValue={d.defaults.facilitator_assignment_id} className="input"><option value="">— none —</option>
          {assigns.map((a) => <option key={a.id} value={a.id}>{a.label} · outstanding ₦{a.outstanding}</option>)}</select></Field>}
        {['auditor_payment', 'statutory_payment', 'professional_fees'].includes(category) && <Field label="Engagement / invoice" className="sm:col-span-3" hint="Government payments need an approved, compliance-cleared engagement">
          <select name="engagement_id" defaultValue={d.defaults.engagement_id} className="input"><option value="">— none —</option>
            {engs.map((e) => <option key={e.id} value={e.id}>{e.label} · outstanding ₦{e.outstanding}{e.blocked ? ' (not yet cleared)' : ''}</option>)}</select></Field>}
      </section>
      <section className="card grid gap-3 p-4 sm:grid-cols-2">
        <h2 className="text-sm font-semibold sm:col-span-2">Beneficiary &amp; support</h2>
        <Field label="Beneficiary" hint="Bank details are copied from the beneficiary record when the request is created"><select name="beneficiary_id" defaultValue={d.defaults.beneficiary_id} className="input"><option value="">{category === 'facilitator_payment' || d.defaults.engagement_id ? 'Use the facilitator / provider record' : 'Select…'}</option>
          {d.beneficiaries.map((b) => <option key={b.id} value={b.id}>{b.label}{b.is_government ? ' (government)' : ''}</option>)}</select></Field>
        <Field label="Supporting documents"><input type="file" name="documents" multiple className="input" /></Field>
        <Field label="Notes" className="sm:col-span-2"><textarea name="notes" rows={2} className="input" /></Field>
        <div className="flex flex-wrap gap-4 text-sm sm:col-span-2">
          {d.canConfidential && <label className="flex items-center gap-2"><input type="checkbox" name="is_confidential" /> Confidential</label>}
          <label className="flex items-center gap-2"><input type="checkbox" name="submit" defaultChecked /> Submit for approval immediately</label>
        </div>
      </section>
      <SubmitButton pendingText="Saving…">Create payment request</SubmitButton>
    </ActionForm>
  );
}
