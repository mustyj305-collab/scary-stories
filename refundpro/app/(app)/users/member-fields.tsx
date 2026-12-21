import { Field } from '@/components/ui';
import { koboToDecimalString } from '@/lib/money';

export interface RoleOpt { id: string; key: string; name: string; user_type: string }
export interface MemberRow { id?: string; full_name?: string | null; username?: string | null; phone?: string | null; department?: string | null; role_id?: string | null; dashboard?: string; approval_limit_kobo?: number | null; all_companies?: boolean; require_mfa?: boolean }

export function MemberFields({ m, roles, isSuperAdmin, invite }: { m?: MemberRow; roles: RoleOpt[]; isSuperAdmin: boolean; invite?: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {invite && <Field label="E-mail" name="email" required className="sm:col-span-2"><input id="email" name="email" type="email" required className="input" autoComplete="off" /></Field>}
      <Field label="Full name" name="full_name" required><input id="full_name" name="full_name" required defaultValue={m?.full_name ?? ''} className="input" /></Field>
      <Field label="Username" name="username" hint="lowercase, used for @mentions"><input id="username" name="username" defaultValue={m?.username ?? ''} pattern="[a-z0-9._\-]{3,32}" className="input" /></Field>
      <Field label="Phone" name="phone"><input id="phone" name="phone" defaultValue={m?.phone ?? ''} className="input" /></Field>
      <Field label="Department" name="department"><input id="department" name="department" defaultValue={m?.department ?? ''} className="input" /></Field>
      <Field label="Role" name="role_id" required>
        <select id="role_id" name="role_id" required defaultValue={m?.role_id ?? ''} className="input">
          <option value="" disabled>Choose…</option>
          {roles.filter((r) => isSuperAdmin || r.key !== 'super_admin').map((r) => <option key={r.id} value={r.id}>{r.name}{r.user_type === 'client' ? ' (external)' : ''}</option>)}
        </select>
      </Field>
      <Field label="Dashboard shown" name="dashboard" hint="Executive requires confidential clearance">
        <select id="dashboard" name="dashboard" defaultValue={m?.dashboard ?? 'staff'} className="input">
          <option value="executive">Executive (financial)</option><option value="operations">Operations</option><option value="staff">Staff</option><option value="client">Client portal</option>
        </select>
      </Field>
      <Field label="Payment approval limit (₦)" name="approval_limit" hint="Blank = no personal limit"><input id="approval_limit" name="approval_limit" inputMode="decimal" defaultValue={m?.approval_limit_kobo ? koboToDecimalString(m.approval_limit_kobo) : ''} className="input" /></Field>
      <input type="hidden" name="flags" value="1" />
      <div className="space-y-2 sm:col-span-2">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="all_companies" defaultChecked={m?.all_companies} /> Access to all companies (staff only; otherwise assign companies individually)</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="require_mfa" defaultChecked={m?.require_mfa ?? true} /> Require two-factor authentication</label>
      </div>
    </div>
  );
}
