'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { assertPerm } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { parseNaira } from '@/lib/money';
import { sealAccountNumber } from '@/lib/crypto';
import { maybeUpload } from '@/lib/storage';
import { str, bool } from '@/lib/utils';

export async function saveProvider(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const id = str(fd, 'id');
    await assertPerm(id ? 'edit' : 'create');
    const supabase = await createClient();
    const row: Record<string, unknown> = {
      name: str(fd, 'name'), provider_type: str(fd, 'provider_type'), service_type: str(fd, 'service_type'), contact_name: str(fd, 'contact_name'),
      phone: str(fd, 'phone'), email: str(fd, 'email'), bank_name: str(fd, 'bank_name'), account_name: str(fd, 'account_name'), notes: str(fd, 'notes'),
    };
    const acct = str(fd, 'account_number');
    if (acct) { const s = sealAccountNumber(acct); row.account_number_enc = s.enc; row.account_number_last4 = s.last4; }
    let pid = id;
    if (id) check(await supabase.rpc('update_with_reason', { p_table: 'service_providers', p_id: id, p_patch: row, p_reason: str(fd, 'reason') ?? 'Provider updated' }));
    else { const { data, error } = await supabase.from('service_providers').insert(row).select('id').single(); if (error || !data) throw error; pid = data.id; }
    revalidatePath('/auditors');
    return { redirect: `/auditors/${pid}` };
  });
}

export async function createEngagement(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('create');
    const supabase = await createClient();
    let companyId = str(fd, 'company_id');
    const appId = str(fd, 'application_id');
    if (appId) { const { data } = await supabase.from('refund_applications').select('company_id').eq('id', appId).single(); companyId = data?.company_id ?? companyId; }
    if (!companyId) throw new Error('Choose the associated company');
    const invoiceDoc = await maybeUpload(fd, 'invoice', { companyId, folderPrefix: '09.', description: 'Engagement invoice / assessment' });
    check(await supabase.from('provider_engagements').insert({
      provider_id: str(fd, 'provider_id'), company_id: companyId, application_id: appId, allocation_id: str(fd, 'allocation_id'),
      service_description: str(fd, 'service_description'), agreed_fee_kobo: parseNaira(str(fd, 'agreed_fee')) ?? 0, calculation_basis: str(fd, 'calculation_basis'),
      invoice_number: str(fd, 'invoice_number'), invoice_document_id: invoiceDoc, legal_basis: str(fd, 'legal_basis'),
      official_invoice_ref: str(fd, 'official_invoice_ref'), official_payment_channel: str(fd, 'official_payment_channel'),
    }));
    revalidatePath(`/auditors/${str(fd, 'provider_id')}`);
    revalidatePath('/auditors');
  });
}

export async function reviewCompliance(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('approve');
    const supabase = await createClient();
    const status = str(fd, 'compliance_status');
    if (status === 'flagged' && !str(fd, 'compliance_notes')) throw new Error('Explain why the engagement is flagged');
    check(await supabase.rpc('update_with_reason', { p_table: 'provider_engagements', p_id: str(fd, 'id'), p_reason: `Compliance review: ${status}`, p_patch: {
      legal_basis: str(fd, 'legal_basis'), official_invoice_ref: str(fd, 'official_invoice_ref'), official_payment_channel: str(fd, 'official_payment_channel'),
      beneficiary_verified: bool(fd, 'beneficiary_verified'), compliance_notes: str(fd, 'compliance_notes'), compliance_status: status } }));
    revalidatePath('/auditors', 'layout');
    return { message: status === 'cleared' ? 'Compliance cleared.' : 'Compliance status updated.' };
  });
}

export async function decideEngagement(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('approve');
    const supabase = await createClient();
    check(await supabase.rpc('update_with_reason', { p_table: 'provider_engagements', p_id: str(fd, 'id'), p_patch: { approval_status: str(fd, 'decision') },
      p_reason: str(fd, 'reason') ?? `Engagement ${str(fd, 'decision')}` }));
    revalidatePath('/auditors', 'layout');
  });
}
