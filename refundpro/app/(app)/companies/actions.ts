'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { assertPerm } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { sealAccountNumber } from '@/lib/crypto';
import { parseNaira } from '@/lib/money';
import { parseDateInput } from '@/lib/dates';
import { str, bool } from '@/lib/utils';

function companyFields(fd: FormData) {
  const name = str(fd, 'name');
  if (!name) throw new Error('Company name is required');
  const out: Record<string, unknown> = {
    name, registration_number: str(fd, 'registration_number'), tin: str(fd, 'tin'), address: str(fd, 'address'),
    contact_name: str(fd, 'contact_name'), phone: str(fd, 'phone'), email: str(fd, 'email'),
    bank_name: str(fd, 'bank_name'), account_name: str(fd, 'account_name'),
    tax_office: str(fd, 'tax_office'), tax_jurisdiction: str(fd, 'tax_jurisdiction'),
    verification_platform: str(fd, 'verification_platform'), onboarding_date: parseDateInput(str(fd, 'onboarding_date')),
    case_officer_id: str(fd, 'case_officer_id'), facilitator_id: str(fd, 'facilitator_id'),
    internal_notes: str(fd, 'internal_notes'), next_action: str(fd, 'next_action'),
    next_action_date: parseDateInput(str(fd, 'next_action_date')),
  };
  const acct = str(fd, 'account_number');
  if (acct) { const s = sealAccountNumber(acct); out.account_number_enc = s.enc; out.account_number_last4 = s.last4; }
  return out;
}

export async function createCompany(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('create');
    const supabase = await createClient();
    const fields = companyFields(fd);
    if (!bool(fd, 'confirm_duplicate')) {
      const dups = check(await supabase.rpc('find_company_duplicates', { p_name: fields.name, p_reg: fields.registration_number, p_tin: fields.tin }));
      if (Array.isArray(dups) && dups.length) {
        const list = dups.map((d: { name: string; reference: string; reason: string }) => `${d.name} (${d.reference}: ${d.reason})`).join('; ');
        throw new Error(`Possible duplicate: ${list}. Tick "This is not a duplicate" to continue.`);
      }
    }
    const row = check(await supabase.from('companies').insert(fields).select('id').single());
    revalidatePath('/companies');
    return { redirect: `/companies/${row.id}` };
  });
}

export async function updateCompany(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('edit');
    const id = str(fd, 'id')!;
    const supabase = await createClient();
    const fields = companyFields(fd);
    const dups = check(await supabase.rpc('find_company_duplicates', { p_name: fields.name, p_reg: fields.registration_number, p_tin: fields.tin, p_exclude: id }));
    check(await supabase.from('companies').update(fields).eq('id', id));
    revalidatePath(`/companies/${id}`);
    return { message: Array.isArray(dups) && dups.length ? `Saved. Warning: similar records exist (${dups.map((d: { reference: string }) => d.reference).join(', ')}).` : 'Company updated.' };
  });
}

export async function setCompanyArchived(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('archive');
    const id = str(fd, 'id')!;
    const archive = str(fd, 'archive') === '1';
    const supabase = await createClient();
    if (archive) {
      check(await supabase.from('companies').update({ archived_at: new Date().toISOString(), archived_by: s.userId }).eq('id', id));
    } else {
      check(await supabase.rpc('restore_record', { p_table: 'companies', p_id: id, p_reason: str(fd, 'reason') ?? 'Restored' }));
    }
    revalidatePath('/companies');
    return { message: archive ? 'Company archived.' : 'Company restored.' };
  });
}

export async function createApplication(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('create');
    const supabase = await createClient();
    const row = check(await supabase.from('refund_applications').insert({
      company_id: str(fd, 'company_id'),
      tax_year: Number(str(fd, 'tax_year')),
      tax_period: str(fd, 'tax_period'), tax_type: str(fd, 'tax_type'),
      available_credit_kobo: parseNaira(str(fd, 'available_credit')) ?? 0,
      applied_amount_kobo: parseNaira(str(fd, 'applied_amount')) ?? 0,
      approved_amount_kobo: parseNaira(str(fd, 'approved_amount')) ?? 0,
      service_fee_kobo: parseNaira(str(fd, 'service_fee')) ?? 0,
      client_percentage: str(fd, 'client_percentage') ?? '50',
      assigned_officer_id: str(fd, 'assigned_officer_id'),
      submission_date: parseDateInput(str(fd, 'submission_date')),
      expected_next_action: str(fd, 'expected_next_action'),
      next_action_date: parseDateInput(str(fd, 'next_action_date')),
      client_visible: bool(fd, 'client_visible'),
      notes: str(fd, 'notes'),
    }).select('id').single());
    revalidatePath('/applications');
    return { redirect: `/applications/${row.id}` };
  });
}

export async function addAssignment(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_users');
    const supabase = await createClient();
    check(await supabase.from('company_assignments').upsert({
      user_id: str(fd, 'user_id'), company_id: str(fd, 'company_id'),
      can_view_finance: bool(fd, 'can_view_finance'), can_view_documents: bool(fd, 'can_view_documents'), can_download: bool(fd, 'can_download'),
    }));
    return { message: 'Access granted.' };
  });
}

export async function removeAssignment(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_users');
    const supabase = await createClient();
    check(await supabase.from('company_assignments').delete().eq('user_id', str(fd, 'user_id')!).eq('company_id', str(fd, 'company_id')!));
  });
}
