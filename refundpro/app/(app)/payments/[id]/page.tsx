import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Card, Money, Badge, DL, Alert, Field } from '@/components/ui';
import { ActionForm, ActionButton, Modal, SubmitButton } from '@/components/client-ui';
import { TXN_CATEGORIES, PAYMENT_STATUSES, label } from '@/lib/constants';
import { formatDateTime, todayLagos } from '@/lib/dates';
import { accountDisplay } from '@/lib/bank';
import { profileNames, bankAccountOptions } from '@/lib/lookups';
import { cn } from '@/lib/utils';
import { submitRequest, decideRequest, markProcessing, recordPayment, deleteDraft, addSupportingDocs } from '../actions';

export const metadata = { title: 'Payment request' };
const FLOW = PAYMENT_STATUSES.filter((x) => !['rejected', 'reversed', 'submitted'].includes(x));

export default async function PaymentRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession({ perm: 'view', staff: true });
  const { id } = await params;
  const supabase = await createClient();
  const { data: r } = await supabase.from('payment_requests').select('*, companies(id, name), refund_applications(id, reference), financial_allocations(label, category), approval_rules(name, approver_role_keys)').eq('id', id).single();
  if (!r) notFound();
  const [{ data: approvals }, names, accounts, { data: outstanding }, { data: docs }] = await Promise.all([
    supabase.from('payment_approvals').select('*').eq('request_id', id).order('round').order('level'),
    profileNames(), s.can('manage_bank_transactions') ? bankAccountOptions() : Promise.resolve([]),
    supabase.rpc('payment_target_outstanding', { p_req: id }),
    r.supporting_document_ids?.length ? supabase.from('documents').select('id, name').in('id', r.supporting_document_ids) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  const mine = r.requested_by === s.userId;
  const isApprover = s.can('approve') && r.status === 'awaiting_approval' && (!mine || r.allow_self_approval)
    && !approvals?.some((a) => a.round === r.submission_round && a.approver_id === s.userId);
  const co = r.companies as unknown as { id: string; name: string } | null;
  const app = r.refund_applications as unknown as { id: string; reference: string } | null;
  const alloc = r.financial_allocations as unknown as { label: string } | null;
  const step = FLOW.indexOf(r.status as typeof FLOW[number]);

  return (
    <div className="space-y-4">
      <PageHeader title={`Payment request ${r.reference}`} back={{ href: '/payments', label: 'Payment Requests' }}
        description={<span className="flex gap-1"><Badge status={r.status} />{r.is_confidential && <Badge tone="purple">confidential</Badge>}</span>}
        actions={<>
          {s.can('export') && ['approved', 'processing', 'paid', 'reconciled'].includes(r.status) && <Link className="btn-outline" href={`/reports/preview?template=payment_voucher&payment_request_id=${id}`}>Payment voucher</Link>}
          {r.paid_transaction_id && s.can('export') && <Link className="btn-outline" href={`/reports/preview?template=payment_receipt&transaction_id=${r.paid_transaction_id}`}>Payment confirmation</Link>}
          {mine && r.status === 'draft' && <ActionButton action={deleteDraft} fields={{ id }} confirm="Delete this draft?" className="btn-ghost">Delete draft</ActionButton>}
          {(mine || s.can('approve')) && ['draft', 'rejected'].includes(r.status) && <ActionButton action={submitRequest} fields={{ id }} className="btn-primary">{r.status === 'rejected' ? 'Resubmit' : 'Submit for approval'}</ActionButton>}
        </>} />

      <ol className="card flex flex-wrap gap-1 p-3 text-xs">
        {FLOW.map((x, i) => <li key={x} className={cn('rounded-full px-3 py-1', i <= step ? 'bg-emerald/15 font-semibold text-emerald' : 'bg-slate-100 text-slate-500 dark:bg-navy-700')}>{i + 1}. {x.replace('_', ' ')}</li>)}
        {['rejected', 'reversed'].includes(r.status) && <li className="rounded-full bg-red-100 px-3 py-1 font-semibold text-red-700">{r.status}</li>}
      </ol>
      {r.status === 'rejected' && <Alert tone="danger">Rejected: {r.rejection_reason}</Alert>}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Request" className="lg:col-span-2">
          <DL cols={3} items={[
            ['Amount', <Money key="a" kobo={r.amount_kobo} className="text-lg font-semibold" />], ['Category', label(TXN_CATEGORIES, r.category)], ['Outstanding on target', outstanding === null || outstanding === undefined ? '—' : <Money key="o" kobo={outstanding as number} />],
            ['Beneficiary', r.beneficiary_name], ['Bank', r.bank_name ?? '—'], ['Account', `${r.account_name ?? ''} ${accountDisplay(r.account_number_enc, r.account_number_last4, s.can('view_bank_transactions'))}`],
            ['Company', co ? <Link key="c" className="link" href={`/companies/${co.id}`}>{co.name}</Link> : 'General operations'], ['Application', app ? <Link key="ap" className="link" href={`/applications/${app.id}`}>{app.reference}</Link> : '—'], ['Allocation', alloc?.label ?? '—'],
            ['Requested by', `${names.get(r.requested_by) ?? '—'} · ${formatDateTime(r.created_at)}`], ['Submitted', formatDateTime(r.submitted_at)], ['Approval rule', (r.approval_rules as unknown as { name: string } | null)?.name ?? '—'],
            ['Final approval', r.final_approved_by ? `${names.get(r.final_approved_by)} · ${formatDateTime(r.final_approved_at)}` : '—'], ['Levels', `${r.current_level} of ${r.required_levels}`],
            ['Paid transaction', r.paid_transaction_id ? <Link key="t" className="link" href={`/bank/transactions/${r.paid_transaction_id}`}>View</Link> : '—'],
          ]} />
          <p className="mt-3 text-sm"><strong>Purpose:</strong> {r.purpose}</p>
          {r.notes && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">{r.notes}</p>}
          <div className="mt-3 text-sm"><strong>Supporting documents:</strong> {docs?.length ? docs.map((d) => <a key={d.id} className="link mr-3" href={`/api/documents/${d.id}/download`}>{d.name}</a>) : <span className="text-slate-500">none</span>}</div>
          {['draft', 'rejected', 'awaiting_approval'].includes(r.status) && (mine || s.can('approve')) && (
            <ActionForm action={addSupportingDocs} className="mt-2 flex flex-wrap gap-2"><input type="hidden" name="id" value={id} /><input type="file" name="documents" multiple className="input w-auto" /><SubmitButton variant="outline" className="btn-sm">Add documents</SubmitButton></ActionForm>)}
        </Card>

        <div className="space-y-4">
          {isApprover && (
            <Card title={`Your decision (level ${r.current_level + 1} of ${r.required_levels})`}>
              <ActionForm action={decideRequest} className="space-y-3">
                <input type="hidden" name="id" value={id} />
                <Field label="Comments" hint="Required for rejection"><textarea name="comments" rows={3} className="input" /></Field>
                <div className="flex gap-2">
                  <button name="decision" value="approved" className="btn-success">Approve</button>
                  <button name="decision" value="rejected" className="btn-danger">Reject</button>
                </div>
              </ActionForm>
            </Card>)}
          {mine && r.status === 'awaiting_approval' && !r.allow_self_approval && <Alert tone="info">You raised this request, so an independent approver must decide it.</Alert>}
          {s.can('manage_bank_transactions') && ['approved', 'processing'].includes(r.status) && (
            <Card title="Payment">
              {r.status === 'approved' && <ActionButton action={markProcessing} fields={{ id }} className="btn-outline btn-sm mb-3">Mark as processing</ActionButton>}
              <Modal trigger="Record payment" triggerClassName="btn-primary w-full" title="Record payment">
                <ActionForm action={recordPayment} className="space-y-3">
                  <input type="hidden" name="id" value={id} />
                  <p className="text-sm">Paying <Money kobo={r.amount_kobo} /> to {r.beneficiary_name}.</p>
                  <Field label="From account" required><select name="bank_account_id" defaultValue={r.source_bank_account_id ?? ''} required className="input">{accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Date" required><input type="date" name="txn_date" defaultValue={todayLagos()} required className="input" /></Field>
                    <Field label="Time (WAT)"><input type="time" name="txn_time" defaultValue="12:00" className="input" /></Field>
                    <Field label="Bank reference"><input name="bank_reference" className="input" /></Field>
                    <Field label="Session ID"><input name="session_id" className="input" /></Field>
                    <Field label="Method"><select name="payment_method" className="input">{['transfer', 'cheque', 'cash', 'pos', 'direct_debit', 'other'].map((m) => <option key={m}>{m}</option>)}</select></Field>
                    <Field label="Transfer charges (₦)"><input name="transfer_charges" className="input" /></Field>
                  </div>
                  <Field label="Receipt"><input type="file" name="receipt" className="input" /></Field>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm_duplicate" /> This is not a duplicate payment</label>
                  <SubmitButton pendingText="Posting…">Post payment</SubmitButton>
                </ActionForm>
              </Modal>
            </Card>)}
          <Card title="Approval history">
            {!approvals?.length ? <p className="text-sm text-slate-500">No decisions yet.</p> : (
              <ul className="space-y-2 text-sm">{approvals.map((a) => (
                <li key={a.id} className="border-l-2 pl-3" style={{ borderColor: a.decision === 'approved' ? '#059669' : '#DC2626' }}>
                  <div><Badge status={a.decision} /> Level {a.level}{a.round > 1 && ` · round ${a.round}`}</div>
                  <div>{names.get(a.approver_id)} · {formatDateTime(a.decided_at)}</div>
                  {a.comments && <div className="text-xs text-slate-500">“{a.comments}”</div>}
                </li>))}</ul>)}
          </Card>
        </div>
      </div>
    </div>
  );
}
