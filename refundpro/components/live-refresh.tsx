'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

/** Re-renders the page when any of the given tables change (Supabase Realtime, RLS-filtered). */
export function LiveRefresh({ tables, channel }: { tables: string[]; channel: string }) {
  const router = useRouter();
  useEffect(() => {
    const supabase = createClient();
    let t: ReturnType<typeof setTimeout>;
    const refresh = () => { clearTimeout(t); t = setTimeout(() => router.refresh(), 800); };
    let ch = supabase.channel(channel);
    for (const table of tables) ch = ch.on('postgres_changes', { event: '*', schema: 'public', table }, refresh);
    ch.subscribe();
    return () => { clearTimeout(t); supabase.removeChannel(ch); };
  }, [channel, router, tables.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
