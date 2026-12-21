'use server';
import { revalidatePath } from 'next/cache';
import Papa from 'papaparse';
import ExcelJS from 'exceljs';
import { createClient } from '@/lib/supabase/server';
import { assertPerm } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { parseNaira } from '@/lib/money';
import { parseDateInput } from '@/lib/dates';
import { sealAccountNumber } from '@/lib/crypto';
import { maybeUpload, uploadDocument } from '@/lib/storage';
import { rowsFromGrid } from '@/lib/statement-import';
import { str, bool } from '@/lib/utils';

export async function saveBankAccount(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_bank_transactions', 'manage_settings');
    const supabase = await createClient();
    const id = str(fd, 'id');
    const row: Record<string, unknown> = {
      bank_name: str(fd, 'bank_name'), account_name: str(fd, 'account_name'), account_type: str(fd, 'account_type') ?? 'current',
      status: str(fd, 'status') ?? 'active', is_confidential: bool(fd, 'is_confidential'), notes: str(fd, 'notes'),
      opening_balance_kobo: parseNaira(str(fd, 'opening_balance')) ?? 0,
    };
    const od = parseDateInput(str(fd, 'opening_date'));
    if (od) row.opening_date = od;
    const acct = str(fd, 'account_number');
    if (acct) { const s = sealAccountNumber(acct); row.account_number_enc = s.enc; row.account_number_last4 = s.last4; }
    if (id) check(await supabase.from('bank_accounts').update(row).eq('id', id));
    else check(await supabase.from('bank_accounts').insert(row));
    revalidatePath('/bank');
    return { message: 'Bank account saved.' };
  });
}

/** Records a bank movement; the database posts balanced double-entry ledger lines. */
export async function postTransaction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_bank_transactions');
    const supabase = await createClient();
    const amount = parseNaira(str(fd, 'amount'));
    if (!amount || amount <= 0) throw new Error('Enter an amount greater than zero');
    const companyId = str(fd, 'company_id');
    const date = parseDateInput(str(fd, 'txn_date'));
    if (!date) throw new Error('Transaction date is required');
    const time = (str(fd, 'txn_time') ?? '12:00').slice(0, 5);
    const iso = `${date}T${time}:00+01:00`; // Africa/Lagos (WAT, no daylight saving)
    const acct = sealAccountNumber(str(fd, 'recipient_account'));
    const receipt = await maybeUpload(fd, 'receipt', { companyId, folderPrefix: '13.', description: 'Transaction receipt' });
    const invoice = await maybeUpload(fd, 'invoice', { companyId, folderPrefix: '13.', description: 'Supporting invoice' });
    const payload = {
      txn_date: iso, category: str(fd, 'category'), amount_kobo: amount, transfer_charges_kobo: parseNaira(str(fd, 'transfer_charges')) ?? 0,
      bank_account_id: str(fd, 'bank_account_id'), counter_bank_account_id: str(fd, 'counter_bank_account_id'),
      sender_name: str(fd, 'sender_name'), recipient_name: str(fd, 'recipient_name'), recipient_bank: str(fd, 'recipient_bank'),
      recipient_account_enc: acct.enc, recipient_account_last4: acct.last4,
      company_id: companyId, application_id: str(fd, 'application_id'), allocation_id: str(fd, 'allocation_id'),
      facilitator_assignment_id: str(fd, 'facilitator_assignment_id'), engagement_id: str(fd, 'engagement_id'), beneficiary_id: str(fd, 'beneficiary_id'),
      purpose: str(fd, 'purpose'), bank_reference: str(fd, 'bank_reference'), session_id: str(fd, 'session_id'),
      payment_method: str(fd, 'payment_method') ?? 'transfer', receipt_document_id: receipt, invoice_document_id: invoice,
      initiated_by: str(fd, 'initiated_by'), approved_by: str(fd, 'approved_by'), notes: str(fd, 'notes'),
      is_confidential: bool(fd, 'is_confidential'), confirm_duplicate: bool(fd, 'confirm_duplicate'), confirm_overpayment: bool(fd, 'confirm_overpayment'),
    };
    await fillRecipient(supabase, payload);
    const { data, error } = await supabase.rpc('post_transaction', { p: payload });
    if (error) {
      if (error.message.includes('DUPLICATE_SUSPECTED'))
        throw new Error('A transaction with the same account, amount, date and reference/recipient already exists. If this is genuinely a separate payment, tick “This is not a duplicate” and post again.');
      if (error.message.includes('OVERPAYMENT'))
        throw new Error(`${error.message.replace(/^.*OVERPAYMENT:\s*/, 'This payment exceeds the outstanding balance: ').replace(/(\d+) kobo/, (_m, k) => `₦${(Number(k) / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 })}`)}. Tick “Confirm overpayment” only if it is authorised.`);
      throw error;
    }
    revalidatePath('/bank');
    return { redirect: `/bank/transactions/${data}?posted=1` };
  });
}

/** When the recipient is a registered beneficiary and no recipient details were typed, use the beneficiary's stored bank details. */
async function fillRecipient(supabase: Awaited<ReturnType<typeof createClient>>, p: Record<string, unknown>) {
  if (p.recipient_name || p.recipient_account_enc) return;
  let benId = p.beneficiary_id as string | null;
  if (!benId && p.facilitator_assignment_id) {
    const { data } = await supabase.from('facilitator_assignments').select('facilitators(beneficiary_id)').eq('id', p.facilitator_assignment_id).single();
    benId = (data?.facilitators as unknown as { beneficiary_id: string | null } | null)?.beneficiary_id ?? null;
  }
  if (!benId && p.engagement_id) {
    const { data } = await supabase.from('provider_engagements').select('service_providers(beneficiary_id)').eq('id', p.engagement_id).single();
    benId = (data?.service_providers as unknown as { beneficiary_id: string | null } | null)?.beneficiary_id ?? null;
  }
  if (!benId) return;
  const { data: b } = await supabase.from('beneficiaries').select('name, bank_name, account_number_enc, account_number_last4').eq('id', benId).single();
  if (!b) return;
  p.recipient_name = b.name; p.recipient_bank = p.recipient_bank ?? b.bank_name;
  p.recipient_account_enc = b.account_number_enc; p.recipient_account_last4 = b.account_number_last4;
}

export async function reverseTransaction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_bank_transactions', 'approve');
    const supabase = await createClient();
    const reason = str(fd, 'reason');
    if (!reason || reason.length < 5) throw new Error('Give a reason of at least 5 characters');
    check(await supabase.rpc('reverse_transaction', { p_txn: str(fd, 'id'), p_reason: reason }));
    revalidatePath(`/bank/transactions/${str(fd, 'id')}`);
    return { message: 'Reversal posted. The original entry is retained with its full history.' };
  });
}

export async function setVerification(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_bank_transactions');
    const supabase = await createClient();
    const id = str(fd, 'id')!;
    check(await supabase.rpc('set_change_reason', { p_reason: str(fd, 'reason') ?? `Verification: ${str(fd, 'status')}` }));
    check(await supabase.from('transactions').update({ verification_status: str(fd, 'status') }).eq('id', id));
    revalidatePath(`/bank/transactions/${id}`);
  });
}

export async function attachReceipt(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_bank_transactions');
    const supabase = await createClient();
    const id = str(fd, 'id')!;
    const { data: t } = await supabase.from('transactions').select('company_id, receipt_document_id').eq('id', id).single();
    if (!t) throw new Error('Transaction not found');
    if (t.receipt_document_id) throw new Error('A receipt is already attached and cannot be replaced');
    const docId = await maybeUpload(fd, 'receipt', { companyId: t.company_id, folderPrefix: '13.', description: 'Transaction receipt' });
    if (!docId) throw new Error('Choose a file');
    check(await supabase.from('transactions').update({ receipt_document_id: docId }).eq('id', id));
    revalidatePath(`/bank/transactions/${id}`);
  });
}

// ---------------- Statements & reconciliation ----------------
async function fileToGrid(file: File): Promise<unknown[][]> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'csv') return Papa.parse<unknown[]>(await file.text(), { skipEmptyLines: true }).data;
  if (ext === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const ws = wb.worksheets[0];
    if (!ws) throw new Error('The workbook has no sheets');
    const grid: unknown[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      grid.push((row.values as unknown[]).slice(1).map((v) => {
        if (v && typeof v === 'object' && 'result' in v) return (v as { result: unknown }).result;
        if (v && typeof v === 'object' && 'text' in v) return (v as { text: unknown }).text;
        return v;
      }));
    });
    return grid;
  }
  throw new Error('Upload a .csv or .xlsx statement export');
}

export async function importStatement(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_bank_transactions');
    const supabase = await createClient();
    const accountId = str(fd, 'bank_account_id');
    if (!accountId) throw new Error('Choose the bank account');
    const file = fd.get('file');
    if (!(file instanceof File) || file.size === 0) throw new Error('Choose a statement file');
    const { rows, skipped, errors } = rowsFromGrid(await fileToGrid(file));
    if (!rows.length) throw new Error(errors[0] ?? 'No transaction rows were found in the file');
    const dates = rows.map((r) => r.date).sort();
    const closing = parseNaira(str(fd, 'closing_balance')) ?? rows[rows.length - 1].balance_kobo;
    if (closing === null || closing === undefined) throw new Error('Enter the statement closing balance (the file has no balance column)');
    const docId = await uploadDocument({ file, description: `Bank statement ${dates[0]} to ${dates[dates.length - 1]}`, confidential: true });
    const { data: st, error } = await supabase.from('bank_statements').insert({
      bank_account_id: accountId, period_start: parseDateInput(str(fd, 'period_start')) ?? dates[0],
      period_end: parseDateInput(str(fd, 'period_end')) ?? dates[dates.length - 1],
      opening_balance_kobo: parseNaira(str(fd, 'opening_balance')), closing_balance_kobo: closing, document_id: docId, source_filename: file.name,
    }).select('id').single();
    if (error || !st) throw error ?? new Error('Could not create statement');
    const ins = check(await supabase.rpc('import_statement_lines', { p_statement: st.id, p_rows: rows })) as { inserted: number; duplicates: number }[];
    const matched = check(await supabase.rpc('auto_match_statement', { p_statement: st.id }));
    revalidatePath('/bank');
    const note = `Imported ${ins[0]?.inserted ?? 0} line(s); ${ins[0]?.duplicates ?? 0} already-imported line(s) ignored; ${skipped} non-transaction row(s) skipped; ${matched ?? 0} matched automatically.`;
    return { redirect: `/bank/reconcile/${accountId}?statement=${st.id}&note=${encodeURIComponent(note)}` };
  });
}

export async function autoMatch(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_bank_transactions');
    const supabase = await createClient();
    const n = check(await supabase.rpc('auto_match_statement', { p_statement: str(fd, 'statement_id') }));
    revalidatePath('/bank', 'layout');
    return { message: `${n ?? 0} line(s) matched.` };
  });
}

export async function matchLine(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_bank_transactions');
    const supabase = await createClient();
    const txn = str(fd, 'transaction_id');
    if (!txn) throw new Error('Choose a ledger transaction');
    check(await supabase.rpc('match_statement_line', { p_line: str(fd, 'line_id'), p_txn: txn }));
    revalidatePath('/bank', 'layout');
  });
}

export async function unmatchLine(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_bank_transactions');
    const supabase = await createClient();
    check(await supabase.rpc('unmatch_statement_line', { p_line: str(fd, 'line_id') }));
    revalidatePath('/bank', 'layout');
  });
}

export async function ignoreLine(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_bank_transactions');
    const supabase = await createClient();
    check(await supabase.rpc('set_change_reason', { p_reason: str(fd, 'reason') ?? 'Statement line status changed' }));
    check(await supabase.from('bank_statement_lines').update({ status: str(fd, 'restore') ? 'unmatched' : 'ignored' }).eq('id', str(fd, 'line_id')).neq('status', 'matched'));
    revalidatePath('/bank', 'layout');
  });
}

export async function startReconciliation(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_bank_transactions');
    const supabase = await createClient();
    const { data: st } = await supabase.from('bank_statements').select('*').eq('id', str(fd, 'statement_id')).single();
    if (!st) throw new Error('Statement not found');
    const asOf = new Date(`${st.period_end}T23:59:59+01:00`).toISOString();
    const ledger = check(await supabase.rpc('bank_ledger_balance', { p_bank: st.bank_account_id, p_as_of: asOf }));
    check(await supabase.from('reconciliations').insert({ bank_account_id: st.bank_account_id, statement_id: st.id, period_end: st.period_end,
      statement_balance_kobo: st.closing_balance_kobo, ledger_balance_kobo: ledger ?? 0, notes: str(fd, 'notes') }));
    revalidatePath('/bank', 'layout');
  });
}

export async function completeReconciliation(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_bank_transactions', 'approve');
    const supabase = await createClient();
    check(await supabase.rpc('complete_reconciliation', { p_recon: str(fd, 'id') }));
    revalidatePath('/bank', 'layout');
    return { message: 'Reconciliation completed; matched transactions are now marked reconciled.' };
  });
}
