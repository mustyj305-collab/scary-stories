import { NextResponse, type NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { mailConfigured, sendMail } from '@/lib/mailer';
import { todayLagos } from '@/lib/dates';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

function authorised(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const got = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (!secret || secret.length < 16) return false;
  const a = Buffer.from(got); const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Scheduled background tasks (Vercel Cron / any scheduler, every 15 minutes):
 * reminders, overdue & escalation alerts, stage processing-time alerts,
 * document expiry, then e-mail delivery and the daily digest.
 */
export async function GET(req: NextRequest) {
  if (!authorised(req)) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  const admin = createAdminClient();
  const jobs = await admin.rpc('run_scheduled_jobs');
  if (jobs.error) return NextResponse.json({ error: jobs.error.message }, { status: 500 });

  const { data: cfg } = await admin.from('system_settings').select('key, value').in('key', ['notifications', 'digest_state']);
  const settings = Object.fromEntries((cfg ?? []).map((r) => [r.key, r.value as Record<string, unknown>]));
  const n = settings.notifications ?? {};
  const emailOn = n.email_enabled !== false && mailConfigured();
  let emailed = 0; let failed = 0; let digests = 0;

  if (emailOn) {
    const since = new Date(Date.now() - 2 * 86400000).toISOString();
    const { data: pending } = await admin.from('notifications').select('id, title, body, link, user_id, profiles!inner(email, status)')
      .eq('send_email', true).is('emailed_at', null).is('read_at', null).gte('created_at', since).eq('profiles.status', 'active').order('created_at').limit(150);
    for (const p of pending ?? []) {
      const email = (p.profiles as unknown as { email: string }).email;
      try { await sendMail(email, p.title, [p.body ?? ''].filter(Boolean), p.link); emailed++; } catch { failed++; continue; }
      await admin.from('notifications').update({ emailed_at: new Date().toISOString() }).eq('id', p.id);
    }

    // Daily digest once a day after 07:00 Lagos time
    const today = todayLagos();
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', hour12: false }).format(new Date()));
    if (n.daily_digest !== false && hour >= 7 && (settings.digest_state as { last?: string } | undefined)?.last !== today) {
      await admin.from('system_settings').upsert({ key: 'digest_state', value: { last: today } }, { onConflict: 'key' });
      const { data: tasks } = await admin.from('tasks').select('assigned_to, title, due_date').not('assigned_to', 'is', null).in('status', ['todo', 'in_progress', 'blocked']).lte('due_date', today);
      const { data: people } = await admin.from('profiles').select('id, email, full_name').eq('status', 'active').eq('user_type', 'staff');
      const byUser = new Map<string, { title: string; due_date: string }[]>();
      for (const t of tasks ?? []) { const l = byUser.get(t.assigned_to!) ?? []; l.push(t); byUser.set(t.assigned_to!, l); }
      for (const person of people ?? []) {
        const mine = byUser.get(person.id);
        if (!mine?.length) continue;
        const overdue = mine.filter((t) => t.due_date < today).length;
        try {
          await sendMail(person.email, `Today's activities: ${mine.length} task(s)${overdue ? `, ${overdue} overdue` : ''}`,
            mine.slice(0, 15).map((t) => `• ${t.title}${t.due_date < today ? ' (overdue)' : ''}`), '/tasks?tab=today');
          digests++;
        } catch { failed++; }
      }
    }
  }
  return NextResponse.json({ ok: true, jobs: jobs.data, emailed, digests, failed, email: emailOn ? 'on' : 'off' });
}
