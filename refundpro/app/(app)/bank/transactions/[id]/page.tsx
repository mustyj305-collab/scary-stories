import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FileText } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Card, Money, Badge, DL, Alert, Field } from '@/components/ui';
import { ActionForm, ActionButton, Modal, SubmitButton } from '@/components/client-ui';
import { TXN_CATEGORIES, label } from '@/lib/constants';
import { formatDateTime } from '@/lib/dates';
import { accountDisplay } from '@/lib/bank';
import { profileNames } from '@/lib/lookups';
import { reverseTransaction, setVerification, attachReceipt } from '../../actions';

export const metadata = { title: 'Transaction' };

export default async function TxnPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ perm: 'view_bank_transactions', staff: true });
  const { id } = await params; const sp = await searchParams;
  const supabase = await createClient();
  const { data: rows } = await supabase.from('v_cashbook').select('*').eq('id', id);
  const t = rows?.find((r) => r.account_id === r.bank_account_id) ?? rows?.[0];
  if (!t) notFound();
  const canSeeConf = !t.is_confidential || s.can('view_confidential_finance');
  const [{ data: raw }, { data: entries }, { data: accounts }, names, { data: company }, { data: app }, { data: related }] = await Promise.all([
    canSeeConf ? supabase.from('transactions').select('recipient_account_enc').eq('id', id).single() : Promise.resolve({ data: null }),
    supabase.from('ledger_entries').select('id, debit_kobo, credit_kobo, memo, ledger_accounts(code, name, account_type)').eq('transaction_id', id),
    supabase.from('bank_accounts').select('id, bank_name, account_name, account_number_last4'),
    profileNames(),
    t.company_id ? supabase.from('companies').select('id, name, reference').eq('id', t.company_id).single() : Promise.resolve({ data: null }),
    t.application_id ? supabase.from('refund_applications').select('id, reference').eq('id', t.application_id).single() : Promise.resolve({ data: null }),
    supabase.from('v_cashbook').select('id, reference, category, status').or(`id.eq.${t.reversal_of ?? '00000000-0000-0000-0000-000000000000'},id.eq.${t.reversed_by_txn ?? '00000000-0000-0000-0000-000000000000'}`),
  ]);
  const acct = (aid: string | null) => { const a = accounts?.find((x) => x.id === aid); return a ? `${a.bank_name} · ${a.account_name} ••${a.account_number_last4 ?? ''}` : '—'; };
  const canManage = s.can('manage_bank_transactions');
  const canReverse = canManage && s.can('approve') && t.status === 'posted' && t.category !== 'reversal';
  const doc = (docId: string | null, text: string) => docId ? <a className="link inline-flex items-center gap-1" href={`/api/documents/${docId}/download`}><FileText className="h-3.5 w-3.5" />{text}</a> : '—';
  const totalDr = (entries ?? []).reduce((a, e) => a + e.debit_kobo, 0);
  const totalCr = (entries ?? []).reduce((a, e) => a + e.credit_kobo, 0);

  return (
    <div className="space-y-4">
      <PageHeader title={`Transaction ${t.reference}`} back={{ href: `/bank?account=${t.bank_account_id}`, label: 'Bank & Cashbook' }}
        description={<span className="flex flex-wrap gap-1"><Badge status={t.status} />{t.category === 'reversal' && <Badge tone="amber">reversal entry</Badge>}{t.reconciled ? <Badge tone="green">reconciled</Badge> : <Badge status={t.verification_status} />}{t.duplicate_flag && <Badge tone="amber">confirmed non-duplicate</Badge>}{t.is_confidential && <Badge tone="purple">confidential</Badge>}</span>}
        actions={<>
          {s.can('export') && t.txn_type === 'payment' && <Link className="btn-outline" href={`/reports/preview?template=payment_voucher&transaction_id=${id}`}>Payment voucher</Link>}
          {s.can('export') && <Link className="btn-outline" href={`/reports/preview?template=payment_receipt&transaction_id=${id}`}>Receipt PDF</Link>}
          {canReverse && <Modal trigger="Reverse" triggerClassName="btn-danger" title={`Reverse ${t.reference}`}>
            <ActionForm action={reverseTransaction} className="space-y-3" confirm="Post a reversing entry? The original stays on record.">
              <input type="hidden" name="id" value={id} />
              <Alert tone="warning">A mirror entry is posted for the same amount; balances, allocations and beneficiary statements are restored. Record a replacement transaction afterwards if needed.</Alert>
              <Field label="Reason for reversal" required><textarea name="reason" required minLength={5} rows={3} className="input" /></Field>
              <SubmitButton variant="danger">Post reversal</SubmitButton>
            </ActionForm></Modal>}
        </>} />
      {sp.posted && <Alert tone="success">Transaction posted and ledger balanced.</Alert>}
      {related?.filter((r) => r.id !== id).map((r) => <Alert key={r.id} tone="info">{r.id === t.reversal_of ? 'This entry reverses ' : 'Reversed by '}<Link className="link" href={`/bank/transactions/${r.id}`}>{r.reference}</Link>{t.reversal_reason && ` — ${t.reversal_reason}`}</Alert>)}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Details" className="lg:col-span-2">
          <DL cols={3} items={[
            ['Amount', <Money key="a" kobo={t.amount_kobo} className="text-lg font-semibold" />], ['Direction', t.direction === 'credit' ? 'Credit (money in)' : 'Debit (money out)'], ['Transfer charges', <Money key="c" kobo={t.transfer_charges_kobo} />],
            ['Date & time', formatDateTime(t.txn_date)], ['Category', label(TXN_CATEGORIES, t.category)], ['Type', t.txn_type],
            ['Source account', acct(t.bank_account_id)], ['Counter account', t.counter_bank_account_id ? acct(t.counter_bank_account_id) : '—'], ['Payment method', t.payment_method],
            ['Sender', t.sender_name ?? '—'], ['Recipient', t.recipient_name ?? '—'], ['Recipient bank / account', `${t.recipient_bank ?? '—'} · ${accountDisplay(raw?.recipient_account_enc, t.recipient_account_last4, canSeeConf && s.can('view_confidential_finance'))}`],
            ['Company', company ? <Link key="co" className="link" href={`/companies/${company.id}`}>{company.name}</Link> : '—'], ['Refund application', app ? <Link key="ap" className="link" href={`/applications/${app.id}`}>{app.reference}</Link> : '—'],
            ['Payment request', t.payment_request_id ? <Link key="pr" className="link" href={`/payments/${t.payment_request_id}`}>Open</Link> : '—'],
            ['Bank reference', t.bank_reference ?? '—'], ['Session ID', t.session_id ?? '—'], ['Running balance after', <Money key="rb" kobo={t.running_balance_kobo} />],
            ['Purpose', t.purpose ?? '—'], ['Receipt', doc(t.receipt_document_id, 'View receipt')], ['Invoice', doc(t.invoice_document_id, 'View invoice')],
            ['Initiated by', names.get(t.initiated_by) ?? '—'], ['Approved by', names.get(t.approved_by) ?? '—'], ['Recorded by', `${names.get(t.recorded_by) ?? '—'} · ${formatDateTime(t.created_at)}`],
          ]} />
          {t.notes && <p className="mt-3 whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">{t.notes}</p>}
        </Card>
        <div className="space-y-4">
          <Card title="Verification">
            <p className="text-sm">Status: <Badge status={t.verification_status} /> {t.statement_line_id && <span className="text-xs text-slate-500">(matched to bank statement)</span>}</p>
            {canManage && !t.reconciled && <div className="mt-3 flex flex-wrap gap-2">
              {t.verification_status !== 'verified' && <ActionButton action={setVerification} fields={{ id, status: 'verified' }} className="btn-success btn-sm">Mark verified</ActionButton>}
              {t.verification_status !== 'disputed' && <ActionButton action={setVerification} fields={{ id, status: 'disputed' }} reasonPrompt="Why is this transaction disputed?" className="btn-outline btn-sm">Dispute</ActionButton>}
            </div>}
          </Card>
          {canManage && !t.receipt_document_id && t.status === 'posted' && (
            <Card title="Attach receipt">
              <ActionForm action={attachReceipt} className="space-y-2"><input type="hidden" name="id" value={id} /><input type="file" name="receipt" required className="input" /><SubmitButton variant="outline">Upload</SubmitButton></ActionForm>
              <p className="mt-2 text-xs text-slate-500">Once attached, a receipt cannot be replaced.</p>
            </Card>)}
        </div>
      </div>

      <Card title="Double-entry ledger lines">
        <table className="table"><thead><tr><th>Account</th><th>Memo</th><th className="num">Debit</th><th className="num">Credit</th></tr></thead>
          <tbody>{entries?.map((e) => { const la = e.ledger_accounts as unknown as { code: string; name: string } | null; return (
            <tr key={e.id}><td><span className="font-mono text-xs">{la?.code}</span> {la?.name}</td><td className="text-xs">{e.memo}</td><td className="num">{e.debit_kobo ? <Money kobo={e.debit_kobo} /> : ''}</td><td className="num">{e.credit_kobo ? <Money kobo={e.credit_kobo} /> : ''}</td></tr>); })}</tbody>
          <tfoot><tr className="font-semibold"><td className="px-3 py-2" colSpan={2}>Totals {totalDr === totalCr ? <Badge tone="green">balanced</Badge> : <Badge tone="red">unbalanced</Badge>}</td><td className="num px-3 py-2"><Money kobo={totalDr} /></td><td className="num px-3 py-2"><Money kobo={totalCr} /></td></tr></tfoot>
        </table>
      </Card>
    </div>
  );
}
