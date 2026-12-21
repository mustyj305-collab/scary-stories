import { createClient } from '@/lib/supabase/server';
import { getSession } from '@/lib/auth';
import { Card, Badge, Field, Money, Alert } from '@/components/ui';
import { ActionForm, Modal, SubmitButton, ActionButton } from '@/components/client-ui';
import { STAGE_STATUSES } from '@/lib/constants';
import { STAGE_FIELDS } from '@/lib/workflow';
import { formatDate, formatDateTime } from '@/lib/dates';
import { koboToDecimalString } from '@/lib/money';
import { cn } from '@/lib/utils';
import { moveStage, updateStage, closeApplication } from '../actions';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function detailValue(type: string, v: unknown) {
  if (v === null || v === undefined || v === '') return '—';
  if (type === 'money') return <Money kobo={Number(v)} />;
  if (type === 'date') return formatDate(String(v));
  return String(v);
}

export async function WorkflowTab({ appId, currentStage, staff, names }: { appId: string; currentStage: number; staff: { id: string; label: string }[]; names: Map<string, string> }) {
  const s = (await getSession())!;
  const supabase = await createClient();
  const [{ data: stages }, { data: history }] = await Promise.all([
    supabase.from('v_application_stages').select('*').eq('application_id', appId).order('stage_no'),
    supabase.from('workflow_history').select('*').eq('application_id', appId).order('created_at', { ascending: false }).limit(100),
  ]);
  const canManage = s.can('manage_workflow');
  const stageName = (n: number | null) => stages?.find((x) => x.stage_no === n)?.stage_name ?? (n ? `Stage ${n}` : '—');

  return (
    <div className="space-y-4">
      {/* Progress strip */}
      <Card title="Progress">
        <ol className="flex flex-wrap gap-1.5">
          {stages?.map((st) => (
            <li key={st.id} title={`${st.stage_no}. ${st.stage_name} — ${STAGE_STATUSES[st.status as keyof typeof STAGE_STATUSES]}`}
              className={cn('flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-xs font-semibold',
                st.status === 'completed' ? 'bg-emerald text-white' : st.status === 'skipped' ? 'bg-slate-200 text-slate-500 line-through dark:bg-navy-700'
                  : st.stage_no === currentStage ? 'bg-navy text-white ring-2 ring-emerald dark:bg-emerald/30' : st.is_overdue ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-600 dark:bg-navy-700 dark:text-slate-300')}>
              {st.stage_no}
            </li>))}
        </ol>
        <p className="mt-2 text-sm">Current: <strong>{currentStage}. {stageName(currentStage)}</strong></p>
        {canManage && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Modal trigger="Move stage" triggerClassName="btn-primary btn-sm" title="Move application to another stage">
              <ActionForm action={moveStage} className="space-y-3">
                <input type="hidden" name="application_id" value={appId} />
                <Field label="Move to"><select name="to_stage" defaultValue={Math.min(currentStage + 1, 17)} className="input">
                  {stages?.map((st) => <option key={st.stage_no} value={st.stage_no}>{st.stage_no}. {st.stage_name}{st.stage_no === currentStage ? ' (current)' : ''}</option>)}</select></Field>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="skip_current" /> Mark the current stage as skipped (only skippable stages)</label>
                <Field label="Reason" hint="Mandatory when moving backward or skipping"><textarea name="reason" rows={2} className="input" /></Field>
                <SubmitButton>Move</SubmitButton>
              </ActionForm>
            </Modal>
            {currentStage === 17 && s.can('approve') && (
              <ActionButton action={closeApplication} fields={{ application_id: appId }} reasonPrompt="Closure note (every naira must be accounted for):" className="btn-success btn-sm">Reconcile &amp; close</ActionButton>)}
          </div>)}
      </Card>

      {stages?.map((st) => {
        const fields = STAGE_FIELDS[st.stage_no] ?? [];
        const d = (st.details ?? {}) as Row;
        const isCurrent = st.stage_no === currentStage;
        return (
          <details key={st.id} open={isCurrent} className={cn('card', isCurrent && 'ring-2 ring-emerald/40')}>
            <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3">
              <span className="font-semibold">{st.stage_no}. {st.stage_name}</span>
              <Badge status={st.status}>{STAGE_STATUSES[st.status as keyof typeof STAGE_STATUSES]}</Badge>
              {st.is_overdue && <Badge tone="red">Overdue (SLA {st.sla_days}d)</Badge>}
              {st.approved_at && <Badge tone="green">Approved</Badge>}
              <span className="ml-auto text-xs text-slate-500">{st.days_spent != null ? `${st.days_spent} day(s)` : ''}</span>
            </summary>
            <div className="space-y-3 border-t border-slate-100 px-4 py-3 text-sm dark:border-navy-700">
              <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-3">
                {([['Assigned officer', names.get(st.assigned_officer_id) ?? '—'], ['Start', formatDate(st.start_date)], ['Expected completion', formatDate(st.expected_completion_date)],
                  ['Actual completion', formatDate(st.actual_completion_date)], ['Responsible office', st.responsible_office ?? '—'], ['Contact person', st.contact_person ?? '—'],
                  ['Next action', st.next_action ?? '—'], ['Reminder', formatDate(st.reminder_date)], ['Approval', st.approved_at ? `${names.get(st.approved_by) ?? ''} · ${formatDateTime(st.approved_at)}` : '—'],
                  ...fields.map((f) => [f.label, detailValue(f.type, d[f.key])] as [string, React.ReactNode])] as [string, React.ReactNode][]).map(([k, v], i) => (
                  <div key={i}><dt className="text-xs uppercase tracking-wide text-slate-500">{k}</dt><dd>{v}</dd></div>))}
              </dl>
              {st.comments && <p className="whitespace-pre-wrap rounded bg-slate-50 p-2 dark:bg-navy-800">{st.comments}</p>}
              {Array.isArray(d.documents) && d.documents.length > 0 && (
                <p className="text-xs">Evidence: {d.documents.map((doc: string, i: number) => <a key={doc} className="link mr-2" href={`/api/documents/${doc}/download`}>File {i + 1}</a>)}</p>)}
              {st.stage_no === 15 && <Alert tone="info">This stage completes automatically when a “Refund received” transaction is posted against the application in Bank &amp; Cashbook.</Alert>}
              {canManage && (
                <Modal trigger="Update stage" triggerClassName="btn-outline btn-sm" title={`Stage ${st.stage_no}: ${st.stage_name}`} wide>
                  <ActionForm action={updateStage} className="space-y-3">
                    <input type="hidden" name="application_id" value={appId} /><input type="hidden" name="stage_id" value={st.id} /><input type="hidden" name="stage_no" value={st.stage_no} />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Status"><select name="status" defaultValue={st.status} className="input">{Object.entries(STAGE_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
                      <Field label="Assigned officer"><select name="assigned_officer_id" defaultValue={st.assigned_officer_id ?? ''} className="input"><option value="">—</option>{staff.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></Field>
                      <Field label="Start date"><input type="date" name="start_date" defaultValue={st.start_date ?? ''} className="input" /></Field>
                      <Field label="Expected completion"><input type="date" name="expected_completion_date" defaultValue={st.expected_completion_date ?? ''} className="input" /></Field>
                      <Field label="Actual completion"><input type="date" name="actual_completion_date" defaultValue={st.actual_completion_date ?? ''} className="input" /></Field>
                      <Field label="Reminder date"><input type="date" name="reminder_date" defaultValue={st.reminder_date ?? ''} className="input" /></Field>
                      <Field label="Responsible office"><input name="responsible_office" defaultValue={st.responsible_office ?? ''} className="input" /></Field>
                      <Field label="Contact person"><input name="contact_person" defaultValue={st.contact_person ?? ''} className="input" /></Field>
                      {fields.map((f) => (
                        <Field key={f.key} label={f.label} className={f.type === 'textarea' ? 'sm:col-span-2' : ''}>
                          {f.type === 'textarea' ? <textarea name={`d_${f.key}`} defaultValue={d[f.key] ?? ''} rows={2} className="input" />
                            : <input name={`d_${f.key}`} type={f.type === 'date' ? 'date' : 'text'} inputMode={f.type === 'money' ? 'decimal' : undefined}
                                defaultValue={f.type === 'money' && d[f.key] != null ? koboToDecimalString(Number(d[f.key])) : d[f.key] ?? ''} className="input" />}
                        </Field>))}
                      <Field label="Next action" className="sm:col-span-2"><input name="next_action" defaultValue={st.next_action ?? ''} className="input" /></Field>
                      <Field label="Comments" className="sm:col-span-2"><textarea name="comments" defaultValue={st.comments ?? ''} rows={3} className="input" /></Field>
                      <Field label="Supporting document" className="sm:col-span-2"><input type="file" name="evidence" className="input" /></Field>
                      <Field label="Reason for change" className="sm:col-span-2"><input name="reason" className="input" placeholder={`Stage ${st.stage_no} updated`} /></Field>
                      {s.can('approve') && <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="approve" /> Approve this stage</label>}
                    </div>
                    <SubmitButton>Save stage</SubmitButton>
                  </ActionForm>
                </Modal>)}
            </div>
          </details>
        );
      })}

      <Card title="Workflow history">
        {!history?.length ? <p className="text-sm text-slate-500">No movements recorded yet.</p> : (
          <ul className="space-y-2 text-sm">
            {history.map((h) => (
              <li key={h.id} className="border-l-2 border-emerald pl-3">
                <div><strong>{names.get(h.actor_id) ?? 'System'}</strong> · {formatDateTime(h.created_at)}</div>
                <div className="text-slate-600 dark:text-slate-300">
                  {h.from_stage !== h.to_stage ? `Stage ${h.from_stage ?? '—'} → ${h.to_stage}` : `Stage ${h.to_stage}`}
                  {h.from_status !== h.to_status && ` · ${h.from_status ?? '—'} → ${h.to_status}`}
                </div>
                {h.reason && <div className="text-xs text-slate-500">Reason: {h.reason}</div>}
              </li>))}
          </ul>)}
      </Card>
    </div>
  );
}
