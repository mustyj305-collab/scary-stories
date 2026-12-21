'use client';
import { useState, type ReactNode } from 'react';
import { Sidebar } from './sidebar';
import { Topbar } from './topbar';
import { IdleLogout } from './idle-logout';
import type { NavItem } from '@/lib/nav';

export function Shell({ items, user, idleMinutes, demo = false, children }: {
  items: NavItem[]; user: { id: string; name: string; email: string; role: string }; idleMinutes: number; demo?: boolean; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-screen">
      <Sidebar items={items} mobileOpen={open} onClose={() => setOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        {demo && (
          <div role="status" className="bg-warn px-3 py-1 text-center text-xs font-semibold text-navy">
            DEMO ENVIRONMENT · all companies, people and figures are fictional
          </div>
        )}
        <Topbar user={user} onMenu={() => setOpen(true)} />
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-3 py-5 sm:px-6">{children}</main>
      </div>
      <IdleLogout minutes={idleMinutes} />
    </div>
  );
}
