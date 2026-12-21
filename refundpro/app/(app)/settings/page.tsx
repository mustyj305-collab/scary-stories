import Link from 'next/link';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { ALLOCATION_BASES, ALLOCATION_CATEGORIES } from '@/lib/constants';
import { formatDate, formatDateTime } from '@/lib/dates';
import { formatNaira, koboToDecimalString } from '@/lib/money';
import { PageHeader, Card, Badge, TableWrap, Tabs, Field, Alert } from '@/components/ui';
import { ActionForm, SubmitButton, ActionButton, Modal } from '@/components/client-ui';
import { saveBranding, saveReportTemplate, saveApprovalRule, saveStage, saveAllocationTemplate, deleteAllocationTemplate, saveSecurity, restoreRecord, clearDemoData } from './actions';

export const metadata = { title: 'Settings & Control Centre' };

type TLine = { category: string; label: string; method: string; percentage: string | null; fixed_kobo: number | null; basis: string; is_confidential: boolean; disclose_to_client: boolean; sort: number };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ staff: true, perm: 'manage_settings' });
  const sp = await searchParams;
  const tab = sp.tab ?? 'centre';
  const supabase = await createClient();
  const { data: settings } = await supabase.from('system_settings').select('key, value');
  const st = Object.fromEntries((settings ?? []).map((r) => [r.key, r.value])) as Record<string, Record<string, unknown> & string>;
  const org = (st.organisation ?? {}) as Record<string, string | null>;
  const br = (st.branding ?? {}) as Record<string, string | null>;
  const sec = (st.security ?? {}) as { session_idle_minutes?: number; require_mfa_for_finance?: boolean };
  const esc = (st.escalation ?? {}) as { task_overdue_escalation_days?: number };
  const notif = (st.notifications ?? {}) as { email_enabled?: boolean; daily_digest?: boolean; sla_alerts?: boolean; document_expiry_days?: number };
  const env = String(st.environment ?? 'production');

  const tabs = [
    { key: 'centre', label: 'Control Centre' }, { key: 'branding', label: 'Organisation & branding' }, { key: 'allocations', label: 'Allocation percentages' },
    { key: 'approvals', label: 'Approval limits' }, { key: 'workflow', label: 'Workflow stages' }, { key: 'reports', label: 'Report templates' },
    { key: 'security', label: 'Security & notifications' }, { key: 'archive', label: 'Archived records' }, { key: 'backup', label: 'Backup & demo' },
  ];

  return (
    <div>
      <PageHeader title="Settings & Control Centre" description="System-wide configuration. Every change is written to the audit trail." />
      <Tabs base="/settings" active={tab} tabs={tabs} />
      {tab === 'centre' && <Centre isSA={s.isSuperAdmin} env={env} />}
      {tab === 'branding' && (
        <Card title="Organisation & report branding">
          <ActionForm action={saveBranding} className="grid gap-3 sm:grid-cols-2">
            <Field label="Organisation name" name="name" required><input id="name" name="name" required defaultValue={org.name ?? ''} className="input" /></Field>
            <Field label="Legal name" name="legal_name"><input id="legal_name" name="legal_name" defaultValue={org.legal_name ?? ''} className="input" /></Field>
            <Field label="Address" name="address" className="sm:col-span-2"><input id="address" name="address" defaultValue={org.address ?? ''} className="input" /></Field>
            <Field label="Primary colour" name="primary"><input id="primary" name="primary" type="color" defaultValue={br.primary ?? '#0B1F3A'} className="input h-10 p-1" /></Field>
            <Field label="Secondary colour" name="secondary"><input id="secondary" name="secondary" type="color" defaultValue={br.secondary ?? '#059669'} className="input h-10 p-1" /></Field>
            <Field label="Report header text" name="report_header"><input id="report_header" name="report_header" defaultValue={br.report_header ?? ''} className="input" /></Field>
            <Field label="Report footer text" name="report_footer"><input id="report_footer" name="report_footer" defaultValue={br.report_footer ?? ''} className="input" /></Field>
            <Field label="Logo (PNG or JPEG, under 1 MB)" name="logo" className="sm:col-span-2">
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {org.logo_url && <img src={org.logo_url} alt="Current logo" className="h-12 w-12 rounded border object-contain" />}
                <input id="logo" name="logo" type="file" accept="image/png,image/jpeg" className="input" />
              </div>
              {org.logo_url && <label className="mt-1 flex items-center gap-2 text-xs"><input type="checkbox" name="remove_logo" /> Remove logo</label>}
            </Field>
            <div className="sm:col-span-2"><SubmitButton>Save branding</SubmitButton> <Link href="/reports/preview?template=outstanding_payments" className="link ml-3 text-sm">Preview a report</Link></div>
          </ActionForm>
        </Card>
      )}
      {tab === 'allocations' && <AllocationTemplates />}
      {tab === 'approvals' && <ApprovalRules isSA={s.isSuperAdmin} />}
      {tab === 'workflow' && <Stages />}
      {tab === 'reports' && <ReportTemplates />}
      {tab === 'security' && (
        <Card title="Security, reminders & notifications">
          <ActionForm action={saveSecurity} className="grid gap-3 sm:grid-cols-2">
            <Field label="Sign out after inactivity (minutes)" name="session_idle_minutes"><input id="session_idle_minutes" name="session_idle_minutes" type="number" min={5} max={480} defaultValue={sec.session_idle_minutes ?? 30} className="input" /></Field>
            <Field label="Escalate overdue tasks to management after (days)" name="task_overdue_escalation_days"><input id="task_overdue_escalation_days" name="task_overdue_escalation_days" type="number" min={0} max={60} defaultValue={esc.task_overdue_escalation_days ?? 2} className="input" /></Field>
            <Field label="Document expiry reminder (days before)" name="document_expiry_days"><input id="document_expiry_days" name="document_expiry_days" type="number" min={1} max={180} defaultValue={notif.document_expiry_days ?? 30} className="input" /></Field>
            <div className="space-y-2 sm:col-span-2">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="require_mfa_for_finance" defaultChecked={sec.require_mfa_for_finance ?? true} disabled={!s.isSuperAdmin} /> Require two-factor authentication for confidential finance {s.isSuperAdmin ? '' : '(Super Admin only)'}</label>
              {!s.isSuperAdmin && (sec.require_mfa_for_finance ?? true) && <input type="hidden" name="require_mfa_for_finance" value="on" />}
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="email_enabled" defaultChecked={notif.email_enabled ?? true} /> Send e-mail notifications (important announcements, reminders, overdue & escalations)</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="daily_digest" defaultChecked={notif.daily_digest ?? true} /> Daily digest of today&apos;s activities</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="sla_alerts" defaultChecked={notif.sla_alerts ?? true} /> Alert officers when a stage exceeds its processing time</label>
            </div>
            <p className="text-xs text-slate-500 sm:col-span-2">Stage processing times are set per stage under Workflow stages. Scheduled jobs run every 15 minutes (see Deployment guide).</p>
            <div className="sm:col-span-2"><SubmitButton>Save</SubmitButton></div>
          </ActionForm>
        </Card>
      )}
      {tab === 'archive' && <Archived />}
      {tab === 'backup' && <Backup isSA={s.isSuperAdmin} env={env} />}
    </div>
  );
}

function Centre({ isSA, env }: { isSA: boolean; env: string }) {
  const links: [string, string, string][] = [
    ['Manage users', '/users', 'Invite, suspend, reset passwords, sessions'], ['Manage roles & permissions', '/users?tab=roles', 'Role switches and overrides'],
    ['Manage companies', '/companies', 'Profiles, archive and restore'], ['Financial rules & allocation percentages', '/settings?tab=allocations', 'Default allocation templates'],
    ['Payment approval limits', '/settings?tab=approvals', 'Maker-checker levels and approvers'], ['Workflow stages', '/settings?tab=workflow', 'Names, offices, processing times'],
    ['Bank accounts', '/bank', 'Register and reconcile accounts'], ['Notifications', '/settings?tab=security', 'E-mail, reminders, escalation'],
    ['Document access', '/documents', 'Folder & document permissions, share links'], ['Report templates', '/settings?tab=reports', 'Headers, watermarks, orientation'],
    ['System branding', '/settings?tab=branding', 'Logo, colours, report header/footer'], ['Activity logs', '/audit-logs', 'Tamper-evident audit trail'],
    ['Restore archived records', '/settings?tab=archive', 'Companies, applications, facilitators…'], ['Reverse transactions', '/bank', 'Approved reversals keep the original'],
    ['Backup & recovery', '/settings?tab=backup', 'Procedures and demo environment'], ['System settings', '/settings?tab=security', 'Session timeout, 2FA policy'],
  ];
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2"><Badge tone={env === 'demo' ? 'amber' : 'green'}>Environment: {env}</Badge>{isSA && <Badge tone="purple">Super Admin</Badge>}</div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {links.map(([t, h, d]) => <Link key={t} href={h} className="card block p-4 hover:border-emerald"><div className="font-medium">{t}</div><div className="text-xs text-slate-500">{d}</div></Link>)}
      </div>
    </div>
  );
}

async function AllocationTemplates() {
  const supabase = await createClient();
  const { data } = await supabase.from('allocation_templates').select('*, allocation_template_lines(*)').order('name');
  const templates = (data ?? []) as { id: string; name: string; description: string | null; is_default: boolean; allocation_template_lines: TLine[] }[];
  return (
    <div className="space-y-4">
      <Alert tone="info">Templates are starting points only. Each application keeps its own documented, authorised arrangement; changing a template never alters existing applications. Unallocated funds are never treated as profit.</Alert>
      <div className="flex justify-end"><Modal wide trigger="New allocation template" title="New allocation template"><TemplateForm /></Modal></div>
      {templates.map((t) => {
        const lines = [...t.allocation_template_lines].sort((a, b) => a.sort - b.sort);
        const total = lines.filter((l) => l.method === 'percentage').reduce((s, l) => s + Number(l.percentage ?? 0), 0);
        return (
          <Card key={t.id} title={<span>{t.name} {t.is_default && <Badge tone="green">default</Badge>}</span>}
            actions={<div className="flex gap-2"><Modal wide triggerClassName="btn-outline btn-sm" trigger="Edit" title={`Edit ${t.name}`}><TemplateForm t={{ ...t, lines }} /></Modal>
              <ActionButton action={deleteAllocationTemplate} fields={{ id: t.id }} confirm={`Delete template ${t.name}?`}>Delete</ActionButton></div>}>
            {t.description && <p className="mb-2 text-sm text-slate-500">{t.description}</p>}
            <TableWrap><table className="table text-sm"><thead><tr><th>Line</th><th>Category</th><th>Method</th><th>Basis</th><th className="num">Rate / amount</th><th>Flags</th></tr></thead>
              <tbody>{lines.map((l, i) => <tr key={i}><td>{l.label}</td><td>{ALLOCATION_CATEGORIES[l.category as keyof typeof ALLOCATION_CATEGORIES] ?? l.category}</td><td>{l.method}</td><td>{ALLOCATION_BASES[l.basis as keyof typeof ALLOCATION_BASES] ?? l.basis}</td>
                <td className="num">{l.method === 'percentage' ? `${Number(l.percentage).toFixed(2)}%` : formatNaira(l.fixed_kobo)}</td>
                <td>{l.is_confidential && <Badge tone="purple">confidential</Badge>} {l.disclose_to_client && <Badge tone="blue">disclosed to client</Badge>}</td></tr>)}</tbody>
              <tfoot><tr><td colSpan={4} className="font-medium">Total percentage</td><td className={`num font-semibold ${Math.abs(total - 100) > 0.0001 ? 'text-warn' : 'text-emerald'}`}>{total.toFixed(2)}%</td><td /></tr></tfoot>
            </table></TableWrap>
          </Card>
        );
      })}
    </div>
  );
}

function TemplateForm({ t }: { t?: { id: string; name: string; description: string | null; is_default: boolean; lines: TLine[] } }) {
  const lines: (TLine | null)[] = [...(t?.lines ?? []), null, null, null];
  return (
    <ActionForm action={saveAllocationTemplate} className="space-y-3">
      {t && <input type="hidden" name="id" value={t.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Template name" name="name" required><input id="name" name="name" required defaultValue={t?.name} className="input" /></Field>
        <Field label="Description" name="description"><input id="description" name="description" defaultValue={t?.description ?? ''} className="input" /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_default" defaultChecked={t?.is_default} /> Default for new applications</label>
      <div className="overflow-x-auto"><table className="table text-xs">
        <thead><tr><th>Label (blank = skip)</th><th>Category</th><th>Method</th><th>% </th><th>Fixed ₦</th><th>Basis</th><th>Confid.</th><th>Disclose</th></tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={i}>
            <td><input name="line_label" defaultValue={l?.label ?? ''} className="input min-w-40" aria-label={`Line ${i + 1} label`} /></td>
            <td><select name="line_category" defaultValue={l?.category ?? 'client'} className="input" aria-label="Category">{Object.entries(ALLOCATION_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
            <td><select name="line_method" defaultValue={l?.method ?? 'percentage'} className="input" aria-label="Method"><option value="percentage">%</option><option value="fixed">Fixed</option></select></td>
            <td><input name="line_percentage" defaultValue={l?.percentage ?? ''} inputMode="decimal" className="input w-20" aria-label="Percentage" /></td>
            <td><input name="line_fixed" defaultValue={l?.fixed_kobo ? koboToDecimalString(l.fixed_kobo) : ''} inputMode="decimal" className="input w-28" aria-label="Fixed amount" /></td>
            <td><select name="line_basis" defaultValue={l?.basis ?? 'received_amount'} className="input" aria-label="Basis">{Object.entries(ALLOCATION_BASES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
            <td className="text-center"><input type="checkbox" name="line_confidential" value={i} defaultChecked={l?.is_confidential} aria-label="Confidential" /></td>
            <td className="text-center"><input type="checkbox" name="line_disclose" value={i} defaultChecked={l?.disclose_to_client} aria-label="Disclose to client" /></td>
          </tr>))}</tbody>
      </table></div>
      <SubmitButton>Save template</SubmitButton>
    </ActionForm>
  );
}

async function ApprovalRules({ isSA }: { isSA: boolean }) {
  const supabase = await createClient();
  const [{ data: rules }, { data: roles }] = await Promise.all([
    supabase.from('approval_rules').select('*').order('min_amount_kobo'),
    supabase.from('roles').select('key, name').eq('user_type', 'staff').order('name'),
  ]);
  const form = (r?: Record<string, unknown>) => (
    <ActionForm action={saveApprovalRule} className="space-y-3">
      {r && <input type="hidden" name="id" value={String(r.id)} />}
      <Field label="Rule name" name="name" required><input id="name" name="name" required defaultValue={(r?.name as string) ?? ''} className="input" /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="From amount (₦)" name="min_amount"><input id="min_amount" name="min_amount" inputMode="decimal" defaultValue={r ? koboToDecimalString(r.min_amount_kobo as number) : '0'} className="input" /></Field>
        <Field label="Up to (₦, blank = no limit)" name="max_amount"><input id="max_amount" name="max_amount" inputMode="decimal" defaultValue={r?.max_amount_kobo ? koboToDecimalString(r.max_amount_kobo as number) : ''} className="input" /></Field>
        <Field label="Approval levels" name="levels_required"><input id="levels_required" name="levels_required" type="number" min={1} max={5} defaultValue={(r?.levels_required as number) ?? 1} className="input" /></Field>
      </div>
      <fieldset><legend className="mb-1 text-sm font-medium">Authorised approver roles</legend><div className="grid grid-cols-2 gap-1">
        {(roles ?? []).map((ro) => <label key={ro.key} className="flex items-center gap-2 text-sm"><input type="checkbox" name="approver_role_keys" value={ro.key} defaultChecked={((r?.approver_role_keys as string[]) ?? ['super_admin', 'administrator']).includes(ro.key)} /> {ro.name}</label>)}
      </div></fieldset>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="allow_self_approval" defaultChecked={!!r?.allow_self_approval} /> Allow the requester to approve their own request (not recommended)</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={r ? !!r.is_active : true} /> Active</label>
      <SubmitButton>Save rule</SubmitButton>
    </ActionForm>
  );
  return (
    <Card title="Payment approval limits & authorised approvers" actions={isSA && <Modal wide trigger="New rule" title="New approval rule">{form()}</Modal>}>
      {!isSA && <Alert tone="info">Only the Super Admin can change approval rules.</Alert>}
      <p className="mb-2 text-sm text-slate-500">The rule whose amount band contains the payment decides how many independent approvals are needed and who may give them. Individual approval limits are set on each member&apos;s profile.</p>
      <TableWrap><table className="table"><thead><tr><th>Rule</th><th>Amount band</th><th>Levels</th><th>Approvers</th><th>Self-approval</th><th>Status</th><th /></tr></thead>
        <tbody>{(rules ?? []).map((r) => (
          <tr key={r.id}><td>{r.name}</td><td>{formatNaira(r.min_amount_kobo)} – {r.max_amount_kobo ? formatNaira(r.max_amount_kobo) : 'no limit'}</td><td>{r.levels_required}</td>
            <td className="text-xs">{(r.approver_role_keys as string[]).join(', ').replace(/_/g, ' ')}</td><td>{r.allow_self_approval ? <Badge tone="amber">allowed</Badge> : 'No'}</td>
            <td>{r.is_active ? <Badge tone="green">active</Badge> : <Badge tone="gray">inactive</Badge>}</td>
            <td>{isSA && <Modal wide triggerClassName="btn-outline btn-sm" trigger="Edit" title={`Edit ${r.name}`}>{form(r)}</Modal>}</td></tr>))}
          {!rules?.length && <tr><td colSpan={7} className="text-slate-500">No rules: every payment needs one independent approval.</td></tr>}</tbody>
      </table></TableWrap>
    </Card>
  );
}

async function Stages() {
  const supabase = await createClient();
  const { data } = await supabase.from('workflow_stage_definitions').select('*').order('stage_no');
  return (
    <Card title="Workflow stages and processing times" pad={false}>
      <TableWrap><table className="table"><thead><tr><th>No.</th><th>Stage</th><th>Responsible office</th><th>Processing time</th><th>Skippable</th><th /></tr></thead>
        <tbody>{(data ?? []).map((d) => (
          <tr key={d.stage_no}><td>{d.stage_no}</td><td><div className="font-medium">{d.name}</div><div className="text-xs text-slate-500">{d.description}</div></td><td>{d.responsible_office}</td><td>{d.sla_days} days</td><td>{d.skippable ? 'Yes' : 'No'}</td>
            <td><Modal triggerClassName="btn-outline btn-sm" trigger="Edit" title={`Stage ${d.stage_no}`}>
              <ActionForm action={saveStage} className="space-y-3">
                <input type="hidden" name="stage_no" value={d.stage_no} />
                <Field label="Name" name="name" required><input id="name" name="name" required defaultValue={d.name} className="input" /></Field>
                <Field label="Description" name="description"><textarea id="description" name="description" rows={2} defaultValue={d.description ?? ''} className="input" /></Field>
                <Field label="Responsible office" name="responsible_office"><input id="responsible_office" name="responsible_office" defaultValue={d.responsible_office ?? ''} className="input" /></Field>
                <Field label="Configured processing time (days)" name="sla_days"><input id="sla_days" name="sla_days" type="number" min={1} max={365} defaultValue={d.sla_days} className="input" /></Field>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="skippable" defaultChecked={d.skippable} /> May be skipped when not required</label>
                <SubmitButton>Save</SubmitButton>
              </ActionForm></Modal></td></tr>))}</tbody>
      </table></TableWrap>
    </Card>
  );
}

async function ReportTemplates() {
  const supabase = await createClient();
  const { data } = await supabase.from('report_templates').select('*').order('sort');
  return (
    <Card title="Report templates" pad={false}>
      <TableWrap><table className="table"><thead><tr><th>Template</th><th>Access</th><th>Watermark</th><th>Layout</th><th>Status</th><th /></tr></thead>
        <tbody>{(data ?? []).map((t) => (
          <tr key={t.key}><td><div className="font-medium">{t.name}</div><div className="text-xs text-slate-500">{t.description}</div></td>
            <td className="text-xs">{t.requires_perm.replace(/_/g, ' ')}{t.confidential && <Badge tone="red" className="ml-1">confidential</Badge>}</td>
            <td className="text-xs">{t.watermark ?? '—'}</td><td className="text-xs">{t.orientation}{t.show_signatures ? ' · signatures' : ''}</td>
            <td>{t.enabled ? <Badge tone="green">enabled</Badge> : <Badge tone="gray">disabled</Badge>}</td>
            <td><Modal wide triggerClassName="btn-outline btn-sm" trigger="Customise" title={t.name}>
              <ActionForm action={saveReportTemplate} className="space-y-3">
                <input type="hidden" name="key" value={t.key} />
                <Field label="Title" name="name" required><input id="name" name="name" required defaultValue={t.name} className="input" /></Field>
                <Field label="Description" name="description"><input id="description" name="description" defaultValue={t.description ?? ''} className="input" /></Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Header text" name="header_text" hint="Blank = organisation default"><input id="header_text" name="header_text" defaultValue={t.header_text ?? ''} className="input" /></Field>
                  <Field label="Footer text" name="footer_text" hint="Blank = organisation default"><input id="footer_text" name="footer_text" defaultValue={t.footer_text ?? ''} className="input" /></Field>
                  <Field label="Watermark" name="watermark" hint={t.confidential ? 'Confidential reports are always watermarked' : 'Blank = none'}><input id="watermark" name="watermark" defaultValue={t.watermark ?? ''} className="input" /></Field>
                  <Field label="Orientation" name="orientation"><select id="orientation" name="orientation" defaultValue={t.orientation} className="input"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></Field>
                </div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="show_signatures" defaultChecked={t.show_signatures} /> Include prepared / reviewed / approved signature section</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={t.enabled} /> Enabled</label>
                <p className="text-xs text-slate-500">Access rules (permission and confidentiality) are fixed by the system and enforced on the server.</p>
                <SubmitButton>Save</SubmitButton>
              </ActionForm></Modal></td></tr>))}</tbody>
      </table></TableWrap>
    </Card>
  );
}

async function Archived() {
  const supabase = await createClient();
  const [c, a, f, p, b] = await Promise.all([
    supabase.from('companies').select('id, name, reference, archived_at').not('archived_at', 'is', null),
    supabase.from('refund_applications').select('id, reference, archived_at, companies(name)').not('archived_at', 'is', null),
    supabase.from('facilitators').select('id, full_name, reference, archived_at').not('archived_at', 'is', null),
    supabase.from('service_providers').select('id, name, reference, archived_at').not('archived_at', 'is', null),
    supabase.from('beneficiaries').select('id, name, archived_at').not('archived_at', 'is', null),
  ]);
  const rows: { table: string; type: string; id: string; name: string; at: string }[] = [
    ...(c.data ?? []).map((x) => ({ table: 'companies', type: 'Company', id: x.id, name: `${x.name} (${x.reference})`, at: x.archived_at })),
    ...(a.data ?? []).map((x) => ({ table: 'refund_applications', type: 'Refund application', id: x.id, name: `${x.reference} · ${(x.companies as unknown as { name: string } | null)?.name ?? ''}`, at: x.archived_at })),
    ...(f.data ?? []).map((x) => ({ table: 'facilitators', type: 'Facilitator', id: x.id, name: `${x.full_name} (${x.reference})`, at: x.archived_at })),
    ...(p.data ?? []).map((x) => ({ table: 'service_providers', type: 'Auditor / provider', id: x.id, name: `${x.name} (${x.reference})`, at: x.archived_at })),
    ...(b.data ?? []).map((x) => ({ table: 'beneficiaries', type: 'Beneficiary', id: x.id, name: x.name, at: x.archived_at })),
  ].sort((x, y) => y.at.localeCompare(x.at));
  return (
    <Card title="Archived records" pad={false}>
      <TableWrap><table className="table"><thead><tr><th>Type</th><th>Record</th><th>Archived</th><th /></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}><td>{r.type}</td><td>{r.name}</td><td>{formatDateTime(r.at)}</td>
          <td className="text-right"><ActionButton action={restoreRecord} fields={{ table: r.table, id: r.id }} reasonPrompt="Reason for restoring this record">Restore</ActionButton></td></tr>)}
          {!rows.length && <tr><td colSpan={4} className="text-slate-500">Nothing archived.</td></tr>}</tbody>
      </table></TableWrap>
    </Card>
  );
}

function Backup({ isSA, env }: { isSA: boolean; env: string }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Backup & recovery">
        <ul className="list-disc space-y-2 pl-5 text-sm">
          <li><b>Automatic backups:</b> enable daily backups and Point-in-Time Recovery on the Supabase project (Database → Backups). PITR lets you restore to any second within the retention window.</li>
          <li><b>Independent copies:</b> run <code>npm run backup</code> (scripts/backup.sh) on a schedule; it writes an encrypted <code>pg_dump</code> and a copy of the private storage buckets.</li>
          <li><b>Integrity:</b> the audit trail is hash-chained; the Audit Logs page verifies the chain on every visit. After any restore, check it shows “intact”.</li>
          <li><b>Recovery drill:</b> restore the latest dump into a staging project quarterly and compare the Executive Summary report totals with production.</li>
        </ul>
        <p className="mt-3 text-sm">Full procedures: <code>docs/BACKUP_RECOVERY.md</code>.</p>
      </Card>
      <Card title="Demonstration environment">
        <p className="mb-2 text-sm">Current environment: <Badge tone={env === 'demo' ? 'amber' : 'green'}>{env}</Badge></p>
        <p className="mb-3 text-sm text-slate-500">Demo data lives in a separate demo deployment (its own Supabase project) and is loaded with <code>npm run demo:seed</code>. The environment flag is set at deployment and cannot be changed here, so production data can never be cleared from this screen.</p>
        {env === 'demo' && isSA ? (
          <ActionForm action={clearDemoData} className="space-y-2">
            <Field label='Type "CLEAR DEMO DATA" to confirm' name="confirm"><input id="confirm" name="confirm" className="input" autoComplete="off" /></Field>
            <SubmitButton variant="danger">Clear demo data</SubmitButton>
          </ActionForm>
        ) : <Alert tone="info">{env === 'demo' ? 'Only the Super Admin can clear demo data.' : 'Clearing is disabled outside the demo environment.'}</Alert>}
        <p className="mt-3 text-xs text-slate-500">Last checked {formatDate(new Date())}</p>
      </Card>
    </div>
  );
}
