import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getSession } from '@/lib/auth';
import { readObject, contentDisposition } from '@/lib/storage';
import { rateLimit } from '@/lib/ratelimit';

export const dynamic = 'force-dynamic';
const INLINE = new Set(['application/pdf', 'image/png', 'image/jpeg', 'text/csv', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg']);

/**
 * Every file leaves storage through this route. The database decides
 * (can_view_document) whether the signed-in user may preview or download;
 * the service role is only used to read the bytes afterwards.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await getSession();
  if (!s || s.profile.status !== 'active' || s.mfaRequired) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  const rl = rateLimit(`dl:${s.userId}`, 120, 60_000);
  if (!rl.ok) return NextResponse.json({ error: 'Too many requests' }, { status: 429, headers: { 'Retry-After': String(rl.retryAfter) } });
  const preview = req.nextUrl.searchParams.get('preview') === '1';
  const versionNo = Number(req.nextUrl.searchParams.get('version') ?? 0);
  const supabase = await createClient();
  const { data: allowed } = await supabase.rpc('can_view_document', { p_doc: id, p_download: !preview });
  if (!allowed) return NextResponse.json({ error: preview ? 'You do not have access to this document' : 'Download not permitted' }, { status: 403 });
  const { data: doc } = await supabase.from('documents').select('id, name, mime_type, storage_path, current_version').eq('id', id).single();
  if (!doc) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  let path = doc.storage_path; let mime = doc.mime_type;
  if (versionNo && versionNo !== doc.current_version) {
    const { data: v } = await supabase.from('document_versions').select('storage_path, mime_type').eq('document_id', id).eq('version', versionNo).single();
    if (!v) return NextResponse.json({ error: 'Version not found' }, { status: 404 });
    path = v.storage_path; mime = v.mime_type;
  }
  const blob = await readObject(path);
  await supabase.from('document_events').insert({ document_id: id, event: preview ? 'preview' : 'download', actor_id: s.userId, details: versionNo ? { version: versionNo } : null });
  const inline = preview && INLINE.has(mime);
  return new NextResponse(blob.stream(), {
    headers: {
      'Content-Type': mime, 'Content-Length': String(blob.size),
      'Content-Disposition': contentDisposition(inline ? 'inline' : 'attachment', doc.name),
      'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
      ...(inline ? { 'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox" } : {}),
    },
  });
}
