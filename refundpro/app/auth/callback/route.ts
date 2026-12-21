import { NextResponse, type NextRequest } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';

/**
 * Handles links from Supabase e-mails (invitation, password recovery,
 * e-mail change). Supports PKCE (?code=) and token-hash (?token_hash=&type=).
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const next = url.searchParams.get('next');
  const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/auth/set-password';
  const supabase = await createClient();
  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type') as EmailOtpType | null;

  let ok = false;
  if (code) ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  else if (tokenHash && type) ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type })).error;

  const dest = request.nextUrl.clone();
  dest.search = '';
  if (!ok) { dest.pathname = '/login'; dest.searchParams.set('error', 'link'); return NextResponse.redirect(dest); }
  dest.pathname = type === 'invite' || type === 'recovery' ? '/auth/set-password' : safeNext;
  return NextResponse.redirect(dest);
}
