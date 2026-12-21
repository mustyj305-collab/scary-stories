'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { assertPerm } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { uploadDocument, uploadNewVersion } from '@/lib/storage';
import { randomToken, sha256Hex } from '@/lib/crypto';
import { parseDateInput } from '@/lib/dates';
import { str, bool } from '@/lib/utils';

const done = () => revalidatePath('/documents');

async function folderCompany(folderId: string | null): Promise<string | null> {
  if (!folderId) return null;
  const supabase = await createClient();
  const { data } = await supabase.from('folders').select('company_id').eq('id', folderId).single();
  return data?.company_id ?? null;
}

async function event(documentId: string, ev: string, details?: Record<string, unknown>) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  await supabase.from('document_events').insert({ document_id: documentId, event: ev, actor_id: user?.id, details: details ?? null });
}

export async function createFolder(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_documents');
    const supabase = await createClient();
    const parent = str(fd, 'parent_id');
    const name = str(fd, 'name');
    if (!name) throw new Error('Folder name is required');
    check(await supabase.from('folders').insert({ parent_id: parent, company_id: str(fd, 'company_id') ?? (await folderCompany(parent)), name,
      is_confidential: bool(fd, 'is_confidential'), restricted: bool(fd, 'restricted') }));
    done();
  });
}

export async function uploadFiles(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_documents');
    const folderId = str(fd, 'folder_id');
    const companyId = await folderCompany(folderId);
    const files = fd.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) throw new Error('Choose or drop at least one file');
    const errors: string[] = []; let ok = 0;
    for (const file of files) {
      try {
        await uploadDocument({ file, folderId, companyId, description: str(fd, 'description'), confidential: bool(fd, 'is_confidential'),
          clientVisible: bool(fd, 'client_visible'), expiresOn: parseDateInput(str(fd, 'expires_on')), restricted: bool(fd, 'restricted') });
        ok++;
      } catch (e) { errors.push(`${file.name}: ${(e as Error).message}`); }
    }
    done();
    if (errors.length && !ok) throw new Error(errors.join('; '));
    return { message: `${ok} file(s) uploaded.${errors.length ? ` Failed: ${errors.join('; ')}` : ''}` };
  });
}

export async function updateDocument(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_documents');
    const supabase = await createClient();
    const id = str(fd, 'id')!;
    const { data: before } = await supabase.from('documents').select('name, folder_id').eq('id', id).single();
    if (!before) throw new Error('Document not found');
    const patch: Record<string, unknown> = {
      name: str(fd, 'name'), description: str(fd, 'description'), folder_id: str(fd, 'folder_id'),
      expires_on: parseDateInput(str(fd, 'expires_on')), client_visible: bool(fd, 'client_visible'), restricted: bool(fd, 'restricted'),
      is_confidential: bool(fd, 'is_confidential'),
    };
    if (!patch.name) throw new Error('Name is required');
    check(await supabase.rpc('update_with_reason', { p_table: 'documents', p_id: id, p_patch: patch, p_reason: str(fd, 'reason') ?? 'Document details updated' }));
    if (before.name !== patch.name) await event(id, 'rename', { from: before.name, to: patch.name });
    if (before.folder_id !== patch.folder_id) await event(id, 'move', { from: before.folder_id, to: patch.folder_id });
    else await event(id, 'edit');
    done();
    return { message: 'Saved.' };
  });
}

export async function newVersion(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_documents');
    const f = fd.get('file');
    if (!(f instanceof File) || !f.size) throw new Error('Choose a file');
    const v = await uploadNewVersion(str(fd, 'id')!, f);
    done();
    return { message: `Version ${v} uploaded; earlier versions are retained.` };
  });
}

export async function trashDocument(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('manage_documents');
    const supabase = await createClient();
    const id = str(fd, 'id')!;
    const restore = str(fd, 'restore') === '1';
    check(await supabase.rpc('update_with_reason', { p_table: 'documents', p_id: id, p_reason: str(fd, 'reason') ?? (restore ? 'Restored from recycle bin' : 'Moved to recycle bin'),
      p_patch: restore ? { deleted_at: null, deleted_by: null } : { deleted_at: new Date().toISOString(), deleted_by: s.userId } }));
    await event(id, restore ? 'restore' : 'delete');
    done();
  });
}

export async function trashFolder(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('manage_documents');
    const supabase = await createClient();
    const id = str(fd, 'id')!;
    const restore = str(fd, 'restore') === '1';
    if (!restore) {
      const [{ count: docs }, { count: subs }] = await Promise.all([
        supabase.from('documents').select('id', { count: 'exact', head: true }).eq('folder_id', id).is('deleted_at', null),
        supabase.from('folders').select('id', { count: 'exact', head: true }).eq('parent_id', id).is('deleted_at', null)]);
      if ((docs ?? 0) + (subs ?? 0) > 0) throw new Error('Move or delete the folder’s contents first');
    }
    check(await supabase.rpc('update_with_reason', { p_table: 'folders', p_id: id, p_reason: str(fd, 'reason') ?? (restore ? 'Folder restored' : 'Folder deleted'),
      p_patch: restore ? { deleted_at: null, deleted_by: null } : { deleted_at: new Date().toISOString(), deleted_by: s.userId } }));
    done();
  });
}

export async function renameFolder(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_documents');
    const supabase = await createClient();
    check(await supabase.rpc('update_with_reason', { p_table: 'folders', p_id: str(fd, 'id'), p_patch: { name: str(fd, 'name'), is_confidential: bool(fd, 'is_confidential'), restricted: bool(fd, 'restricted') }, p_reason: 'Folder updated' }));
    done();
  });
}

export async function createShareLink(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_documents', 'download');
    const supabase = await createClient();
    const days = Math.min(30, Math.max(1, Number(str(fd, 'days') ?? 7)));
    const token = randomToken(32);
    const docId = str(fd, 'id')!;
    const { data: { user } } = await supabase.auth.getUser();
    check(await supabase.from('share_links').insert({ document_id: docId, token_hash: sha256Hex(token), expires_at: new Date(Date.now() + days * 86400_000).toISOString(),
      max_uses: str(fd, 'max_uses') ? Number(str(fd, 'max_uses')) : null, created_by: user?.id }));
    await event(docId, 'share', { days });
    const base = process.env.NEXT_PUBLIC_APP_URL ?? '';
    done();
    return { message: `Share link (copy now – it will not be shown again): ${base}/api/share/${token}`, data: { token } };
  });
}

export async function revokeShareLink(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_documents');
    const supabase = await createClient();
    check(await supabase.from('share_links').update({ revoked_at: new Date().toISOString() }).eq('id', str(fd, 'link_id')));
    done();
  });
}

export async function grantDocumentAccess(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_documents', 'manage_users');
    const supabase = await createClient();
    const docId = str(fd, 'document_id'); const folderId = str(fd, 'folder_id');
    const userId = str(fd, 'user_id');
    if (!userId) throw new Error('Choose a user');
    const del = supabase.from('document_permissions').delete().eq('user_id', userId);
    check(await (docId ? del.eq('document_id', docId) : del.eq('folder_id', folderId)));
    check(await supabase.from('document_permissions').insert({ document_id: docId, folder_id: docId ? null : folderId, user_id: userId, can_view: true, can_download: bool(fd, 'can_download') }));
    done();
  });
}

export async function revokeDocumentAccess(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('manage_documents', 'manage_users');
    const supabase = await createClient();
    check(await supabase.from('document_permissions').delete().eq('id', str(fd, 'perm_id')));
    done();
  });
}
