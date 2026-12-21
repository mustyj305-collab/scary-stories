'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { assertPerm } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { parseNaira } from '@/lib/money';
import { sealAccountNumber } from '@/lib/crypto';
import { maybeUpload } from '@/lib/storage';
import { str } from '@/lib/utils';

export async function saveFacilitator(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const id = str(fd, 'id');
    await assertPerm(id ? 'edit' : 'create');
    const supabase = await createClient();
    const category = str(fd, 'category')!;
    if (category === 'internal') await assertPerm('view_confidential_finance');
    const row: Record<string, unknown> = {
      full_name: str(fd, 'full_name'), phone: str(fd, 'phone'), email: str(fd, 'email'), category,
      company_represented: str(fd, 'company_represented'), bank_name: str(fd, 'bank_name'), account_name: str(fd, 'account_name'),
      agreed_percentage: str(fd, 'agreed_percentage'), agreed_fixed_kobo: parseNaira(str(fd, 'agreed_fixed')),
      service_description: str(fd, 'service_description'), notes: str(fd, 'notes'),
    };
    const acct = str(fd, 'account_number');
    if (acct) { const s = sealAccountNumber(acct); row.account_number_enc = s.enc; row.account_number_last4 = s.last4; }
    const agreement = await maybeUpload(fd, 'agreement', { description: `Facilitator agreement: ${row.full_name}`, confidential: category === 'internal' });
    if (agreement) row.agreement_document_id = agreement;
    let fid = id;
    if (id) check(await supabase.rpc('update_with_reason', { p_table: 'facilitators', p_id: id, p_patch: row, p_reason: str(fd, 'reason') ?? 'Facilitator details updated' }));
    else {
      const { data, error } = await supabase.from('facilitators').insert(row).select('id').single();
      if (error || !data) throw error ?? new Error('Could not save');
      fid = data.id;
    }
    revalidatePath('/facilitators');
    return { redirect: `/facilitators/${fid}` };
  });
}

export async function archiveFacilitator(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('archive');
    const supabase = await createClient();
    const restore = str(fd, 'restore') === '1';
    check(await supabase.rpc('update_with_reason', { p_table: 'facilitators', p_id: str(fd, 'id'), p_patch: { archived_at: restore ? null : new Date().toISOString() }, p_reason: str(fd, 'reason') ?? (restore ? 'Restored' : 'Archived') }));
    revalidatePath('/facilitators');
  });
}

export async function assignToPool(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('manage_allocations');
    const supabase = await createClient();
    const allocationId = str(fd, 'allocation_id');
    const { data: al } = await supabase.from('financial_allocations').select('application_id, company_id').eq('id', allocationId).single();
    if (!al) throw new Error('Choose a facilitator pool');
    const method = str(fd, 'distribution_method') ?? 'fixed';
    check(await supabase.from('facilitator_assignments').insert({
      facilitator_id: str(fd, 'facilitator_id'), allocation_id: allocationId, application_id: al.application_id, company_id: al.company_id,
      distribution_method: method, share_percentage: method === 'percentage' ? str(fd, 'amount') : null,
      amount_kobo: ['percentage', 'equal'].includes(method) ? 0 : parseNaira(str(fd, 'amount')) ?? 0, notes: str(fd, 'notes'),
      approved_by: s.can('approve') ? s.userId : null, approved_at: s.can('approve') ? new Date().toISOString() : null,
    }));
    if (method === 'equal') check(await supabase.rpc('distribute_pool_equally', { p_allocation: allocationId }));
    revalidatePath(`/facilitators/${str(fd, 'facilitator_id')}`);
  });
}
