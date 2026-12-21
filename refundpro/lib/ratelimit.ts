/**
 * Fixed-window in-memory rate limiter (per server instance). Supabase Auth
 * applies its own rate limits to sign-in, OTP and password reset; this adds
 * a guard on the application's own sensitive endpoints. For multi-instance
 * deployments put a shared limiter (e.g. Upstash/Redis or Vercel WAF) in front.
 */
const buckets = new Map<string, { count: number; reset: number }>();

export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfter: number } {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    if (buckets.size > 10000) for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
    return { ok: true, retryAfter: 0 };
  }
  b.count += 1;
  return { ok: b.count <= limit, retryAfter: Math.ceil((b.reset - now) / 1000) };
}
