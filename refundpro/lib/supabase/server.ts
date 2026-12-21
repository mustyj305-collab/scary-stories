import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies, headers } from 'next/headers';

/** Supabase client bound to the signed-in user's session: RLS applies. */
export async function createClient() {
  const cookieStore = await cookies();
  const h = await headers();
  const forwarded = h.get('x-forwarded-for') ?? h.get('x-real-ip') ?? '';
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try { list.forEach(({ name, value, options }) => cookieStore.set(name, value, options)); } catch { /* read-only in RSC */ }
      },
    },
    // forwarded to PostgREST -> request.headers, used by the audit trail
    global: { headers: { 'x-forwarded-for': forwarded.split(',')[0]?.trim() ?? '', 'user-agent': h.get('user-agent') ?? '' } },
  });
}
