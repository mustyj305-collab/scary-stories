'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import * as Icons from 'lucide-react';
import { ChevronsLeft, ChevronsRight, X } from 'lucide-react';
import { Logo } from '@/components/logo';
import { cn } from '@/lib/utils';
import type { NavItem } from '@/lib/nav';

export function Sidebar({ items, mobileOpen, onClose }: { items: NavItem[]; mobileOpen: boolean; onClose: () => void }) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { setCollapsed(localStorage.getItem('rp-sidebar') === '1'); }, []);
  useEffect(() => { onClose(); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = () => { setCollapsed((c) => { localStorage.setItem('rp-sidebar', c ? '0' : '1'); return !c; }); };
  const sections = [...new Set(items.map((i) => i.section))];

  const nav = (isCollapsed: boolean) => (
    <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-3">
      {sections.map((s) => (
        <div key={s}>
          {!isCollapsed && <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-400/70">{s}</div>}
          {items.filter((i) => i.section === s).map((i) => {
            const Icon = (Icons as unknown as Record<string, Icons.LucideIcon>)[i.icon] ?? Icons.Circle;
            const active = path === i.href || path.startsWith(`${i.href}/`);
            return (
              <Link key={i.href} href={i.href} title={i.label}
                className={cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-300 transition hover:bg-white/10 hover:text-white',
                  active && 'bg-emerald/15 text-white ring-1 ring-emerald/30', isCollapsed && 'justify-center px-2')}>
                <Icon className={cn('h-4 w-4 shrink-0', active && 'text-emerald')} />
                {!isCollapsed && <span className="truncate">{i.label}</span>}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <>
      <aside className={cn('no-print sticky top-0 hidden h-screen shrink-0 flex-col bg-navy transition-all lg:flex', collapsed ? 'w-16' : 'w-64')}>
        <div className={cn('flex h-14 items-center border-b border-white/10 px-4', collapsed && 'justify-center px-2')}><Logo collapsed={collapsed} /></div>
        {nav(collapsed)}
        <button onClick={toggle} className="flex items-center justify-center gap-2 border-t border-white/10 py-3 text-xs text-slate-400 hover:text-white">
          {collapsed ? <ChevronsRight className="h-4 w-4" /> : <><ChevronsLeft className="h-4 w-4" /> Collapse</>}
        </button>
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-navy/60 backdrop-blur-sm" onClick={onClose} />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col bg-navy shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-white/10 px-4">
              <Logo /><button onClick={onClose} aria-label="Close menu" className="text-slate-300"><X className="h-5 w-5" /></button>
            </div>
            {nav(false)}
          </aside>
        </div>
      )}
    </>
  );
}
