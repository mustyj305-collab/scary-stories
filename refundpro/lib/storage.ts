import 'server-only';
import { randomUUID } from 'node:crypto';
import { createClient } from './supabase/server';
import { createAdminClient } from './supabase/admin';
import { ALLOWED_UPLOAD_TYPES, MAX_UPLOAD_BYTES } from './constants';

export const BUCKET = 'documents';

export function validateFile(file: File) {
  if (!file || file.size === 0) throw new Error('Choose a file to upload');
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(`${file.name}: files are limited to 50 MB`);
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const mime = ALLOWED_UPLOAD_TYPES[ext];
  if (!mime) throw new Error(`${file.name}: file type .${ext} is not allowed`);
  return { ext, mime };
}

export function safeName(name: string) {
  return name.replace(/[^\w.\- ()]+/g, '_').slice(0, 150);
}

/** Resolve a company's system folder by its number prefix, e.g. "14." */
export async function companyFolder(companyId: string, prefix: string): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.from('folders').select('id').eq('company_id', companyId).like('name', `${prefix}%`).is('deleted_at', null).maybeSingle();
  return data?.id ?? null;
}

/**
 * Store a file privately and register it in the document library.
 * The metadata insert runs with the user's session, so RLS decides whether
 * the user may add documents here; on refusal the stored object is removed.
 */
export async function uploadDocument(opts: {
  file: File; companyId?: string | null; folderId?: string | null; folderPrefix?: string; description?: string | null;
  confidential?: boolean; clientVisible?: boolean; expiresOn?: string | null; restricted?: boolean;
}): Promise<string> {
  const { mime } = validateFile(opts.file);
  const supabase = await createClient();
  const admin = createAdminClient();
  let folderId = opts.folderId ?? null;
  if (!folderId && opts.companyId && opts.folderPrefix) folderId = await companyFolder(opts.companyId, opts.folderPrefix);
  const path = `${opts.companyId ?? 'general'}/${randomUUID()}/${safeName(opts.file.name)}`;
  const up = await admin.storage.from(BUCKET).upload(path, opts.file, { contentType: mime, upsert: false });
  if (up.error) throw new Error(`Upload failed: ${up.error.message}`);
  const { data: { user } } = await supabase.auth.getUser();
  const { data, error } = await supabase.from('documents').insert({
    folder_id: folderId, company_id: opts.companyId ?? null, name: opts.file.name, description: opts.description ?? null,
    mime_type: mime, size_bytes: opts.file.size, storage_path: path, is_confidential: !!opts.confidential,
    client_visible: !!opts.clientVisible, expires_on: opts.expiresOn ?? null, restricted: !!opts.restricted, uploaded_by: user?.id,
  }).select('id').single();
  if (error || !data) {
    await admin.storage.from(BUCKET).remove([path]);
    throw new Error(error?.message ?? 'Could not register document');
  }
  await supabase.from('document_versions').insert({ document_id: data.id, version: 1, storage_path: path, size_bytes: opts.file.size, mime_type: mime, uploaded_by: user?.id });
  await supabase.from('document_events').insert({ document_id: data.id, event: 'upload', actor_id: user?.id, details: { size: opts.file.size } });
  return data.id;
}

/** Optional file field -> document id (or null when no file chosen). */
export async function maybeUpload(fd: FormData, field: string, opts: Omit<Parameters<typeof uploadDocument>[0], 'file'>): Promise<string | null> {
  const f = fd.get(field);
  if (!(f instanceof File) || f.size === 0) return null;
  return uploadDocument({ ...opts, file: f });
}

/** Upload a new version of an existing document (the previous versions stay immutable). */
export async function uploadNewVersion(documentId: string, file: File): Promise<number> {
  const { mime } = validateFile(file);
  const supabase = await createClient();
  const admin = createAdminClient();
  const { data: doc } = await supabase.from('documents').select('id, company_id, current_version').eq('id', documentId).single();
  if (!doc) throw new Error('Document not found');
  const version = doc.current_version + 1;
  const path = `${doc.company_id ?? 'general'}/${randomUUID()}/${safeName(file.name)}`;
  const up = await admin.storage.from(BUCKET).upload(path, file, { contentType: mime, upsert: false });
  if (up.error) throw new Error(`Upload failed: ${up.error.message}`);
  const { data: { user } } = await supabase.auth.getUser();
  const v = await supabase.from('document_versions').insert({ document_id: documentId, version, storage_path: path, size_bytes: file.size, mime_type: mime, uploaded_by: user?.id });
  if (v.error) { await admin.storage.from(BUCKET).remove([path]); throw new Error(v.error.message); }
  const u = await supabase.from('documents').update({ current_version: version, storage_path: path, size_bytes: file.size, mime_type: mime }).eq('id', documentId);
  if (u.error) throw new Error(u.error.message);
  await supabase.from('document_events').insert({ document_id: documentId, event: 'new_version', actor_id: user?.id, details: { version, size: file.size } });
  return version;
}

/** Stream an object from private storage (server only). */
export async function readObject(path: string): Promise<Blob> {
  const { data, error } = await createAdminClient().storage.from(BUCKET).download(path);
  if (error || !data) throw new Error('File not found in storage');
  return data;
}

export function contentDisposition(kind: 'inline' | 'attachment', name: string) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, "'");
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
