'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { assertPerm } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { sealAccountNumber } from '@/lib/crypto';
import { str, bool } from '@/lib/utils';

export async function saveBeneficiary(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const id = str(fd, 'id');
    await assertPerm(id ? 'edit' : 'create');
    const supabase = await createClient();
    const type = str(fd, 'beneficiary_type') ?? 'other';
    const row: Record<string, unknown> = {
      name: str(fd, 'name'), beneficiary_type: type, bank_name: str(fd, 'bank_name'), account_name: str(fd, 'account_name'),
      phone: str(fd, 'phone'), email: str(fd, 'email'), company_id: str(fd, 'company_id'), notes: str(fd, 'notes'),
      is_government: type === 'government', is_confidential: bool(fd, 'is_confidential'),
    };
    const acct = str(fd, 'account_number');
    if (acct) { const s = sealAccountNumber(acct); row.account_number_enc = s.enc; row.account_number_last4 = s.last4; }
    let bid = id;
    if (id) { delete row.company_id; check(await supabase.rpc('update_with_reason', { p_table: 'beneficiaries', p_id: id, p_patch: row, p_reason: str(fd, 'reason') ?? 'Beneficiary updated' })); }
    else { const { data, error } = await supabase.from('beneficiaries').insert(row).select('id').single(); if (error || !data) throw error; bid = data.id; }
    revalidatePath('/beneficiaries');
    return { redirect: `/beneficiaries/${bid}` };
  });
}
