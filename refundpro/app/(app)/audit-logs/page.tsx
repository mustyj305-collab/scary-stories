import Link from 'next/link';
import { ShieldCheck, ShieldAlert, Download } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { formatDateTime } from '@/lib/dates';
import { staffOptions, companyOptions } from '@/lib/lookups';
import { PageHeader, Alert, Pagination, TableWrap, Badge } from '@/components/ui';
import { FilterBar } from '@/components/client-ui';

export const metadata = { title: 'Audit Logs' };
const PAGE = 50;
const HIDDEN = new Set(['updated_at', 'account_number_enc', 'recipient_account_enc']);

type Log = { id: number; occurred_at: string; actor_id: string | null; actor_email: string | null; action: string; table_name: string | null; record_id: string | null;
  company_id: string | null; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null; changed_fields: string[] | null; reason: string | null;
  ip: string | null; user_agent: string | null; session_id: string | null; hash: string };

const show = (v: unknown) => {
  if (v === null || v === undefined) return <span className="text-slate-400">null</span>;
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.length > 160 ? `${s.slice(0, 157)}…` : s;
};

export default async function AuditLogsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireSession({ staff: true, perm: 'view_audit_logs' });
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1));
  const supabase = await createClient();
  let q = supabase.from('audit_logs').select('*', { count: 'exact' }).order('id', { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  if (sp.from) q = q.gte('occurred_at', `${sp.from}T00:00:00+01:00`);
  if (sp.to) q = q.lte('occurred_at', `${sp.to}T23:59:59.999+01:00`);
  if (sp.actor) q = q.eq('actor_id', sp.actor);
  if (sp.company) q = q.eq('company_id', sp.company);
  if (sp.table) q = q.eq('table_name', sp.table);
  if (sp.action) q = sp.action === 'auth' ? q.like('action', 'auth.%') : q.eq('action', sp.action);
  if (sp.record) q = q.eq('record_id', sp.record.trim());
  if (sp.q) q = q.ilike('reason', `%${sp.q.replace(/[%,()]/g, '')}%`);
  const [{ data, count, error }, chain, staff, companies] = await Promise.all([q, supabase.rpc('verify_audit_chain'), staffOptions(), companyOptions()]);
  const rows = (data ?? []) as Log[];
  const exportQs = new URLSearchParams(Object.entries({ template: 'audit_trail', from: sp.from, to: sp.to, table: sp.table, actor_id: sp.actor, company_id: sp.company, action: sp.action === 'auth' ? undefined : sp.action }).filter(([, v]) => v) as [string, string][]).toString();
  const base = `/audit-logs?${new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== 'page') as [string, string][])}`;

  return (
    <div>
      <PageHeader title="Audit Logs" description="Append-only, hash-chained record of every change, login, download, approval and reversal. No user — including the Super Admin — can edit or delete entries."
        actions={<Link className="btn-outline" href={`/reports/preview?${exportQs}`}><Download className="h-4 w-4" /> Audit trail report</Link>} />
      {chain.error ? <Alert tone="warning">Chain verification unavailable: {chain.error.message}</Alert>
        : chain.data === null ? <Alert tone="success"><span className="inline-flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> Tamper check passed: every entry&apos;s hash links to the previous one.</span></Alert>
        : <Alert tone="danger"><span className="inline-flex items-center gap-2"><ShieldAlert className="h-4 w-4" /> Tamper check FAILED at entry #{String(chain.data)}. Investigate immediately and restore from backup.</span></Alert>}
      <FilterBar className="mt-4">
        <input type="date" name="from" defaultValue={sp.from} className="input w-auto" aria-label="From" />
        <input type="date" name="to" defaultValue={sp.to} className="input w-auto" aria-label="To" />
        <select name="actor" defaultValue={sp.actor ?? ''} className="input w-auto"><option value="">Any user</option>{staff.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</select>
        <select name="company" defaultValue={sp.company ?? ''} className="input w-auto max-w-52"><option value="">Any company</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        <select name="table" defaultValue={sp.table ?? ''} className="input w-auto"><option value="">Any record type</option>{['transactions', 'financial_allocations', 'payment_requests', 'payment_approvals', 'refund_applications', 'application_stages', 'companies', 'documents', 'folders', 'profiles', 'user_permissions', 'role_permissions', 'company_assignments', 'bank_accounts', 'facilitators', 'facilitator_assignments', 'provider_engagements', 'system_settings', 'report_templates', 'announcements', 'tasks'].map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}</select>
        <select name="action" defaultValue={sp.action ?? ''} className="input w-auto"><option value="">Any action</option><option value="insert">Create</option><option value="update">Update</option><option value="delete">Delete</option><option value="auth">Logins & sessions</option><option value="internal_finance.view">Internal Finance viewed</option><option value="demo.clear">Demo data cleared</option></select>
        <input name="record" defaultValue={sp.record} placeholder="Record ID" className="input w-44" />
        <input name="q" defaultValue={sp.q} placeholder="Reason contains…" className="input w-44" />
        <button className="btn-outline">Apply</button>
      </FilterBar>
      {error && <Alert tone="danger">{error.message}</Alert>}
      <TableWrap><table className="table">
        <thead><tr><th>#</th><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Changes (previous → new)</th><th>Reason</th><th>Session / IP</th></tr></thead>
        <tbody>{rows.map((r) => {
          const fields = (r.changed_fields ?? Object.keys(r.new_data ?? {})).filter((f) => !HIDDEN.has(f));
          return (
            <tr key={r.id} className="align-top">
              <td className="font-mono text-xs">{r.id}</td>
              <td className="whitespace-nowrap text-xs">{formatDateTime(r.occurred_at)}</td>
              <td className="text-xs">{r.actor_email ?? (r.actor_id ? r.actor_id.slice(0, 8) : 'system')}</td>
              <td><Badge tone={r.action === 'delete' ? 'red' : r.action === 'insert' ? 'green' : r.action.startsWith('auth') ? 'purple' : 'blue'}>{r.action}</Badge></td>
              <td className="text-xs">{r.table_name?.replace(/_/g, ' ')}<div className="font-mono text-[10px] text-slate-400">{r.record_id}</div></td>
              <td className="max-w-md text-xs">
                {r.action === 'update' ? (
                  <ul className="space-y-0.5">{fields.slice(0, 8).map((f) => <li key={f}><span className="font-medium">{f}</span>: <span className="text-red-700 line-through dark:text-red-300">{show(r.old_data?.[f])}</span> → <span className="text-emerald">{show(r.new_data?.[f])}</span></li>)}
                    {fields.length > 8 && <li className="text-slate-500">+{fields.length - 8} more fields</li>}</ul>
                ) : (
                  <details><summary className="cursor-pointer text-slate-500">{r.action === 'delete' ? 'Deleted values' : 'Details'}</summary>
                    <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-2 text-[10px] dark:bg-navy-700">{JSON.stringify(Object.fromEntries(Object.entries((r.action === 'delete' ? r.old_data : r.new_data) ?? {}).filter(([k]) => !HIDDEN.has(k))), null, 1)}</pre></details>
                )}
              </td>
              <td className="max-w-xs text-xs">{r.reason ?? <span className="text-slate-400">—</span>}</td>
              <td className="text-[10px] text-slate-500"><div>{r.ip ?? '—'}</div><div className="font-mono">{r.session_id?.slice(0, 8)}</div><div className="max-w-40 truncate" title={r.user_agent ?? ''}>{r.user_agent}</div></td>
            </tr>);
        })}
          {!rows.length && <tr><td colSpan={8} className="text-slate-500">No entries match.</td></tr>}</tbody>
      </table></TableWrap>
      <Pagination page={page} pageSize={PAGE} total={count ?? 0} base={base} />
    </div>
  );
}
