'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { assertPerm } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { parseNaira, koboToDecimalString } from '@/lib/money';
import { parseDateInput } from '@/lib/dates';
import { maybeUpload } from '@/lib/storage';
import { STAGE_FIELDS } from '@/lib/workflow';
import { str, bool } from '@/lib/utils';

const path = (id: string) => `/applications/${id}`;

async function appCompany(appId: string): Promise<string> {
  const supabase = await createClient();
  const { data } = await supabase.from('refund_applications').select('company_id').eq('id', appId).single();
  if (!data) throw new Error('Application not found');
  return data.company_id;
}

export async function updateApplication(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('edit');
    const id = str(fd, 'id')!;
    const supabase = await createClient();
    const patch: Record<string, unknown> = {
      tax_year: Number(str(fd, 'tax_year')), tax_period: str(fd, 'tax_period'), tax_type: str(fd, 'tax_type'),
      available_credit_kobo: parseNaira(str(fd, 'available_credit')) ?? 0, applied_amount_kobo: parseNaira(str(fd, 'applied_amount')) ?? 0,
      approved_amount_kobo: parseNaira(str(fd, 'approved_amount')) ?? 0, service_fee_kobo: parseNaira(str(fd, 'service_fee')) ?? 0,
      client_percentage: str(fd, 'client_percentage') ?? '0', status: str(fd, 'status'), assigned_officer_id: str(fd, 'assigned_officer_id'),
      submission_date: parseDateInput(str(fd, 'submission_date')), expected_next_action: str(fd, 'expected_next_action'),
      next_action_date: parseDateInput(str(fd, 'next_action_date')), client_visible: bool(fd, 'client_visible'), notes: str(fd, 'notes'),
    };
    check(await supabase.rpc('update_with_reason', { p_table: 'refund_applications', p_id: id, p_patch: patch, p_reason: str(fd, 'reason') }));
    revalidatePath(path(id));
    return { message: 'Application updated; dependent allocations recalculated.' };
  });
}

export async function archiveApplication(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('archive');
    const supabase = await createClient();
    const id = str(fd, 'id')!;
    if (str(fd, 'restore') === '1') check(await supabase.rpc('restore_record', { p_table: 'refund_applications', p_id: id, p_reason: str(fd, 'reason') }));
    else check(await supabase.rpc('update_with_reason', { p_table: 'refund_applications', p_id: id, p_patch: { archived_at: new Date().toISOString() }, p_reason: str(fd, 'reason') ?? 'Archived' }));
    revalidatePath('/applications');
  });
}

// ---------------- Allocations ----------------
function lineFields(fd: FormData) {
  const method = str(fd, 'method') ?? 'percentage';
  return {
    label: str(fd, 'label'), method, basis: method === 'fixed' ? 'fixed' : str(fd, 'basis') ?? 'received_amount',
    percentage: method === 'percentage' ? str(fd, 'percentage') : null,
    fixed_kobo: method === 'fixed' ? parseNaira(str(fd, 'fixed_amount')) : null,
    custom_basis_kobo: str(fd, 'basis') === 'custom' ? parseNaira(str(fd, 'custom_basis')) : null,
    custom_basis_note: str(fd, 'custom_basis_note'), disclose_to_client: bool(fd, 'disclose_to_client'),
    agreement_reference: str(fd, 'agreement_reference'),
  };
}

export async function addAllocation(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_allocations');
    const appId = str(fd, 'application_id')!;
    const supabase = await createClient();
    const category = str(fd, 'category')!;
    check(await supabase.from('financial_allocations').insert({
      application_id: appId, company_id: await appCompany(appId), category, ...lineFields(fd),
      is_confidential: category === 'internal_facilitator' || bool(fd, 'is_confidential'), sort: 50,
    }));
    revalidatePath(path(appId));
  });
}

export async function updateAllocation(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_allocations');
    const supabase = await createClient();
    const patch: Record<string, unknown> = lineFields(fd);
    if (fd.has('lawful_basis_note')) {
      patch.lawful_basis_note = str(fd, 'lawful_basis_note'); patch.official_invoice_ref = str(fd, 'official_invoice_ref');
      patch.lawful_basis_verified = bool(fd, 'lawful_basis_verified');
    }
    check(await supabase.rpc('update_with_reason', { p_table: 'financial_allocations', p_id: str(fd, 'id'), p_patch: patch, p_reason: str(fd, 'reason') }));
    revalidatePath(path(str(fd, 'application_id')!));
    return { message: 'Allocation updated.' };
  });
}

export async function overrideAllocation(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_allocations', 'approve');
    const appId = str(fd, 'application_id')!;
    const supabase = await createClient();
    const clear = bool(fd, 'clear');
    const reason = str(fd, 'reason');
    if (!reason || reason.length < 5) throw new Error('A reason of at least 5 characters is required');
    let docId: string | null = str(fd, 'document_id');
    if (!clear && !docId) {
      docId = await maybeUpload(fd, 'document', { companyId: await appCompany(appId), folderPrefix: '14.', description: `Override support: ${reason}` });
      if (!docId) throw new Error('Attach the supporting document for this override');
    }
    const patch = clear ? { override_kobo: null, override_reason: null, override_document_id: null }
      : { override_kobo: parseNaira(str(fd, 'override_amount')), override_reason: reason, override_document_id: docId };
    check(await supabase.rpc('update_with_reason', { p_table: 'financial_allocations', p_id: str(fd, 'id'), p_patch: patch, p_reason: reason }));
    revalidatePath(path(appId));
    return { message: clear ? 'Override removed; calculated amount restored.' : 'Override applied.' };
  });
}

export async function setAllocationStatus(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_allocations');
    const supabase = await createClient();
    check(await supabase.rpc('update_with_reason', { p_table: 'financial_allocations', p_id: str(fd, 'id'), p_patch: { status: str(fd, 'status') }, p_reason: str(fd, 'reason') ?? `Marked ${str(fd, 'status')}` }));
    revalidatePath(path(str(fd, 'application_id')!));
  });
}

export async function applyTemplate(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_allocations');
    const supabase = await createClient();
    check(await supabase.rpc('apply_allocation_template', { p_app: str(fd, 'application_id'), p_template: str(fd, 'template_id') }));
    revalidatePath(path(str(fd, 'application_id')!));
  });
}

// ---------------- Facilitator pool ----------------
export async function addFacilitatorShare(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('manage_allocations');
    const supabase = await createClient();
    const method = str(fd, 'distribution_method') ?? 'fixed';
    check(await supabase.from('facilitator_assignments').insert({
      facilitator_id: str(fd, 'facilitator_id'), allocation_id: str(fd, 'allocation_id'), company_id: await appCompany(str(fd, 'application_id')!),
      application_id: str(fd, 'application_id'), distribution_method: method,
      share_percentage: method === 'percentage' ? (str(fd, 'share_percentage') ?? str(fd, 'amount')) : null,
      amount_kobo: method === 'percentage' || method === 'equal' ? 0 : parseNaira(str(fd, 'amount')) ?? 0, notes: str(fd, 'notes'),
      approved_by: s.can('approve') ? s.userId : null, approved_at: s.can('approve') ? new Date().toISOString() : null,
    }));
    if (method === 'equal') check(await supabase.rpc('distribute_pool_equally', { p_allocation: str(fd, 'allocation_id') }));
    revalidatePath(path(str(fd, 'application_id')!));
  });
}

export async function updateFacilitatorShare(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_allocations');
    const supabase = await createClient();
    const method = str(fd, 'distribution_method') ?? 'fixed';
    check(await supabase.rpc('update_with_reason', { p_table: 'facilitator_assignments', p_id: str(fd, 'id'), p_reason: str(fd, 'reason') ?? 'Share updated', p_patch: {
      distribution_method: method, share_percentage: method === 'percentage' ? str(fd, 'share_percentage') : null,
      ...(method === 'percentage' ? {} : { amount_kobo: parseNaira(str(fd, 'amount')) ?? 0 }) } }));
    revalidatePath(path(str(fd, 'application_id')!));
  });
}

export async function distributeEqually(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_allocations');
    const supabase = await createClient();
    check(await supabase.rpc('distribute_pool_equally', { p_allocation: str(fd, 'allocation_id') }));
    revalidatePath(path(str(fd, 'application_id')!));
  });
}

// ---------------- Workflow ----------------
export async function moveStage(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_workflow');
    const supabase = await createClient();
    check(await supabase.rpc('move_application_stage', { p_app: str(fd, 'application_id'), p_to: Number(str(fd, 'to_stage')),
      p_reason: str(fd, 'reason'), p_skip_current: bool(fd, 'skip_current') }));
    revalidatePath(path(str(fd, 'application_id')!));
    return { message: 'Stage updated.' };
  });
}

export async function updateStage(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('manage_workflow');
    const supabase = await createClient();
    const appId = str(fd, 'application_id')!;
    const stageNo = Number(str(fd, 'stage_no'));
    const stageId = str(fd, 'stage_id')!;
    const { data: cur } = await supabase.from('application_stages').select('details').eq('id', stageId).single();
    const details: Record<string, unknown> = { ...((cur?.details as Record<string, unknown>) ?? {}) };
    for (const f of STAGE_FIELDS[stageNo] ?? []) {
      const v = str(fd, `d_${f.key}`);
      if (v === null) continue;
      details[f.key] = f.type === 'money' ? parseNaira(v) : f.type === 'date' ? parseDateInput(v) : v;
    }
    const companyId = await appCompany(appId);
    const evidence = await maybeUpload(fd, 'evidence', { companyId, folderPrefix: stageFolder(stageNo), description: `Stage ${stageNo} evidence` });
    if (evidence) details.documents = [...((details.documents as string[]) ?? []), evidence];
    const patch: Record<string, unknown> = {
      status: str(fd, 'status'), assigned_officer_id: str(fd, 'assigned_officer_id'), start_date: parseDateInput(str(fd, 'start_date')),
      expected_completion_date: parseDateInput(str(fd, 'expected_completion_date')), actual_completion_date: parseDateInput(str(fd, 'actual_completion_date')),
      responsible_office: str(fd, 'responsible_office'), contact_person: str(fd, 'contact_person'), comments: str(fd, 'comments'),
      next_action: str(fd, 'next_action'), reminder_date: parseDateInput(str(fd, 'reminder_date')), details,
    };
    if (bool(fd, 'approve')) await assertPerm('approve');
    check(await supabase.rpc('update_with_reason', { p_table: 'application_stages', p_id: stageId, p_patch: patch, p_reason: str(fd, 'reason') ?? `Stage ${stageNo} updated` }));
    if (bool(fd, 'approve')) {
      // approval stamp is set directly (protected from update_with_reason)
      check(await supabase.from('application_stages').update({ approved_by: s.userId, approved_at: new Date().toISOString() }).eq('id', stageId));
    }
    // Stage 2 & 13 feed the application's financial figures
    if (stageNo === 2 && typeof details.verified_amount === 'number') {
      check(await supabase.rpc('update_with_reason', { p_table: 'refund_applications', p_id: appId, p_reason: 'Tax credit verified (stage 2)',
        p_patch: { verified_amount_kobo: details.verified_amount, verified_at: (details.verification_date as string) ?? new Date().toISOString().slice(0, 10), verified_by: s.userId } }));
    }
    if (stageNo === 13 && typeof details.approved_amount === 'number') {
      check(await supabase.rpc('update_with_reason', { p_table: 'refund_applications', p_id: appId,
        p_reason: `Payment approval recorded (stage 13): ₦${koboToDecimalString(details.approved_amount as number)}`, p_patch: { approved_amount_kobo: details.approved_amount } }));
    }
    revalidatePath(path(appId));
    return { message: 'Stage saved.' };
  });
}

function stageFolder(n: number): string {
  const map: Record<number, string> = { 1: '01.', 2: '03.', 3: '04.', 4: '05.', 5: '06.', 6: '06.', 7: '07.', 8: '08.', 9: '09.', 10: '10.', 11: '10.', 12: '07.', 13: '11.', 14: '11.', 15: '13.', 16: '13.', 17: '15.' };
  return map[n] ?? '17.';
}

export async function closeApplication(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('approve');
    const supabase = await createClient();
    check(await supabase.rpc('close_application', { p_app: str(fd, 'application_id'), p_reason: str(fd, 'reason') ?? 'Reconciled and closed' }));
    revalidatePath(path(str(fd, 'application_id')!));
  });
}
