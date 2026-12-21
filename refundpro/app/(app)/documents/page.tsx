import Link from 'next/link';
import { Folder, FolderLock, FileText, Trash2, Search, Clock } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Card, Badge, Field, TableWrap, Alert } from '@/components/ui';
import { ActionForm, ActionButton, Modal, SubmitButton, FilterBar } from '@/components/client-ui';
import { formatDate, formatDateTime, todayLagos } from '@/lib/dates';
import { profileNames, staffOptions } from '@/lib/lookups';
import { cn } from '@/lib/utils';
import { UploadZone } from './upload-zone';
import { createFolder, updateDocument, newVersion, trashDocument, trashFolder, renameFolder, createShareLink, revokeShareLink, grantDocumentAccess, revokeDocumentAccess } from './actions';

export const metadata = { title: 'Documents' };
type F = { id: string; parent_id: string | null; name: string; company_id: string | null; is_confidential: boolean; restricted: boolean; is_system: boolean; sort: number; deleted_at: string | null };

function size(b: number) { return b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`; }

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ perm: 'view', staff: true });
  const sp = await searchParams;
  const supabase = await createClient();
  const canManage = s.can('manage_documents');
  const { data: allFolders } = await supabase.from('folders').select('id, parent_id, name, company_id, is_confidential, restricted, is_system, sort, deleted_at').order('sort').order('name');
  const folders = (allFolders ?? []).filter((f) => !f.deleted_at) as F[];
  const current = folders.find((f) => f.id === sp.folder) ?? null;
  const children = (pid: string | null) => folders.filter((f) => f.parent_id === pid);
  const crumbs: F[] = []; for (let c = current; c; c = folders.find((f) => f.id === c!.parent_id) ?? null) crumbs.unshift(c);
  const mode = sp.bin === '1' ? 'bin' : sp.q ? 'search' : sp.expiring === '1' ? 'expiring' : 'folder';

  let dq = supabase.from('documents').select('id, name, description, mime_type, size_bytes, current_version, is_confidential, restricted, client_visible, expires_on, uploaded_by, created_at, updated_at, folder_id, company_id, deleted_at');
  if (mode === 'bin') dq = dq.not('deleted_at', 'is', null);
  else {
    dq = dq.is('deleted_at', null);
    if (mode === 'search') { const t = sp.q!.replace(/[%,()]/g, ''); dq = dq.or(`name.ilike.%${t}%,description.ilike.%${t}%`); }
    else if (mode === 'expiring') dq = dq.not('expires_on', 'is', null).lte('expires_on', new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10));
    else dq = current ? dq.eq('folder_id', current.id) : dq.is('folder_id', null);
  }
  const [{ data: docs }, names, staff] = await Promise.all([dq.order('name').limit(500), profileNames(), staffOptions()]);
  const deletedFolders = mode === 'bin' ? (allFolders ?? []).filter((f) => f.deleted_at) : [];
  const sel = sp.doc ? (await supabase.from('documents').select('*').eq('id', sp.doc).single()).data : null;
  const [{ data: versions }, { data: events }, { data: links }, { data: perms }] = sel ? await Promise.all([
    supabase.from('document_versions').select('*').eq('document_id', sel.id).order('version', { ascending: false }),
    supabase.from('document_events').select('*').eq('document_id', sel.id).order('created_at', { ascending: false }).limit(50),
    supabase.from('share_links').select('*').eq('document_id', sel.id).order('created_at', { ascending: false }),
    supabase.from('document_permissions').select('*').eq('document_id', sel.id)]) : [{ data: null }, { data: null }, { data: null }, { data: null }];
  const folderPerms = current && canManage ? (await supabase.from('document_permissions').select('*').eq('folder_id', current.id)).data : null;
  const qs = (o: Record<string, string | undefined>) => `/documents?${new URLSearchParams(Object.entries({ folder: sp.folder, ...o }).filter(([, v]) => v) as [string, string][]).toString()}`;
  const folderPath = (id: string | null) => { const p: string[] = []; for (let c = folders.find((f) => f.id === id); c; c = folders.find((f) => f.id === c!.parent_id)) p.unshift(c.name); return p.join(' / ') || 'Top level'; };

  const Tree = ({ pid, depth }: { pid: string | null; depth: number }) => (
    <ul className={depth ? 'ml-3 border-l border-slate-200 pl-2 dark:border-navy-600' : ''}>
      {children(pid).map((f) => {
        const open = crumbs.some((c) => c.id === f.id);
        const Icon = f.is_confidential || f.restricted ? FolderLock : Folder;
        return (
          <li key={f.id}>
            <Link href={`/documents?folder=${f.id}`} className={cn('flex items-center gap-1.5 rounded px-1.5 py-1 text-sm hover:bg-slate-100 dark:hover:bg-navy-700', current?.id === f.id && 'bg-emerald/10 font-medium text-emerald')}>
              <Icon className={cn('h-4 w-4 shrink-0', f.is_confidential ? 'text-purple-600' : 'text-amber-500')} /><span className="truncate">{f.name}</span></Link>
            {open && children(f.id).length > 0 && <Tree pid={f.id} depth={depth + 1} />}
          </li>);
      })}
    </ul>);

  return (
    <div>
      <PageHeader title="Documents" description="Private document library. Every preview and download is permission-checked and logged." />
      <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <aside className="card card-pad h-fit space-y-3">
          <FilterBar><input name="q" defaultValue={sp.q} placeholder="Search documents…" className="input" /><button className="btn-outline btn-sm" aria-label="Search"><Search className="h-4 w-4" /></button></FilterBar>
          <nav className="max-h-[60vh] overflow-y-auto"><Link href="/documents" className={cn('mb-1 block rounded px-1.5 py-1 text-sm font-medium', !current && mode === 'folder' && 'bg-emerald/10 text-emerald')}>All folders</Link><Tree pid={null} depth={0} /></nav>
          <div className="space-y-1 border-t border-slate-100 pt-2 text-sm dark:border-navy-700">
            <Link href="/documents?expiring=1" className="flex items-center gap-1.5 rounded px-1.5 py-1 hover:bg-slate-100 dark:hover:bg-navy-700"><Clock className="h-4 w-4" /> Expiring within 30 days</Link>
            {canManage && <Link href="/documents?bin=1" className="flex items-center gap-1.5 rounded px-1.5 py-1 hover:bg-slate-100 dark:hover:bg-navy-700"><Trash2 className="h-4 w-4" /> Recycle bin</Link>}
          </div>
        </aside>

        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Link className="link" href="/documents">Documents</Link>
            {crumbs.map((c) => <span key={c.id} className="flex items-center gap-2">/ <Link className="link" href={`/documents?folder=${c.id}`}>{c.name}</Link></span>)}
            {mode === 'bin' && <span>/ Recycle bin</span>}{mode === 'search' && <span>/ Search “{sp.q}”</span>}{mode === 'expiring' && <span>/ Expiring soon</span>}
            {current?.is_confidential && <Badge tone="purple">confidential</Badge>}{current?.restricted && <Badge tone="amber">restricted</Badge>}
            {canManage && mode === 'folder' && <span className="ml-auto flex gap-2">
              <Modal trigger="New folder" triggerClassName="btn-outline btn-sm" title={`New folder in ${current?.name ?? 'top level'}`}>
                <ActionForm action={createFolder} className="space-y-3"><input type="hidden" name="parent_id" value={current?.id ?? ''} />
                  <Field label="Name" required><input name="name" required className="input" /></Field>
                  {s.can('view_confidential_finance') && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_confidential" /> Confidential</label>}
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="restricted" /> Restricted to named users</label>
                  <SubmitButton>Create</SubmitButton></ActionForm></Modal>
              {current && !current.is_system && <Modal trigger="Folder settings" triggerClassName="btn-ghost btn-sm" title="Folder settings">
                <ActionForm action={renameFolder} className="space-y-3"><input type="hidden" name="id" value={current.id} />
                  <Field label="Name"><input name="name" defaultValue={current.name} className="input" /></Field>
                  {s.can('view_confidential_finance') && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_confidential" defaultChecked={current.is_confidential} /> Confidential</label>}
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="restricted" defaultChecked={current.restricted} /> Restricted</label>
                  <SubmitButton>Save</SubmitButton></ActionForm>
                <ActionButton action={trashFolder} fields={{ id: current.id }} confirm="Delete this (empty) folder?" className="btn-ghost btn-sm mt-3">Delete folder</ActionButton></Modal>}
            </span>}
          </div>

          {canManage && mode === 'folder' && <Card><UploadZone folderId={current?.id ?? null} canConfidential={s.can('view_confidential_finance')} /></Card>}

          {mode === 'folder' && children(current?.id ?? null).length > 0 && (
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {children(current?.id ?? null).map((f) => <Link key={f.id} href={`/documents?folder=${f.id}`} className="card flex items-center gap-2 p-3 text-sm hover:border-emerald/50">
                {f.is_confidential || f.restricted ? <FolderLock className="h-5 w-5 text-purple-600" /> : <Folder className="h-5 w-5 text-amber-500" />}<span className="truncate">{f.name}</span></Link>)}
            </div>)}

          {mode === 'bin' && deletedFolders.length > 0 && <Card title="Deleted folders"><ul className="space-y-1 text-sm">{deletedFolders.map((f) => <li key={f.id} className="flex items-center gap-2">{f.name}<ActionButton action={trashFolder} fields={{ id: f.id, restore: '1' }} className="btn-ghost btn-sm">Restore</ActionButton></li>)}</ul></Card>}

          <TableWrap><table className="table">
            <thead><tr><th>Name</th>{mode !== 'folder' && <th>Folder</th>}<th>Size</th><th>Version</th><th>Uploaded</th><th>Expires</th><th /></tr></thead>
            <tbody>{docs?.map((d) => (
              <tr key={d.id} className={sel?.id === d.id ? 'bg-emerald/5' : ''}>
                <td><Link href={qs({ doc: d.id, bin: sp.bin, q: sp.q, expiring: sp.expiring })} className="link inline-flex items-center gap-1.5 font-medium"><FileText className="h-4 w-4" />{d.name}</Link>
                  <div className="flex flex-wrap gap-1">{d.is_confidential && <Badge tone="purple">confidential</Badge>}{d.restricted && <Badge tone="amber">restricted</Badge>}{d.client_visible && <Badge tone="green">client</Badge>}</div>
                  {d.description && <div className="text-xs text-slate-500">{d.description}</div>}</td>
                {mode !== 'folder' && <td className="text-xs"><Link className="link" href={`/documents?folder=${d.folder_id}`}>{folderPath(d.folder_id)}</Link></td>}
                <td className="text-xs">{size(d.size_bytes)}</td><td className="text-xs">v{d.current_version}</td>
                <td className="text-xs">{names.get(d.uploaded_by) ?? '—'}<div>{formatDate(d.created_at)}</div></td>
                <td className={cn('text-xs', d.expires_on && d.expires_on <= todayLagos() && 'font-semibold text-danger')}>{formatDate(d.expires_on)}</td>
                <td className="whitespace-nowrap text-xs">{mode === 'bin' ? <ActionButton action={trashDocument} fields={{ id: d.id, restore: '1' }} className="btn-outline btn-sm">Restore</ActionButton>
                  : <><a className="link mr-2" href={`/api/documents/${d.id}/download?preview=1`} target="_blank" rel="noopener">Preview</a>{s.can('download') && <a className="link" href={`/api/documents/${d.id}/download`}>Download</a>}</>}</td>
              </tr>))}
              {!docs?.length && <tr><td colSpan={7} className="text-slate-500">{mode === 'bin' ? 'The recycle bin is empty.' : 'No documents here.'}</td></tr>}</tbody>
          </table></TableWrap>

          {current?.restricted && canManage && s.can('manage_users') && (
            <Card title="Folder access (restricted)">
              <ul className="mb-3 space-y-1 text-sm">{folderPerms?.map((p) => <li key={p.id} className="flex items-center gap-2">{names.get(p.user_id)} {p.can_download ? <Badge tone="green">download</Badge> : <Badge>view</Badge>}<ActionButton action={revokeDocumentAccess} fields={{ perm_id: p.id }} className="btn-ghost btn-sm">Remove</ActionButton></li>)}
                {!folderPerms?.length && <li className="text-slate-500">Only document administrators can see this folder.</li>}</ul>
              <ActionForm action={grantDocumentAccess} className="flex flex-wrap items-end gap-2"><input type="hidden" name="folder_id" value={current.id} />
                <select name="user_id" className="input w-auto">{staff.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</select>
                <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="can_download" /> can download</label><SubmitButton variant="outline">Grant</SubmitButton></ActionForm>
            </Card>)}

          {sel && (
            <Card title={sel.name} actions={<Link href={qs({ bin: sp.bin, q: sp.q, expiring: sp.expiring })} className="btn-ghost btn-sm">Close</Link>}>
              <div className="grid gap-4 xl:grid-cols-2">
                <div>
                  {['application/pdf', 'image/png', 'image/jpeg'].includes(sel.mime_type) && !sel.deleted_at
                    ? (sel.mime_type === 'application/pdf'
                      ? <iframe title="Preview" src={`/api/documents/${sel.id}/download?preview=1`} className="h-[28rem] w-full rounded border border-slate-200" />
                      : <img alt={sel.name} src={`/api/documents/${sel.id}/download?preview=1`} className="max-h-[28rem] rounded border border-slate-200" />)
                    : <Alert tone="info">Inline preview is available for PDF and images. {s.can('download') ? 'Download the file to open it.' : ''}</Alert>}
                  <p className="mt-2 text-xs text-slate-500">{sel.mime_type} · {size(sel.size_bytes)} · {folderPath(sel.folder_id)}</p>
                </div>
                <div className="space-y-4">
                  {canManage && !sel.deleted_at && <>
                    <ActionForm action={updateDocument} className="grid gap-2 sm:grid-cols-2"><input type="hidden" name="id" value={sel.id} />
                      <Field label="Name" className="sm:col-span-2"><input name="name" defaultValue={sel.name} className="input" /></Field>
                      <Field label="Description" className="sm:col-span-2"><input name="description" defaultValue={sel.description ?? ''} className="input" /></Field>
                      <Field label="Folder"><select name="folder_id" defaultValue={sel.folder_id ?? ''} className="input"><option value="">Top level</option>{folders.map((f) => <option key={f.id} value={f.id}>{folderPath(f.id)}</option>)}</select></Field>
                      <Field label="Expiry date"><input type="date" name="expires_on" defaultValue={sel.expires_on ?? ''} className="input" /></Field>
                      <div className="flex flex-wrap gap-3 text-xs sm:col-span-2">
                        {s.can('view_confidential_finance') && <label className="flex items-center gap-1"><input type="checkbox" name="is_confidential" defaultChecked={sel.is_confidential} /> Confidential</label>}
                        {!s.can('view_confidential_finance') && sel.is_confidential && <input type="hidden" name="is_confidential" value="on" />}
                        <label className="flex items-center gap-1"><input type="checkbox" name="restricted" defaultChecked={sel.restricted} /> Restricted</label>
                        <label className="flex items-center gap-1"><input type="checkbox" name="client_visible" defaultChecked={sel.client_visible} /> Approved for client portal</label>
                      </div>
                      <Field label="Reason" className="sm:col-span-2"><input name="reason" placeholder="Why is this being changed?" className="input" /></Field>
                      <SubmitButton variant="outline">Save details</SubmitButton>
                    </ActionForm>
                    <div className="flex flex-wrap gap-2">
                      <Modal trigger="Upload new version" triggerClassName="btn-outline btn-sm" title="Upload new version"><ActionForm action={newVersion} className="space-y-3"><input type="hidden" name="id" value={sel.id} /><input type="file" name="file" required className="input" /><SubmitButton>Upload</SubmitButton></ActionForm></Modal>
                      {s.can('download') && <Modal trigger="Create share link" triggerClassName="btn-outline btn-sm" title="Secure expiring share link">
                        <ActionForm action={createShareLink} className="space-y-3"><input type="hidden" name="id" value={sel.id} />
                          <Field label="Expires after (days, max 30)"><input type="number" name="days" min={1} max={30} defaultValue={7} className="input" /></Field>
                          <Field label="Maximum downloads (optional)"><input type="number" name="max_uses" min={1} className="input" /></Field>
                          <Alert tone="warning">Anyone with the link can download this file until it expires or is revoked. The link is shown once.</Alert>
                          <SubmitButton>Create link</SubmitButton></ActionForm></Modal>}
                      <ActionButton action={trashDocument} fields={{ id: sel.id }} reasonPrompt="Reason for deleting (it goes to the recycle bin):" className="btn-ghost btn-sm">Move to recycle bin</ActionButton>
                    </div></>}
                  <div><h3 className="mb-1 text-xs font-semibold uppercase text-slate-500">Version history</h3>
                    <ul className="space-y-1 text-sm">{versions?.map((v) => <li key={v.id}>v{v.version} · {size(v.size_bytes)} · {names.get(v.uploaded_by)} · {formatDateTime(v.created_at)} {s.can('download') && <a className="link ml-1 text-xs" href={`/api/documents/${sel.id}/download?version=${v.version}`}>download</a>}</li>)}</ul></div>
                  {!!links?.length && <div><h3 className="mb-1 text-xs font-semibold uppercase text-slate-500">Share links</h3>
                    <ul className="space-y-1 text-sm">{links.map((l) => <li key={l.id}>Created {formatDateTime(l.created_at)} · expires {formatDateTime(l.expires_at)} · used {l.use_count}{l.max_uses ? `/${l.max_uses}` : ''} {l.revoked_at ? <Badge tone="gray">revoked</Badge> : new Date(l.expires_at) < new Date() ? <Badge tone="gray">expired</Badge> : canManage && <ActionButton action={revokeShareLink} fields={{ link_id: l.id }} className="btn-ghost btn-sm">Revoke</ActionButton>}</li>)}</ul></div>}
                  {sel.restricted && canManage && s.can('manage_users') && <div><h3 className="mb-1 text-xs font-semibold uppercase text-slate-500">Restricted access</h3>
                    <ul className="mb-2 space-y-1 text-sm">{perms?.map((p) => <li key={p.id}>{names.get(p.user_id)} {p.can_download ? <Badge tone="green">download</Badge> : <Badge>view</Badge>} <ActionButton action={revokeDocumentAccess} fields={{ perm_id: p.id }} className="btn-ghost btn-sm">Remove</ActionButton></li>)}</ul>
                    <ActionForm action={grantDocumentAccess} className="flex flex-wrap gap-2"><input type="hidden" name="document_id" value={sel.id} /><select name="user_id" className="input w-auto">{staff.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</select><label className="flex items-center gap-1 text-sm"><input type="checkbox" name="can_download" /> download</label><SubmitButton variant="outline" className="btn-sm">Grant</SubmitButton></ActionForm></div>}
                  {events && <div><h3 className="mb-1 text-xs font-semibold uppercase text-slate-500">Upload &amp; download history</h3>
                    <ul className="max-h-48 space-y-0.5 overflow-y-auto text-xs">{events.map((e) => <li key={e.id}><Badge>{e.event}</Badge> {names.get(e.actor_id) ?? 'Share link'} · {formatDateTime(e.created_at)}{e.ip && ` · ${e.ip}`}</li>)}</ul></div>}
                </div>
              </div>
            </Card>)}
        </section>
      </div>
    </div>
  );
}
