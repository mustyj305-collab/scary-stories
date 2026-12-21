'use server';
import { revalidatePath } from 'next/cache';
import { randomUUID } from 'node:crypto';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertPerm } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { parseNaira, parsePercentScaled } from '@/lib/money';
import { ALLOCATION_BASES, ALLOCATION_CATEGORIES } from '@/lib/constants';
import { str, bool } from '@/lib/utils';

const HEX = /^#[0-9a-fA-F]{6}$/;

async function setSetting(key: string, value: unknown) {
  const supabase = await createClient();
  check(await supabase.from('system_settings').upsert({ key, value }, { onConflict: 'key' }));
}
async function getSetting<T = Record<string, unknown>>(key: string): Promise<T> {
  const supabase = await createClient();
  const { data } = await supabase.from('system_settings').select('value').eq('key', key).maybeSingle();
  return (data?.value ?? {}) as T;
}

export async function saveBranding(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_settings');
    const primary = str(fd, 'primary') ?? '#0B1F3A'; const secondary = str(fd, 'secondary') ?? '#059669';
    if (!HEX.test(primary) || !HEX.test(secondary)) throw new Error('Colours must be hex values such as #0B1F3A.');
    const org = await getSetting<Record<string, unknown>>('organisation');
    const logo = fd.get('logo');
    if (logo instanceof File && logo.size > 0) {
      if (!['image/png', 'image/jpeg'].includes(logo.type)) throw new Error('Logo must be a PNG or JPEG image.');
      if (logo.size > 1_000_000) throw new Error('Logo must be under 1 MB.');
      const path = `logo-${randomUUID()}.${logo.type === 'image/png' ? 'png' : 'jpg'}`;
      const admin = createAdminClient();
      const up = await admin.storage.from('branding').upload(path, logo, { contentType: logo.type, upsert: false });
      if (up.error) throw new Error(up.error.message);
      if (typeof org.logo_path === 'string') await admin.storage.from('branding').remove([org.logo_path]);
      org.logo_path = path;
      org.logo_url = admin.storage.from('branding').getPublicUrl(path).data.publicUrl;
    }
    if (bool(fd, 'remove_logo')) { org.logo_path = null; org.logo_url = null; }
    await setSetting('organisation', { ...org, name: str(fd, 'name') ?? 'RefundPro', legal_name: str(fd, 'legal_name'), address: str(fd, 'address') });
    await setSetting('branding', { ...(await getSetting('branding')), primary, secondary, report_header: str(fd, 'report_header'), report_footer: str(fd, 'report_footer') });
    revalidatePath('/settings');
    return { message: 'Branding saved. New reports use it immediately.' };
  });
}

export async function saveReportTemplate(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_settings');
    const supabase = await createClient();
    check(await supabase.from('report_templates').update({
      name: str(fd, 'name'), description: str(fd, 'description'), header_text: str(fd, 'header_text'), footer_text: str(fd, 'footer_text'),
      watermark: str(fd, 'watermark'), orientation: str(fd, 'orientation') === 'landscape' ? 'landscape' : 'portrait',
      show_signatures: bool(fd, 'show_signatures'), enabled: bool(fd, 'enabled'),
    }).eq('key', str(fd, 'key')!));
    revalidatePath('/settings');
    return { message: 'Template saved.' };
  });
}

export async function saveApprovalRule(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('manage_settings');
    if (!s.isSuperAdmin) throw new Error('Only the Super Admin can configure approval limits and approvers.');
    const supabase = await createClient();
    const roles = fd.getAll('approver_role_keys').map(String).filter(Boolean);
    if (!roles.length) throw new Error('Choose at least one approver role.');
    const row = {
      name: str(fd, 'name'), min_amount_kobo: parseNaira(str(fd, 'min_amount')) ?? 0, max_amount_kobo: parseNaira(str(fd, 'max_amount')),
      levels_required: Number(str(fd, 'levels_required') ?? 1), approver_role_keys: roles, allow_self_approval: bool(fd, 'allow_self_approval'), is_active: bool(fd, 'is_active'),
    };
    if (!row.name) throw new Error('Name the rule.');
    const id = str(fd, 'id');
    if (id) check(await supabase.from('approval_rules').update(row).eq('id', id));
    else check(await supabase.from('approval_rules').insert(row));
    revalidatePath('/settings');
    return { message: 'Approval rule saved.' };
  });
}

export async function saveStage(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_settings');
    const supabase = await createClient();
    const sla = Number(str(fd, 'sla_days'));
    if (!Number.isInteger(sla) || sla < 1 || sla > 365) throw new Error('Processing time must be 1–365 days.');
    check(await supabase.from('workflow_stage_definitions').update({
      name: str(fd, 'name'), description: str(fd, 'description'), responsible_office: str(fd, 'responsible_office'), sla_days: sla, skippable: bool(fd, 'skippable'),
    }).eq('stage_no', Number(str(fd, 'stage_no'))));
    revalidatePath('/settings');
    return { message: 'Stage saved.' };
  });
}

export async function saveAllocationTemplate(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_settings', 'manage_allocations');
    const supabase = await createClient();
    const cats = fd.getAll('line_category').map(String);
    const lines = cats.map((category, i) => {
      const method = String(fd.getAll('line_method')[i] ?? 'percentage');
      const pct = String(fd.getAll('line_percentage')[i] ?? '');
      const fixed = String(fd.getAll('line_fixed')[i] ?? '');
      const basis = String(fd.getAll('line_basis')[i] ?? 'received_amount');
      const label = String(fd.getAll('line_label')[i] ?? '').trim();
      if (!label) return null;
      if (!(category in ALLOCATION_CATEGORIES)) throw new Error(`Unknown category for “${label}”.`);
      if (!(basis in ALLOCATION_BASES)) throw new Error(`Unknown basis for “${label}”.`);
      if (method === 'percentage') parsePercentScaled(pct || '0');
      return {
        category, label, method, basis: method === 'fixed' ? 'fixed' : basis,
        percentage: method === 'percentage' ? pct || '0' : null, fixed_kobo: method === 'fixed' ? parseNaira(fixed) ?? 0 : null,
        is_confidential: category === 'internal_facilitator' || fd.getAll('line_confidential').map(String).includes(String(i)),
        disclose_to_client: fd.getAll('line_disclose').map(String).includes(String(i)), sort: i,
      };
    }).filter((l): l is NonNullable<typeof l> => !!l);
    if (!lines.length) throw new Error('Add at least one line.');
    const pctTotal = lines.filter((l) => l.method === 'percentage' && l.basis === lines[0].basis).reduce((s, l) => s + parsePercentScaled(l.percentage ?? '0'), 0n);
    if (pctTotal > 1_000_000n) throw new Error('Percentages on the same basis add up to more than 100%.');
    const id = str(fd, 'id');
    let tid = id;
    const head = { name: str(fd, 'name'), description: str(fd, 'description'), is_default: bool(fd, 'is_default') };
    if (!head.name) throw new Error('Name the template.');
    if (head.is_default) check(await supabase.from('allocation_templates').update({ is_default: false }).neq('id', id ?? '00000000-0000-0000-0000-000000000000'));
    if (id) check(await supabase.from('allocation_templates').update(head).eq('id', id));
    else tid = check(await supabase.from('allocation_templates').insert(head).select('id').single()).id;
    check(await supabase.from('allocation_template_lines').delete().eq('template_id', tid!));
    check(await supabase.from('allocation_template_lines').insert(lines.map((l) => ({ ...l, template_id: tid }))));
    revalidatePath('/settings');
    return { message: 'Allocation template saved. Existing applications keep their own agreed allocations.' };
  });
}

export async function deleteAllocationTemplate(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_settings', 'manage_allocations');
    const supabase = await createClient();
    check(await supabase.from('allocation_templates').delete().eq('id', str(fd, 'id')!));
    revalidatePath('/settings');
  });
}

export async function saveSecurity(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('manage_settings');
    const idle = Number(str(fd, 'session_idle_minutes'));
    if (!Number.isInteger(idle) || idle < 5 || idle > 480) throw new Error('Idle timeout must be 5–480 minutes.');
    const esc = Number(str(fd, 'task_overdue_escalation_days'));
    if (!Number.isInteger(esc) || esc < 0 || esc > 60) throw new Error('Escalation must be 0–60 days.');
    const current = await getSetting<{ require_mfa_for_finance?: boolean }>('security');
    const mfaFinance = bool(fd, 'require_mfa_for_finance');
    if (!s.isSuperAdmin && mfaFinance !== (current.require_mfa_for_finance ?? true)) throw new Error('Only the Super Admin can change the two-factor policy.');
    await setSetting('security', { ...current, session_idle_minutes: idle, require_mfa_for_finance: mfaFinance });
    await setSetting('escalation', { ...(await getSetting('escalation')), task_overdue_escalation_days: esc });
    await setSetting('notifications', { email_enabled: bool(fd, 'email_enabled'), daily_digest: bool(fd, 'daily_digest'), sla_alerts: bool(fd, 'sla_alerts'), document_expiry_days: Number(str(fd, 'document_expiry_days') ?? 30) });
    revalidatePath('/settings');
    return { message: 'Settings saved.' };
  });
}

export async function restoreRecord(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('archive');
    const supabase = await createClient();
    check(await supabase.rpc('restore_record', { p_table: str(fd, 'table'), p_id: str(fd, 'id'), p_reason: str(fd, 'reason') ?? 'Restored' }));
    revalidatePath('/settings');
  });
}

/** Clear demonstration data. Only possible while the environment is flagged as a demo; the audit trail is preserved. */
export async function clearDemoData(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('manage_settings');
    if (!s.isSuperAdmin) throw new Error('Only the Super Admin can clear demo data.');
    if (str(fd, 'confirm') !== 'CLEAR DEMO DATA') throw new Error('Type CLEAR DEMO DATA to confirm.');
    const env = await getSetting<string>('environment');
    if (env !== 'demo') throw new Error('This is not a demo environment. Demo data can only be cleared in a separate demo deployment.');
    const supabase = await createClient();
    await supabase.rpc('log_event', { p_action: 'demo.clear_requested', p_table: 'system_settings' });
    const { error } = await createAdminClient().rpc('admin_clear_demo_data');
    if (error) throw new Error(error.message);
    revalidatePath('/', 'layout');
    return { message: 'Demo data cleared. Users, settings and the audit trail were kept.' };
  });
}
