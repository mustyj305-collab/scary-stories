import { requireSession } from '@/lib/auth';
import { NAV } from '@/lib/nav';
import { Shell } from '@/components/layout/shell';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSession();
  const items = NAV.filter((i) => !i.perm || i.perm.every((p) => s.can(p)));
  const supabase = await createClient();
  const { data: rows } = await supabase.from('system_settings').select('key, value').in('key', ['security', 'environment']);
  const sec = rows?.find((r) => r.key === 'security');
  const idle = Number((sec?.value as { session_idle_minutes?: number } | null)?.session_idle_minutes ?? 30);
  const demo = rows?.find((r) => r.key === 'environment')?.value === 'demo';
  return (
    <Shell items={items} idleMinutes={idle} demo={demo}
      user={{ id: s.userId, name: s.profile.full_name ?? s.profile.email, email: s.profile.email, role: s.profile.roles?.name ?? s.roleKey }}>
      {children}
    </Shell>
  );
}
