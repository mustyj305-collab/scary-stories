'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { assertPerm } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { parseNaira } from '@/lib/money';
import { str } from '@/lib/utils';

const EDITABLE: Record<string, 'money' | 'pct'> = { available_credit_kobo: 'money', applied_amount_kobo: 'money', approved_amount_kobo: 'money', client_percentage: 'pct' };

/** Inline cell edit from the schedule. Goes through update_with_reason so the change is audited with a reason. */
export async function editScheduleCell(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('edit', 'manage_allocations');
    const field = str(fd, 'field')!;
    const kind = EDITABLE[field];
    if (!kind) throw new Error('This cell is calculated and cannot be edited');
    const raw = str(fd, 'value');
    let value: number | string;
    if (kind === 'money') { const k = parseNaira(raw); if (k === null || k < 0) throw new Error('Enter a valid amount'); value = k; }
    else { const n = Number(raw); if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('Percentage must be 0–100'); value = String(n); }
    const supabase = await createClient();
    check(await supabase.rpc('update_with_reason', { p_table: 'refund_applications', p_id: str(fd, 'id'), p_patch: { [field]: value }, p_reason: str(fd, 'reason') }));
    revalidatePath('/financial-overview');
    return { message: 'Saved; dependent allocations recalculated.' };
  });
}
