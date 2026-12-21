import Link from 'next/link';
import { Plus, Upload, Download } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Card, Money, Badge, TableWrap, EmptyState, Field, Pagination, Tabs } from '@/components/ui';
import { FilterBar, Modal, ActionForm, SubmitButton } from '@/components/client-ui';
import { TXN_CATEGORIES, label } from '@/lib/constants';
import { formatDate, formatDateTime, todayLagos } from '@/lib/dates';
import { koboToDecimalString } from '@/lib/money';
import { companyOptions } from '@/lib/lookups';
import { saveBankAccount, importStatement } from './actions';

export const metadata = { title: 'Bank & Cashbook' };
const PAGE = 50;

function AccountFields({ a }: { a?: Record<string, any> }) { // eslint-disable-line @typescript-eslint/no-explicit-any
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {a && <input type="hidden" name="id" value={a.id} />}
      <Field label="Bank name" required><input name="bank_name" required defaultValue={a?.bank_name} className="input" /></Field>
      <Field label="Account name" required><input name="account_name" required defaultValue={a?.account_name} className="input" /></Field>
      <Field label="Account number" hint={a ? `Stored encrypted (ends ${a.account_number_last4 ?? '—'}). Leave blank to keep.` : 'Stored encrypted'}><input name="account_number" inputMode="numeric" className="input" /></Field>
      <Field label="Account type"><select name="account_type" defaultValue={a?.account_type ?? 'current'} className="input">{['current', 'savings', 'domiciliary', 'escrow', 'other'].map((t) => <option key={t}>{t}</option>)}</select></Field>
      <Field label="Opening balance (₦)" hint="Locked once transactions exist"><input name="opening_balance" defaultValue={a ? koboToDecimalString(a.opening_balance_kobo) : '0.00'} className="input" /></Field>
      <Field label="Opening date"><input type="date" name="opening_date" defaultValue={a?.opening_date ?? todayLagos()} className="input" /></Field>
      <Field label="Status"><select name="status" defaultValue={a?.status ?? 'active'} className="input"><option>active</option><option>dormant</option><option>closed</option></select></Field>
      <label className="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" name="is_confidential" defaultChecked={a?.is_confidential} /> Confidential (clearance only)</label>
      <Field label="Notes" className="sm:col-span-2"><input name="notes" defaultValue={a?.notes ?? ''} className="input" /></Field>
    </div>
  );
}

export default async function BankPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ perm: 'view_bank_transactions', staff: true });
  const sp = await searchParams;
  const view = sp.tab ?? 'ledger';
  const supabase = await createClient();
  const [{ data: balances }, { data: accounts }, companies] = await Promise.all([
    supabase.from('v_bank_balances').select('*').order('bank_name'),
    supabase.from('bank_accounts').select('*').order('bank_name'),
    companyOptions(),
  ]);
  const canManage = s.can('manage_bank_transactions');
  const canAdmin = canManage && s.can('manage_settings');
  const page = Math.max(1, Number(sp.page ?? 1));
  const account = sp.account ?? balances?.[0]?.id;
  const from = sp.from ?? (view === 'daily' ? (sp.day ?? todayLagos()) : undefined);
  const to = sp.to ?? (view === 'daily' ? (sp.day ?? todayLagos()) : undefined);

  let q = supabase.from('v_cashbook').select('*', { count: 'exact' });
  if (account) q = q.eq('account_id', account);
  if (from) q = q.gte('txn_date', `${from}T00:00:00+01:00`);
  if (to) q = q.lte('txn_date', `${to}T23:59:59+01:00`);
  if (sp.category) q = q.eq('category', sp.category);
  if (sp.company) q = q.eq('company_id', sp.company);
  if (sp.status === 'unverified') q = q.eq('verification_status', 'unverified');
  if (sp.status === 'unreconciled') q = q.eq('reconciled', false);
  if (sp.status === 'reversed') q = q.eq('status', 'reversed');
  if (sp.status === 'duplicate') q = q.eq('duplicate_flag', true);
  if (sp.q) { const t = sp.q.replace(/[%,()]/g, ''); q = q.or(`reference.ilike.%${t}%,recipient_name.ilike.%${t}%,sender_name.ilike.%${t}%,bank_reference.ilike.%${t}%,purpose.ilike.%${t}%,session_id.ilike.%${t}%`); }
  const { data: rows, count } = await q.order('txn_date', { ascending: view !== 'ledger' }).order('created_at', { ascending: view !== 'ledger' })
    .range(view === 'ledger' ? (page - 1) * PAGE : 0, view === 'ledger' ? page * PAGE - 1 : 4999);

  // Monthly summary (per month: inflow, outflow, net) for the selected account
  let monthly: { month: string; inflow: number; outflow: number; closing: number }[] = [];
  if (view === 'monthly' && account) {
    const year = Number(sp.year ?? todayLagos().slice(0, 4));
    const { data: yr } = await supabase.from('v_cashbook').select('txn_date, effect_kobo, running_balance_kobo, created_at')
      .eq('account_id', account).gte('txn_date', `${year}-01-01T00:00:00+01:00`).lte('txn_date', `${year}-12-31T23:59:59+01:00`).order('txn_date').order('created_at').limit(20000);
    const map = new Map<string, { inflow: number; outflow: number; closing: number }>();
    for (const r of yr ?? []) {
      const m = new Date(r.txn_date).toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }).slice(0, 7);
      const e = map.get(m) ?? { inflow: 0, outflow: 0, closing: 0 };
      if (r.effect_kobo > 0) e.inflow += r.effect_kobo; else e.outflow -= r.effect_kobo;
      e.closing = r.running_balance_kobo; map.set(m, e);
    }
    monthly = [...map.entries()].map(([month, v]) => ({ month, ...v }));
  }
  const opening = rows?.length && view !== 'ledger' ? rows[0].running_balance_kobo - rows[0].effect_kobo : null;
  const inflow = (rows ?? []).filter((r) => r.effect_kobo > 0).reduce((a, r) => a + r.effect_kobo, 0);
  const outflow = (rows ?? []).filter((r) => r.effect_kobo < 0).reduce((a, r) => a - r.effect_kobo, 0);
  const qs = (o: Record<string, string | undefined>) => `/bank?${new URLSearchParams(Object.entries({ ...sp, ...o }).filter(([, v]) => v) as [string, string][]).toString()}`;
  const exportQs = new URLSearchParams(Object.entries({ template: view === 'daily' ? 'daily_cashbook' : 'bank_transactions', bank_account_id: account, from, to, category: sp.category, company_id: sp.company }).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <div className="space-y-4">
      <PageHeader title="Bank & Cashbook" description="Every naira in and out of the organisation’s registered bank accounts. Posted entries are never deleted — corrections are made by reversal."
        actions={<>
          {s.can('export') && <Link href={`/reports/preview?${exportQs}`} className="btn-outline"><Download className="h-4 w-4" /> Report</Link>}
          {canManage && accounts?.length ? <Modal trigger={<><Upload className="h-4 w-4" /> Import statement</>} triggerClassName="btn-outline" title="Import bank statement (CSV / Excel)">
            <ActionForm action={importStatement} className="space-y-3">
              <Field label="Bank account" required><select name="bank_account_id" defaultValue={account} className="input">{accounts.map((a) => <option key={a.id} value={a.id}>{a.bank_name} · {a.account_name} ••{a.account_number_last4}</option>)}</select></Field>
              <Field label="Statement file (.csv or .xlsx)" required hint="Columns detected automatically: Date, Narration/Description, Reference, Debit/Credit or Amount, Balance."><input type="file" name="file" accept=".csv,.xlsx" required className="input" /></Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Period start"><input type="date" name="period_start" className="input" /></Field>
                <Field label="Period end"><input type="date" name="period_end" className="input" /></Field>
                <Field label="Opening balance (₦)"><input name="opening_balance" className="input" /></Field>
                <Field label="Closing balance (₦)" hint="Defaults to the last balance in the file"><input name="closing_balance" className="input" /></Field>
              </div>
              <SubmitButton pendingText="Importing…">Import &amp; auto-match</SubmitButton>
            </ActionForm>
          </Modal> : null}
          {canManage && <Link href="/bank/new" className="btn-primary"><Plus className="h-4 w-4" /> Record transaction</Link>}
        </>} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {balances?.map((b) => (
          <div key={b.id} className={`card p-4 ${b.id === account ? 'ring-2 ring-emerald/50' : ''}`}>
            <div className="flex items-start justify-between gap-2">
              <Link href={qs({ account: b.id, page: undefined })} className="font-semibold hover:underline">{b.bank_name}</Link>
              <div className="flex gap-1">{b.is_confidential && <Badge tone="purple">confidential</Badge>}<Badge status={b.status} /></div>
            </div>
            <p className="text-xs text-slate-500">{b.account_name} · ••••{b.account_number_last4} · {b.account_type}</p>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <div><dt className="text-xs text-slate-500">Calculated balance</dt><dd className="font-semibold"><Money kobo={b.calculated_balance_kobo} /></dd></div>
              <div><dt className="text-xs text-slate-500">Reconciled balance</dt><dd>{b.reconciled_balance_kobo === null ? '—' : <Money kobo={b.reconciled_balance_kobo} />}<div className="text-xs text-slate-500">{b.reconciled_to ? `to ${formatDate(b.reconciled_to)}` : 'never reconciled'}</div></dd></div>
            </dl>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <Link className="link" href={`/bank/reconcile/${b.id}`}>Reconcile</Link>
              {b.unmatched_lines > 0 && <Badge tone="amber">{b.unmatched_lines} unmatched statement line(s)</Badge>}
              {b.unmatched_transactions > 0 && <Badge tone="gray">{b.unmatched_transactions} unverified against statement</Badge>}
              {canAdmin && <span className="ml-auto"><Modal trigger="Edit" triggerClassName="btn-ghost btn-sm" title="Edit bank account" wide>
                <ActionForm action={saveBankAccount} className="space-y-3"><AccountFields a={accounts?.find((a) => a.id === b.id)} /><SubmitButton>Save</SubmitButton></ActionForm></Modal></span>}
            </div>
          </div>))}
        {canAdmin && (
          <div className="card flex items-center justify-center p-4">
            <Modal trigger={<><Plus className="h-4 w-4" /> Register bank account</>} triggerClassName="btn-outline" title="Register bank account" wide>
              <ActionForm action={saveBankAccount} className="space-y-3"><AccountFields /><SubmitButton>Register account</SubmitButton></ActionForm>
            </Modal>
          </div>)}
      </div>
      {!balances?.length && <EmptyState title="No bank accounts registered">{canAdmin ? 'Register the organisation’s bank accounts to start the cashbook.' : 'Ask an administrator to register bank accounts.'}</EmptyState>}

      {!!balances?.length && <>
        <Tabs base={qs({ tab: undefined, page: undefined, from: undefined, to: undefined, day: undefined })} active={view}
          tabs={[{ key: 'ledger', label: 'Transactions' }, { key: 'daily', label: 'Daily cashbook' }, { key: 'monthly', label: 'Monthly cashbook' }]} />
        <FilterBar>
          <input type="hidden" name="tab" value={view} /><input type="hidden" name="account" value={account} />
          {view === 'daily' && <input type="date" name="day" defaultValue={sp.day ?? todayLagos()} className="input w-auto" />}
          {view === 'ledger' && <><input type="date" name="from" defaultValue={sp.from} className="input w-auto" aria-label="From" /><input type="date" name="to" defaultValue={sp.to} className="input w-auto" aria-label="To" /></>}
          {view === 'monthly' && <input name="year" type="number" defaultValue={sp.year ?? todayLagos().slice(0, 4)} className="input w-28" aria-label="Year" />}
          {view !== 'monthly' && <>
            <input name="q" defaultValue={sp.q} placeholder="Search reference, recipient, sender, purpose…" className="input w-64" />
            <select name="category" defaultValue={sp.category ?? ''} className="input w-auto"><option value="">All categories</option>{Object.entries(TXN_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <select name="company" defaultValue={sp.company ?? ''} className="input w-auto"><option value="">All companies</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
            <select name="status" defaultValue={sp.status ?? ''} className="input w-auto"><option value="">Any status</option><option value="unverified">Unverified</option><option value="unreconciled">Unreconciled</option><option value="reversed">Reversed</option><option value="duplicate">Flagged duplicates</option></select>
          </>}
          <button className="btn-outline">Apply</button>
        </FilterBar>

        {view === 'monthly' ? (
          <TableWrap><table className="table"><thead><tr><th>Month</th><th className="num">Inflow</th><th className="num">Outflow</th><th className="num">Net</th><th className="num">Closing balance</th><th /></tr></thead>
            <tbody>{monthly.map((m) => <tr key={m.month}><td>{new Date(m.month + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</td>
              <td className="num"><Money kobo={m.inflow} /></td><td className="num"><Money kobo={m.outflow} /></td><td className="num"><Money kobo={m.inflow - m.outflow} /></td><td className="num font-semibold"><Money kobo={m.closing} /></td>
              <td><Link className="link text-xs" href={qs({ tab: 'ledger', from: `${m.month}-01`, to: `${m.month}-${new Date(Number(m.month.slice(0, 4)), Number(m.month.slice(5)), 0).getDate()}` })}>Transactions</Link></td></tr>)}
              {!monthly.length && <tr><td colSpan={6} className="text-slate-500">No movements in this year.</td></tr>}</tbody>
            <tfoot><tr className="font-semibold"><td className="px-3 py-2">Total</td><td className="num px-3 py-2"><Money kobo={monthly.reduce((a, m) => a + m.inflow, 0)} /></td><td className="num px-3 py-2"><Money kobo={monthly.reduce((a, m) => a + m.outflow, 0)} /></td><td className="num px-3 py-2"><Money kobo={monthly.reduce((a, m) => a + m.inflow - m.outflow, 0)} /></td><td colSpan={2} /></tr></tfoot></table></TableWrap>
        ) : (
          <>
            {view === 'daily' && (
              <div className="grid gap-3 sm:grid-cols-4">
                <Card><p className="text-xs text-slate-500">Opening balance</p><p className="text-lg font-semibold">{opening === null ? '—' : <Money kobo={opening} />}</p></Card>
                <Card><p className="text-xs text-slate-500">Receipts</p><p className="text-lg font-semibold text-emerald"><Money kobo={inflow} /></p></Card>
                <Card><p className="text-xs text-slate-500">Payments</p><p className="text-lg font-semibold"><Money kobo={outflow} /></p></Card>
                <Card><p className="text-xs text-slate-500">Closing balance</p><p className="text-lg font-semibold">{rows?.length ? <Money kobo={rows[rows.length - 1].running_balance_kobo} /> : '—'}</p></Card>
              </div>)}
            <TableWrap>
              <table className="table">
                <thead><tr><th>Date</th><th>Reference</th><th>Category</th><th>Counterparty</th><th>Purpose</th><th className="num">Money in</th><th className="num">Money out</th><th className="num">Balance</th><th>Status</th></tr></thead>
                <tbody>
                  {rows?.map((r) => (
                    <tr key={r.id + r.account_id} className={r.status === 'reversed' ? 'opacity-60' : ''}>
                      <td className="whitespace-nowrap text-xs">{formatDateTime(r.txn_date)}</td>
                      <td><Link className="link font-mono text-xs" href={`/bank/transactions/${r.id}`}>{r.reference}</Link>{r.bank_reference && <div className="text-xs text-slate-500">{r.bank_reference}</div>}</td>
                      <td className="text-xs">{label(TXN_CATEGORIES, r.category)}</td>
                      <td className="text-sm">{r.effect_kobo > 0 ? r.sender_name : r.recipient_name}{r.recipient_account_last4 && r.effect_kobo < 0 && <div className="text-xs text-slate-500">{r.recipient_bank} ••{r.recipient_account_last4}</div>}</td>
                      <td className="max-w-[16rem] truncate text-xs" title={r.purpose ?? ''}>{r.purpose}</td>
                      <td className="num text-emerald">{r.effect_kobo > 0 ? <Money kobo={r.effect_kobo} /> : ''}</td>
                      <td className="num">{r.effect_kobo < 0 ? <Money kobo={-r.effect_kobo} /> : ''}</td>
                      <td className="num font-medium"><Money kobo={r.running_balance_kobo} /></td>
                      <td className="space-x-1 whitespace-nowrap">{r.status === 'reversed' ? <Badge tone="red">reversed</Badge> : r.category === 'reversal' ? <Badge tone="amber">reversal</Badge> : null}
                        {r.reconciled ? <Badge tone="green">reconciled</Badge> : <Badge status={r.verification_status} />}{r.duplicate_flag && <Badge tone="amber">dup?</Badge>}</td>
                    </tr>))}
                  {!rows?.length && <tr><td colSpan={9} className="text-slate-500">No transactions match these filters.</td></tr>}
                </tbody>
              </table>
            </TableWrap>
            {view === 'ledger' && <Pagination page={page} pageSize={PAGE} total={count ?? 0} base={qs({ page: undefined })} />}
          </>)}
      </>}
    </div>
  );
}
