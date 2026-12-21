import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getSession } from '@/lib/auth';
import { contentDisposition } from '@/lib/storage';

export const dynamic = 'force-dynamic';

/** Chat attachment: readable only if RLS lets the user read the message (room access). */
export async function GET(_req: Request, { params }: { params: Promise<{ messageId: string }> }) {
  const { messageId } = await params;
  const s = await getSession();
  if (!s || !s.isStaff || s.mfaRequired) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  const supabase = await createClient();
  const { data: m } = await supabase.from('messages').select('attachment_path, attachment_name, attachment_type, deleted_at').eq('id', messageId).single();
  if (!m?.attachment_path || m.deleted_at) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data, error } = await createAdminClient().storage.from('chat').download(m.attachment_path);
  if (error || !data) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const inline = /^(audio|image)\//.test(m.attachment_type ?? '') || m.attachment_type === 'application/pdf';
  return new NextResponse(data.stream(), { headers: { 'Content-Type': m.attachment_type ?? 'application/octet-stream', 'Content-Disposition': contentDisposition(inline ? 'inline' : 'attachment', m.attachment_name ?? 'file'),
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}
