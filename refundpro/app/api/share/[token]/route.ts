import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { readObject, contentDisposition } from '@/lib/storage';
import { rateLimit } from '@/lib/ratelimit';

export const dynamic = 'force-dynamic';

/** Public, expiring share link. The raw token is never stored; only its SHA-256 hash. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const rl = rateLimit(`share:${ip}`, 30, 60_000);
  if (!rl.ok) return new NextResponse('Too many requests', { status: 429 });
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) return new NextResponse('This link is invalid or has expired.', { status: 404 });
  const { data, error } = await createAdminClient().rpc('redeem_share_link', { p_token: token });
  const doc = (data as { storage_path: string; name: string; mime_type: string }[] | null)?.[0];
  if (error || !doc) return new NextResponse('This link is invalid or has expired.', { status: 404 });
  const blob = await readObject(doc.storage_path);
  return new NextResponse(blob.stream(), {
    headers: { 'Content-Type': doc.mime_type, 'Content-Disposition': contentDisposition('attachment', doc.name), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' },
  });
}
