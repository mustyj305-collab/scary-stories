'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, Eye, EyeOff, LogOut, Menu, Moon, Search, Sun, User } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { formatDateTime } from '@/lib/dates';
import { initials, cn } from '@/lib/utils';

interface Notification { id: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string; kind: string }
interface SearchHit { kind: string; id: string; title: string; subtitle: string | null; link: string }

export function Topbar({ user, onMenu }: { user: { id: string; name: string; email: string; role: string }; onMenu: () => void }) {
  const router = useRouter();
  const supabase = createClient();
  const [dark, setDark] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [notes, setNotes] = useState<Notification[]>([]);
  const [openNotes, setOpenNotes] = useState(false);
  const [openUser, setOpenUser] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
    setPrivacy(document.documentElement.classList.contains('privacy'));
  }, []);

  // Notifications: initial load + realtime
  useEffect(() => {
    let active = true;
    supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(30)
      .then(({ data }: { data: Notification[] | null }) => { if (active && data) setNotes(data); });
    const ch = supabase.channel(`notifications:${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        (payload: { new: Notification }) => {
          setNotes((n) => [payload.new, ...n].slice(0, 30));
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
            new Notification(payload.new.title, { body: payload.new.body ?? undefined, icon: '/icons/icon-192.png' });
          }
        })
      .subscribe();
    return () => { active = false; supabase.removeChannel(ch); };
  }, [user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Global search (debounced)
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc('global_search', { q });
      setHits((data as SearchHit[]) ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!searchRef.current?.contains(e.target as Node)) setHits([]); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);

  const unread = notes.filter((n) => !n.read_at).length;
  const toggleDark = () => { const v = !dark; setDark(v); document.documentElement.classList.toggle('dark', v); localStorage.setItem('rp-theme', v ? 'dark' : 'light'); };
  const togglePrivacy = () => { const v = !privacy; setPrivacy(v); document.documentElement.classList.toggle('privacy', v); localStorage.setItem('rp-privacy', v ? '1' : '0'); };
  const markAllRead = async () => {
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
    setNotes((n) => n.map((x) => ({ ...x, read_at: x.read_at ?? new Date().toISOString() })));
  };
  const openNotification = async (n: Notification) => {
    if (!n.read_at) await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id);
    setOpenNotes(false);
    setNotes((all) => all.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)));
    if (n.link) router.push(n.link);
  };
  const signOut = async () => { await supabase.auth.signOut(); window.location.href = '/login'; };

  return (
    <header className="no-print sticky top-0 z-40 flex h-14 items-center gap-2 border-b border-slate-200 bg-white/90 px-3 backdrop-blur dark:border-navy-600 dark:bg-navy-800/90 sm:px-6">
      <button className="btn-ghost lg:hidden" onClick={onMenu} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
      <div ref={searchRef} className="relative max-w-xl flex-1">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies, references, payees, documents…"
          className="input pl-9" aria-label="Global search" />
        {hits.length > 0 && (
          <div className="absolute left-0 right-0 top-11 max-h-96 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-navy-600 dark:bg-navy-800">
            {hits.map((h) => (
              <Link key={`${h.kind}-${h.id}`} href={h.link} onClick={() => { setHits([]); setQ(''); }}
                className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-navy-700">
                <span className="min-w-0"><span className="block truncate font-medium">{h.title}</span><span className="block truncate text-xs text-slate-500">{h.subtitle}</span></span>
                <span className="badge bg-slate-100 text-slate-600 dark:bg-navy-700 dark:text-slate-300">{h.kind}</span>
              </Link>
            ))}
          </div>
        )}
      </div>
      <div className="ml-auto flex items-center gap-1">
        <button className="btn-ghost" onClick={togglePrivacy} title={privacy ? 'Show amounts' : 'Hide amounts (privacy mode)'} aria-label="Privacy mode">
          {privacy ? <EyeOff className="h-4 w-4 text-emerald" /> : <Eye className="h-4 w-4" />}
        </button>
        <button className="btn-ghost" onClick={toggleDark} aria-label="Toggle dark mode">{dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>
        <div className="relative">
          <button className="btn-ghost relative" aria-label="Notifications" onClick={() => {
            setOpenNotes((o) => !o);
            if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission();
          }}>
            <Bell className="h-4 w-4" />
            {unread > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] text-white">{unread > 9 ? '9+' : unread}</span>}
          </button>
          {openNotes && (
            <div className="absolute right-0 top-11 w-80 rounded-xl border border-slate-200 bg-white shadow-xl dark:border-navy-600 dark:bg-navy-800 sm:w-96">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2 dark:border-navy-700">
                <span className="text-sm font-semibold">Notifications</span>
                <button onClick={markAllRead} className="text-xs text-emerald hover:underline">Mark all read</button>
              </div>
              <div className="max-h-96 overflow-y-auto">
                {notes.length === 0 && <p className="p-4 text-sm text-slate-500">No notifications.</p>}
                {notes.map((n) => (
                  <button key={n.id} onClick={() => openNotification(n)}
                    className={cn('block w-full border-b border-slate-50 px-4 py-2.5 text-left text-sm hover:bg-slate-50 dark:border-navy-700 dark:hover:bg-navy-700', !n.read_at && 'bg-emerald/5')}>
                    <div className="flex items-start gap-2">
                      {!n.read_at && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-emerald" />}
                      <div className="min-w-0"><div className="font-medium">{n.title}</div>
                        {n.body && <div className="line-clamp-2 text-xs text-slate-500">{n.body}</div>}
                        <div className="mt-0.5 text-[11px] text-slate-400">{formatDateTime(n.created_at)}</div></div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="relative">
          <button className="ml-1 flex h-8 w-8 items-center justify-center rounded-full bg-navy text-xs font-semibold text-white dark:bg-emerald"
            onClick={() => setOpenUser((o) => !o)} aria-label="User menu">{initials(user.name)}</button>
          {openUser && (
            <div className="absolute right-0 top-11 w-60 rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-navy-600 dark:bg-navy-800">
              <div className="px-3 py-2"><div className="truncate text-sm font-medium">{user.name}</div><div className="truncate text-xs text-slate-500">{user.email}</div><div className="mt-1 text-xs text-emerald">{user.role}</div></div>
              <Link href="/profile" onClick={() => setOpenUser(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-navy-700"><User className="h-4 w-4" /> My profile & security</Link>
              <button onClick={signOut} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-danger hover:bg-red-50 dark:hover:bg-red-500/10"><LogOut className="h-4 w-4" /> Sign out</button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
