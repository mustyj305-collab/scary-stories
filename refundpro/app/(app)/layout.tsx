import { requireSession } from '@/lib/auth';
import { NAV } from '@/lib/nav';
import { Shell } from '@/components/layout/shell';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSession();
  const items = NAV.filter((i) => !i.perm || i.perm.every((p) => s.can(p)));
  const supabase = await createClient();
  const { data: sec } = await supabase.from('system_settings').select('value').eq('key', 'security').maybeSingle();
  const idle = Number((sec?.value as { session_idle_minutes?: number } | null)?.session_idle_minutes ?? 30);
  return (
    <Shell items={items} idleMinutes={idle}
      user={{ id: s.userId, name: s.profile.full_name ?? s.profile.email, email: s.profile.email, role: s.profile.roles?.name ?? s.roleKey }}>
      {children}
    </Shell>
  );
}
