'use client';
import { useMemo, useState } from 'react';
import { ActionForm, SubmitButton } from '@/components/client-ui';
import { Field } from '@/components/ui';
import { TXN_CATEGORIES } from '@/lib/constants';
import { postTransaction } from '../actions';

type Opt = { id: string; label: string };
export interface TxnFormData {
  accounts: Opt[]; companies: Opt[]; staff: Opt[];
  applications: (Opt & { company_id: string })[];
  allocations: (Opt & { application_id: string; category: string; outstanding: string })[];
  assignments: (Opt & { application_id: string | null; company_id: string; outstanding: string })[];
  engagements: (Opt & { application_id: string | null; company_id: string; outstanding: string; blocked: boolean })[];
  beneficiaries: (Opt & { is_government: boolean })[];
  defaults: Record<string, string | undefined>; today: string; canConfidential: boolean;
}

const OUT = new Set(['client_payment', 'facilitator_payment', 'auditor_payment', 'statutory_payment', 'professional_fees', 'operational_expenses',
  'transportation', 'documentation', 'reimbursement', 'other_expenses']);

export function TxnForm(d: TxnFormData) {
  const [category, setCategory] = useState(d.defaults.category ?? 'refund_received');
  const [company, setCompany] = useState(d.defaults.company_id ?? '');
  const [app, setApp] = useState(d.defaults.application_id ?? '');
  const apps = useMemo(() => d.applications.filter((a) => !company || a.company_id === company), [d.applications, company]);
  const allocs = d.allocations.filter((a) => a.application_id === app);
  const assigns = d.assignments.filter((a) => (app ? a.application_id === app : a.company_id === company));
  const engs = d.engagements.filter((e) => (app ? e.application_id === app : e.company_id === company));
  const isOut = OUT.has(category);
  const isTransfer = category === 'internal_transfer';
  const isIn = category === 'refund_received' || category === 'other_income';

  return (
    <ActionForm action={postTransaction} className="space-y-5">
      <section className="card grid gap-3 p-4 sm:grid-cols-3">
        <h2 className="text-sm font-semibold sm:col-span-3">Movement</h2>
        <Field label="Category" required><select name="category" value={category} onChange={(e) => setCategory(e.target.value)} className="input">
          {Object.entries(TXN_CATEGORIES).filter(([k]) => k !== 'reversal').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label={isTransfer ? 'From account' : isIn ? 'Into account' : 'From account'} required><select name="bank_account_id" required defaultValue={d.defaults.bank_account_id} className="input">
          {d.accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></Field>
        {isTransfer ? (
          <Field label="To account" required hint="Internal transfers are not income or expense"><select name="counter_bank_account_id" required className="input"><option value="">Select…</option>
            {d.accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></Field>
        ) : <div />}
        <Field label="Amount (₦)" required><input name="amount" required inputMode="decimal" placeholder="0.00" defaultValue={d.defaults.amount} className="input" /></Field>
        <Field label="Transfer charges (₦)" hint="Posted separately as bank charges"><input name="transfer_charges" inputMode="decimal" placeholder="0.00" className="input" /></Field>
        <Field label="Payment method"><select name="payment_method" className="input">{['transfer', 'cheque', 'cash', 'pos', 'direct_debit', 'other'].map((m) => <option key={m}>{m}</option>)}</select></Field>
        <Field label="Date" required><input type="date" name="txn_date" required defaultValue={d.today} className="input" /></Field>
        <Field label="Time (WAT)"><input type="time" name="txn_time" defaultValue="12:00" className="input" /></Field>
        <Field label="Bank transaction reference"><input name="bank_reference" className="input" /></Field>
        <Field label="Session ID (NIP)"><input name="session_id" className="input" /></Field>
      </section>

      {!isTransfer && (
        <section className="card grid gap-3 p-4 sm:grid-cols-3">
          <h2 className="text-sm font-semibold sm:col-span-3">Link to case</h2>
          <Field label="Company"><select name="company_id" value={company} onChange={(e) => { setCompany(e.target.value); setApp(''); }} className="input"><option value="">— none —</option>
            {d.companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
          <Field label="Refund application" required={category === 'refund_received'}><select name="application_id" value={app} onChange={(e) => setApp(e.target.value)} required={category === 'refund_received'} className="input"><option value="">— none —</option>
            {apps.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></Field>
          {isOut && <Field label="Allocation paid from" hint="Payments cannot exceed the outstanding allocation"><select name="allocation_id" defaultValue={d.defaults.allocation_id} className="input"><option value="">— none —</option>
            {allocs.map((a) => <option key={a.id} value={a.id}>{a.label} · outstanding ₦{a.outstanding}</option>)}</select></Field>}
          {category === 'facilitator_payment' && <Field label="Facilitator share" className="sm:col-span-2"><select name="facilitator_assignment_id" defaultValue={d.defaults.facilitator_assignment_id} className="input"><option value="">— none —</option>
            {assigns.map((a) => <option key={a.id} value={a.id}>{a.label} · outstanding ₦{a.outstanding}</option>)}</select></Field>}
          {['auditor_payment', 'statutory_payment', 'professional_fees'].includes(category) && <Field label="Engagement / invoice" className="sm:col-span-2" hint="Government payments require a compliance-cleared engagement">
            <select name="engagement_id" defaultValue={d.defaults.engagement_id} className="input"><option value="">— none —</option>
              {engs.map((e) => <option key={e.id} value={e.id} disabled={e.blocked}>{e.label} · outstanding ₦{e.outstanding}{e.blocked ? ' (awaiting approval/compliance)' : ''}</option>)}</select></Field>}
        </section>)}

      <section className="card grid gap-3 p-4 sm:grid-cols-3">
        <h2 className="text-sm font-semibold sm:col-span-3">Counterparty &amp; purpose</h2>
        {isIn ? <Field label="Sender’s name"><input name="sender_name" className="input" /></Field> : <>
          <Field label="Registered beneficiary" hint="Leave recipient fields blank to use the beneficiary’s stored bank details"><select name="beneficiary_id" defaultValue={d.defaults.beneficiary_id} className="input"><option value="">— none —</option>
            {d.beneficiaries.map((b) => <option key={b.id} value={b.id}>{b.label}{b.is_government ? ' (government)' : ''}</option>)}</select></Field>
          <Field label="Recipient’s full name"><input name="recipient_name" className="input" /></Field>
          <Field label="Recipient’s bank"><input name="recipient_bank" className="input" /></Field>
          <Field label="Recipient’s account number" hint="Encrypted at rest"><input name="recipient_account" inputMode="numeric" className="input" /></Field>
        </>}
        <Field label="Purpose of payment" className="sm:col-span-2"><input name="purpose" defaultValue={d.defaults.purpose} className="input" /></Field>
        <Field label="Initiated by"><select name="initiated_by" className="input"><option value="">—</option>{d.staff.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></Field>
        <Field label="Approved by"><select name="approved_by" className="input"><option value="">—</option>{d.staff.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></Field>
        <Field label="Receipt"><input type="file" name="receipt" className="input" /></Field>
        <Field label="Supporting invoice"><input type="file" name="invoice" className="input" /></Field>
        <Field label="Notes" className="sm:col-span-3"><textarea name="notes" rows={2} className="input" /></Field>
        <div className="flex flex-wrap gap-4 text-sm sm:col-span-3">
          {d.canConfidential && <label className="flex items-center gap-2"><input type="checkbox" name="is_confidential" /> Confidential (internal) transaction</label>}
          <label className="flex items-center gap-2"><input type="checkbox" name="confirm_duplicate" /> This is not a duplicate</label>
          {isOut && <label className="flex items-center gap-2"><input type="checkbox" name="confirm_overpayment" /> Confirm authorised overpayment</label>}
        </div>
      </section>
      <p className="text-xs text-slate-500">Posting creates balanced double-entry ledger lines and updates company, allocation and beneficiary balances immediately. A posted transaction cannot be edited or deleted; mistakes are corrected by an approved reversal.</p>
      <SubmitButton pendingText="Posting…">Post transaction</SubmitButton>
    </ActionForm>
  );
}
