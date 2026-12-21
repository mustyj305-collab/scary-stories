import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { rateLimit } from '@/lib/ratelimit';

const PUBLIC_PATHS = ['/login', '/auth', '/api/share', '/api/cron', '/manifest.webmanifest', '/sw.js', '/offline.html', '/icons', '/forbidden'];

export async function middleware(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const path = request.nextUrl.pathname;

  // Rate limits: auth pages and API routes
  if (path.startsWith('/api/') || (request.method === 'POST' && (path.startsWith('/login') || path.startsWith('/auth')))) {
    const limit = path.startsWith('/api/') ? 240 : 20;
    const r = rateLimit(`${ip}:${path.startsWith('/api/') ? 'api' : 'auth'}`, limit, 60_000);
    if (!r.ok) return new NextResponse('Too many requests', { status: 429, headers: { 'Retry-After': String(r.retryAfter) } });
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  // Refreshes the session cookie; must run on every request
  const { data: { user } } = await supabase.auth.getUser();

  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`) || path.startsWith(p));
  if (!user && !isPublic && path !== '/') {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', path);
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|svg|ico)$).*)'],
};
