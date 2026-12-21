import { Field } from '@/components/ui';
import { ActionForm, SubmitButton } from '@/components/client-ui';
import { createTask } from '@/app/(app)/tasks/actions';
import type { Option } from './company-form';

export function TaskQuickForm({ companyId, applicationId, staff, companies }: { companyId?: string; applicationId?: string; staff: Option[]; companies?: Option[] }) {
  return (
    <ActionForm action={createTask} resetOnSuccess className="grid gap-3 sm:grid-cols-2">
      {companyId && <input type="hidden" name="company_id" value={companyId} />}
      {applicationId && <input type="hidden" name="application_id" value={applicationId} />}
      <Field label="Title" name="title" required className="sm:col-span-2"><input id="title" name="title" required className="input" /></Field>
      <Field label="Description" name="description" className="sm:col-span-2"><textarea id="description" name="description" rows={2} className="input" /></Field>
      {!companyId && companies && <Field label="Company" name="company_id" className="sm:col-span-2"><select id="company_id" name="company_id" className="input"><option value="">General operations</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>}
      <Field label="Assign to" name="assigned_to"><select id="assigned_to" name="assigned_to" className="input"><option value="">Me</option>{staff.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>
      <Field label="Priority" name="priority"><select id="priority" name="priority" defaultValue="medium" className="input"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select></Field>
      <Field label="Start date" name="start_date"><input id="start_date" name="start_date" type="date" className="input" /></Field>
      <Field label="Due date" name="due_date"><input id="due_date" name="due_date" type="date" className="input" /></Field>
      <Field label="Reminder" name="reminder_at"><input id="reminder_at" name="reminder_at" type="datetime-local" className="input" /></Field>
      <Field label="Repeats" name="recurrence"><select id="recurrence" name="recurrence" className="input"><option value="none">No</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></Field>
      <Field label="Supporting documents" name="documents" className="sm:col-span-2"><input id="documents" name="documents" type="file" multiple className="input" /></Field>
      <div className="sm:col-span-2"><SubmitButton>Create task</SubmitButton></div>
    </ActionForm>
  );
}
