'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { assertPerm } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { parseNaira } from '@/lib/money';
import { parseDateInput } from '@/lib/dates';
import { uploadDocument } from '@/lib/storage';
import { str, bool } from '@/lib/utils';

async function uploadAll(fd: FormData, companyId: string | null): Promise<string[]> {
  const ids: string[] = [];
  for (const f of fd.getAll('documents')) {
    if (f instanceof File && f.size > 0) ids.push(await uploadDocument({ file: f, companyId, folderPrefix: '11.', description: 'Payment request support' }));
  }
  return ids;
}

export async function createPaymentRequest(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('create');
    const supabase = await createClient();
    const amount = parseNaira(str(fd, 'amount'));
    if (!amount || amount <= 0) throw new Error('Enter an amount greater than zero');
    let companyId = str(fd, 'company_id');
    if (!companyId && str(fd, 'application_id')) {
      const { data } = await supabase.from('refund_applications').select('company_id').eq('id', str(fd, 'application_id')).single();
      companyId = data?.company_id ?? null;
    }
    let beneficiaryId = str(fd, 'beneficiary_id');
    if (!beneficiaryId && str(fd, 'facilitator_assignment_id')) {
      const { data } = await supabase.from('facilitator_assignments').select('facilitators(beneficiary_id)').eq('id', str(fd, 'facilitator_assignment_id')).single();
      beneficiaryId = (data?.facilitators as unknown as { beneficiary_id: string } | null)?.beneficiary_id ?? null;
    }
    if (!beneficiaryId && str(fd, 'engagement_id')) {
      const { data } = await supabase.from('provider_engagements').select('service_providers(beneficiary_id)').eq('id', str(fd, 'engagement_id')).single();
      beneficiaryId = (data?.service_providers as unknown as { beneficiary_id: string } | null)?.beneficiary_id ?? null;
    }
    if (!beneficiaryId) throw new Error('Choose the beneficiary (or a facilitator share / engagement that has one)');
    const docs = await uploadAll(fd, companyId);
    const { data, error } = await supabase.from('payment_requests').insert({
      beneficiary_id: beneficiaryId, beneficiary_name: '-', amount_kobo: amount, purpose: str(fd, 'purpose'), category: str(fd, 'category'),
      company_id: companyId, application_id: str(fd, 'application_id'), allocation_id: str(fd, 'allocation_id'),
      facilitator_assignment_id: str(fd, 'facilitator_assignment_id'), engagement_id: str(fd, 'engagement_id'),
      source_bank_account_id: str(fd, 'source_bank_account_id'), supporting_document_ids: docs, notes: str(fd, 'notes'),
      is_confidential: bool(fd, 'is_confidential'),
    }).select('id').single();
    if (error || !data) throw error ?? new Error('Could not create request');
    if (bool(fd, 'submit')) check(await supabase.rpc('submit_payment_request', { p_req: data.id }));
    revalidatePath('/payments');
    return { redirect: `/payments/${data.id}` };
  });
}

export async function addSupportingDocs(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('create');
    const supabase = await createClient();
    const id = str(fd, 'id')!;
    const { data: r } = await supabase.from('payment_requests').select('company_id, supporting_document_ids').eq('id', id).single();
    if (!r) throw new Error('Request not found');
    const ids = await uploadAll(fd, r.company_id);
    if (!ids.length) throw new Error('Choose at least one file');
    check(await supabase.from('payment_requests').update({ supporting_document_ids: [...(r.supporting_document_ids ?? []), ...ids] }).eq('id', id));
    revalidatePath(`/payments/${id}`);
  });
}

export async function deleteDraft(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const supabase = await createClient();
    check(await supabase.from('payment_requests').delete().eq('id', str(fd, 'id')).eq('status', 'draft'));
    revalidatePath('/payments');
    return { redirect: '/payments' };
  });
}

export async function submitRequest(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('create');
    const supabase = await createClient();
    check(await supabase.rpc('submit_payment_request', { p_req: str(fd, 'id') }));
    revalidatePath(`/payments/${str(fd, 'id')}`);
    return { message: 'Submitted for approval. Approvers have been notified.' };
  });
}

export async function decideRequest(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('approve');
    const supabase = await createClient();
    const decision = str(fd, 'decision');
    check(await supabase.rpc('decide_payment_request', { p_req: str(fd, 'id'), p_decision: decision, p_comments: str(fd, 'comments') ?? str(fd, 'reason') }));
    revalidatePath(`/payments/${str(fd, 'id')}`);
    return { message: decision === 'approved' ? 'Approval recorded.' : 'Request rejected.' };
  });
}

export async function markProcessing(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_bank_transactions');
    const supabase = await createClient();
    check(await supabase.rpc('mark_payment_processing', { p_req: str(fd, 'id') }));
    revalidatePath(`/payments/${str(fd, 'id')}`);
  });
}

export async function recordPayment(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_bank_transactions');
    const supabase = await createClient();
    const id = str(fd, 'id')!;
    const { data: r } = await supabase.from('payment_requests').select('company_id').eq('id', id).single();
    const f = fd.get('receipt');
    const receipt = f instanceof File && f.size > 0 ? await uploadDocument({ file: f, companyId: r?.company_id, folderPrefix: '13.', description: 'Payment receipt' }) : null;
    const date = parseDateInput(str(fd, 'txn_date'));
    if (!date) throw new Error('Payment date is required');
    const p = {
      txn_date: `${date}T${(str(fd, 'txn_time') ?? '12:00').slice(0, 5)}:00+01:00`, bank_account_id: str(fd, 'bank_account_id'),
      bank_reference: str(fd, 'bank_reference'), session_id: str(fd, 'session_id'), payment_method: str(fd, 'payment_method') ?? 'transfer',
      transfer_charges_kobo: parseNaira(str(fd, 'transfer_charges')) ?? 0, receipt_document_id: receipt, notes: str(fd, 'notes'),
      confirm_duplicate: bool(fd, 'confirm_duplicate'),
    };
    const txn = check(await supabase.rpc('record_payment', { p_req: id, p }));
    revalidatePath(`/payments/${id}`);
    return { message: 'Payment posted to the cashbook.', redirect: `/bank/transactions/${txn}?posted=1` };
  });
}
