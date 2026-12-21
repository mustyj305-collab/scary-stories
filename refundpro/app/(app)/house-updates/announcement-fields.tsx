import { Field } from '@/components/ui';

export interface AnnouncementRow {
  id: string; title: string; body: string; priority: string; is_pinned: boolean; audience_roles: string[] | null;
  published_at: string; expires_at: string | null; author_id: string | null;
}

const local = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 60 * 60 * 1000); // Africa/Lagos is UTC+1 all year
  return d.toISOString().slice(0, 16);
};

export function AnnouncementFields({ a, roles }: { a?: AnnouncementRow; roles: { key: string; name: string }[] }) {
  return (
    <div className="space-y-3">
      {a && <input type="hidden" name="id" value={a.id} />}
      <Field label="Title" name="title" required><input id="title" name="title" required maxLength={200} defaultValue={a?.title} className="input" /></Field>
      <Field label="Message" name="body" required><textarea id="body" name="body" required rows={6} defaultValue={a?.body} className="input" /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Priority" name="priority"><select id="priority" name="priority" defaultValue={a?.priority ?? 'normal'} className="input"><option value="normal">Normal</option><option value="important">Important (also emailed)</option><option value="urgent">Urgent (also emailed)</option></select></Field>
        <Field label="Publish at" name="published_at" hint="Blank = now"><input id="published_at" name="published_at" type="datetime-local" defaultValue={local(a?.published_at)} className="input" /></Field>
        <Field label="Expires" name="expires_at" hint="Optional"><input id="expires_at" name="expires_at" type="datetime-local" defaultValue={local(a?.expires_at)} className="input" /></Field>
      </div>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Audience</legend>
        <p className="mb-2 text-xs text-slate-500">Leave all unticked to address every staff member.</p>
        <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
          {roles.map((r) => (
            <label key={r.key} className="flex items-center gap-2 text-sm"><input type="checkbox" name="audience_roles" value={r.key} defaultChecked={a?.audience_roles?.includes(r.key)} /> {r.name}</label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_pinned" defaultChecked={a?.is_pinned} /> Pin to the top</label>
    </div>
  );
}
