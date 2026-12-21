import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Card, Money, Badge, Alert, DL, TableWrap } from '@/components/ui';
import { ActionForm, ActionButton, SubmitButton } from '@/components/client-ui';
import { formatDate, formatDateTime } from '@/lib/dates';
import { autoMatch, matchLine, unmatchLine, ignoreLine, startReconciliation, completeReconciliation } from '../../actions';

export const metadata = { title: 'Bank reconciliation' };

export default async function ReconcilePage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ perm: 'view_bank_transactions', staff: true });
  const { accountId } = await params; const sp = await searchParams;
  const supabase = await createClient();
  const { data: acct } = await supabase.from('v_bank_balances').select('*').eq('id', accountId).single();
  if (!acct) notFound();
  const { data: statements } = await supabase.from('bank_statements').select('*').eq('bank_account_id', accountId).order('period_end', { ascending: false });
  const st = statements?.find((x) => x.id === sp.statement) ?? statements?.[0];
  const [{ data: lines }, { data: recons }, { data: openTxns }] = await Promise.all([
    st ? supabase.from('bank_statement_lines').select('*').eq('statement_id', st.id).order('line_date') : Promise.resolve({ data: [] as any[] }), // eslint-disable-line @typescript-eslint/no-explicit-any
    supabase.from('reconciliations').select('*').eq('bank_account_id', accountId).order('period_end', { ascending: false }),
    supabase.from('v_cashbook').select('id, reference, txn_date, effect_kobo, recipient_name, sender_name, bank_reference, statement_line_id')
      .eq('account_id', accountId).eq('bank_account_id', accountId).is('statement_line_id', null).order('txn_date', { ascending: false }).limit(500),
  ]);
  const canManage = s.can('manage_bank_transactions');
  const recon = recons?.find((r) => r.statement_id === st?.id);
  const unmatched = (lines ?? []).filter((l) => l.status === 'unmatched');
  const fmtAmt = (k: number) => <span className={k > 0 ? 'text-emerald' : ''}>{k > 0 ? '+' : '−'}<Money kobo={Math.abs(k)} /></span>;

  return (
    <div className="space-y-4">
      <PageHeader title={`Reconcile · ${acct.bank_name}`} description={`${acct.account_name} ••••${acct.account_number_last4 ?? ''}`} back={{ href: `/bank?account=${accountId}`, label: 'Bank & Cashbook' }}
        actions={s.can('export') && <Link className="btn-outline" href={`/reports/preview?template=bank_reconciliation&bank_account_id=${accountId}${st ? `&statement_id=${st.id}` : ''}`}>Reconciliation report</Link>} />
      {sp.note && <Alert tone="success">{sp.note}</Alert>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Balances"><DL items={[['Calculated (ledger) balance', <Money key="c" kobo={acct.calculated_balance_kobo} />], ['Last reconciled balance', acct.reconciled_balance_kobo === null ? '—' : <Money key="r" kobo={acct.reconciled_balance_kobo} />],
          ['Reconciled to', formatDate(acct.reconciled_to)], ['Unmatched ledger entries', String(openTxns?.length ?? 0)]]} /></Card>
        <Card title="Statements" className="lg:col-span-2">
          {!statements?.length ? <p className="text-sm text-slate-500">No statements imported yet. Use “Import statement” on the Bank &amp; Cashbook page.</p> : (
            <ul className="divide-y divide-slate-100 text-sm dark:divide-navy-700">{statements.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-2 py-2">
                <Link className={x.id === st?.id ? 'font-semibold text-emerald' : 'link'} href={`/bank/reconcile/${accountId}?statement=${x.id}`}>{formatDate(x.period_start)} – {formatDate(x.period_end)}</Link>
                <span className="text-xs text-slate-500">{x.source_filename}</span><span className="ml-auto">Closing <Money kobo={x.closing_balance_kobo} /></span>
                {x.document_id && <a className="link text-xs" href={`/api/documents/${x.document_id}/download`}>file</a>}
              </li>))}</ul>)}
        </Card>
      </div>

      {st && (
        <Card title={`Statement ${formatDate(st.period_start)} – ${formatDate(st.period_end)}`} actions={canManage && <ActionButton action={autoMatch} fields={{ statement_id: st.id }} className="btn-outline btn-sm">Auto-match</ActionButton>}>
          <div className="mb-3 grid gap-3 sm:grid-cols-4 text-sm">
            <div>Lines: <strong>{lines?.length ?? 0}</strong></div><div>Matched: <strong>{lines?.filter((l) => l.status === 'matched').length ?? 0}</strong></div>
            <div>Unmatched: <strong className={unmatched.length ? 'text-amber-600' : ''}>{unmatched.length}</strong></div><div>Ignored: <strong>{lines?.filter((l) => l.status === 'ignored').length ?? 0}</strong></div>
          </div>
          <TableWrap>
            <table className="table">
              <thead><tr><th>Date</th><th>Description</th><th>Reference</th><th className="num">Amount</th><th className="num">Balance</th><th>Status</th><th>Ledger match</th></tr></thead>
              <tbody>{lines?.map((l) => {
                const candidates = (openTxns ?? []).filter((t) => t.effect_kobo === l.amount_kobo);
                return (
                  <tr key={l.id} className={l.status === 'unmatched' ? 'bg-amber-50/50 dark:bg-amber-500/5' : ''}>
                    <td className="whitespace-nowrap">{formatDate(l.line_date)}</td><td className="max-w-[18rem] text-xs">{l.description}</td><td className="text-xs">{l.reference}</td>
                    <td className="num">{fmtAmt(l.amount_kobo)}</td><td className="num">{l.balance_kobo === null ? '' : <Money kobo={l.balance_kobo} />}</td>
                    <td><Badge status={l.status} /></td>
                    <td className="min-w-[16rem]">
                      {l.status === 'matched' && <div className="flex items-center gap-2"><Link className="link text-xs" href={`/bank/transactions/${l.matched_transaction_id}`}>View entry</Link>
                        {canManage && !recon?.completed_at && <ActionButton action={unmatchLine} fields={{ line_id: l.id }} className="btn-ghost btn-sm">Unmatch</ActionButton>}</div>}
                      {l.status === 'unmatched' && canManage && (
                        <div className="flex flex-wrap items-center gap-1">
                          <ActionForm action={matchLine} className="flex gap-1"><input type="hidden" name="line_id" value={l.id} />
                            <select name="transaction_id" className="input py-1 text-xs"><option value="">{candidates.length ? 'Choose entry…' : 'No same-amount entry'}</option>
                              {(candidates.length ? candidates : (openTxns ?? []).slice(0, 100)).map((t) => <option key={t.id} value={t.id}>{t.reference} · {formatDate(t.txn_date)} · {(t.effect_kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 })} · {t.recipient_name ?? t.sender_name ?? ''}</option>)}</select>
                            <SubmitButton variant="outline" className="btn-sm">Match</SubmitButton></ActionForm>
                          <ActionButton action={ignoreLine} fields={{ line_id: l.id }} reasonPrompt="Why ignore this statement line?" className="btn-ghost btn-sm">Ignore</ActionButton>
                          <Link className="link text-xs" href={`/bank/new?bank_account_id=${accountId}&amount=${Math.abs(l.amount_kobo) / 100}&category=${l.amount_kobo > 0 ? 'other_income' : 'bank_charges'}`}>Record missing entry</Link>
                        </div>)}
                      {l.status === 'ignored' && canManage && <ActionButton action={ignoreLine} fields={{ line_id: l.id, restore: '1' }} className="btn-ghost btn-sm">Restore</ActionButton>}
                    </td>
                  </tr>);
              })}</tbody>
            </table>
          </TableWrap>

          <div className="mt-4 rounded-lg border border-slate-200 p-4 dark:border-navy-600">
            <h3 className="mb-2 text-sm font-semibold">Reconciliation</h3>
            {!recon ? (canManage ? <ActionForm action={startReconciliation} className="flex flex-wrap items-end gap-2"><input type="hidden" name="statement_id" value={st.id} />
                <input name="notes" placeholder="Notes (optional)" className="input w-72" /><SubmitButton variant="outline">Prepare reconciliation</SubmitButton></ActionForm>
              : <p className="text-sm text-slate-500">Not started.</p>) : (
              <div className="space-y-3">
                <DL cols={4} items={[['Statement closing balance', <Money key="s" kobo={recon.statement_balance_kobo} />], ['Ledger balance at period end', <Money key="l" kobo={recon.ledger_balance_kobo} />],
                  ['Difference', <Money key="d" kobo={recon.difference_kobo} className={recon.difference_kobo ? 'text-danger font-semibold' : 'text-emerald font-semibold'} />], ['Status', <Badge key="st" status={recon.status} />]]} />
                {recon.difference_kobo !== 0 && <Alert tone="warning">The statement and ledger differ. Record missing entries (bank charges, unrecorded receipts) or investigate unmatched lines before completing.</Alert>}
                {unmatched.length > 0 && <Alert tone="info">{unmatched.length} statement line(s) are still unmatched.</Alert>}
                {recon.status === 'completed' ? <p className="text-sm">Completed by {recon.completed_by ? 'an authorised approver' : '—'} on {formatDateTime(recon.completed_at)}.</p>
                  : canManage && s.can('approve') && <ActionButton action={completeReconciliation} fields={{ id: recon.id }} confirm={recon.difference_kobo !== 0 ? 'There is an unexplained difference. Complete anyway? The difference stays on record.' : 'Complete this reconciliation?'} className="btn-success btn-sm">Complete reconciliation</ActionButton>}
              </div>)}
          </div>
        </Card>)}
    </div>
  );
}
