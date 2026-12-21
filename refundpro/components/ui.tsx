import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { formatNaira } from '@/lib/money';

export function PageHeader({ title, description, actions, back }: { title: string; description?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {back && <Link href={back.href} className="mb-1 inline-block text-xs text-slate-500 hover:text-emerald">← {back.label}</Link>}
        <h1 className="text-xl font-semibold tracking-tight text-navy dark:text-white sm:text-2xl">{title}</h1>
        {description && <div className="mt-1 text-sm text-slate-500 dark:text-slate-400">{description}</div>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className, pad = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cn('card', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-navy-700 sm:px-5">
          <h2 className="text-sm font-semibold text-navy dark:text-white">{title}</h2>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn(pad && 'card-pad')}>{children}</div>
    </section>
  );
}

/** Financial amount, masked in privacy mode. */
export function Money({ kobo, className, blankZero }: { kobo: number | null | undefined; className?: string; blankZero?: boolean }) {
  const neg = (kobo ?? 0) < 0;
  return <span className={cn('money tabular-nums', neg && 'text-danger', className)}>{formatNaira(kobo, { blankZero })}</span>;
}

export function StatCard({ label, kobo, value, hint, tone = 'default', href }: {
  label: string; kobo?: number | null; value?: ReactNode; hint?: ReactNode; tone?: 'default' | 'good' | 'warn' | 'bad'; href?: string;
}) {
  const body = (
    <div className={cn('card card-pad h-full transition', href && 'hover:border-emerald/50')}>
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</div>
      <div className={cn('mt-1.5 text-lg font-semibold sm:text-xl',
        tone === 'good' && 'text-emerald', tone === 'warn' && 'text-amber-600', tone === 'bad' && 'text-danger',
        tone === 'default' && 'text-navy dark:text-white')}>
        {kobo !== undefined ? <Money kobo={kobo} /> : value}
      </div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

const BADGE_TONES: Record<string, string> = {
  green: 'bg-emerald/10 text-emerald ring-1 ring-emerald/20',
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  red: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
  blue: 'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300',
  navy: 'bg-navy/10 text-navy dark:bg-white/10 dark:text-white',
  gray: 'bg-slate-100 text-slate-600 dark:bg-navy-700 dark:text-slate-300',
  purple: 'bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300',
};

const STATUS_TONE: Record<string, keyof typeof BADGE_TONES> = {
  active: 'green', completed: 'green', paid: 'green', reconciled: 'green', approved: 'green', authorised: 'green', verified: 'green',
  fully_paid: 'green', cleared: 'green', done: 'green', matched: 'green', posted: 'blue', received: 'blue',
  in_progress: 'blue', processing: 'blue', submitted: 'blue', awaiting_approval: 'amber', proposed: 'amber', part_paid: 'amber',
  awaiting_payment: 'amber', awaiting_documents: 'amber', awaiting_response: 'amber', under_review: 'amber', pending: 'amber',
  pending_review: 'amber', unverified: 'amber', unmatched: 'amber', todo: 'gray', invited: 'amber', draft: 'gray',
  on_hold: 'gray', not_started: 'gray', skipped: 'gray', not_approved: 'gray', cancelled: 'gray', closed: 'navy',
  delayed: 'red', rejected: 'red', reversed: 'red', suspended: 'red', flagged: 'red', blocked: 'red', disputed: 'red',
  returned_for_correction: 'red', overdue: 'red', urgent: 'red', high: 'amber', medium: 'blue', low: 'gray',
  confidential: 'purple', danger: 'red', warning: 'amber', info: 'blue',
};

export function Badge({ children, tone, status, className }: { children?: ReactNode; tone?: keyof typeof BADGE_TONES; status?: string | null; className?: string }) {
  const t = tone ?? (status ? STATUS_TONE[status] : undefined) ?? 'gray';
  const text = children ?? (status ? status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '');
  return <span className={cn('badge', BADGE_TONES[t], className)}>{text}</span>;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center dark:border-navy-600">
      <div className="text-sm font-medium text-slate-700 dark:text-slate-200">{title}</div>
      {children && <div className="mt-1 text-sm text-slate-500">{children}</div>}
    </div>
  );
}

export function Field({ label, name, children, hint, className, required }: { label: string; name?: string; children: ReactNode; hint?: ReactNode; className?: string; required?: boolean }) {
  return (
    <div className={className}>
      <label className="label" htmlFor={name}>{label}{required && <span className="text-danger"> *</span>}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function TableWrap({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('max-h-[70vh] overflow-auto rounded-xl border border-slate-200 dark:border-navy-600', className)}>{children}</div>;
}

export function Tabs({ tabs, active, base }: { tabs: { key: string; label: string; hidden?: boolean }[]; active: string; base: string }) {
  return (
    <nav className="no-print -mx-1 mb-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-1 dark:border-navy-600">
      {tabs.filter((t) => !t.hidden).map((t) => (
        <Link key={t.key} href={`${base}${base.includes('?') ? '&' : '?'}tab=${t.key}`} scroll={false}
          className={cn('whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium',
            active === t.key ? 'border-emerald text-emerald' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-white')}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function DL({ items, cols = 2 }: { items: [ReactNode, ReactNode][]; cols?: 2 | 3 | 4 }) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-3', cols === 2 && 'sm:grid-cols-2', cols === 3 && 'sm:grid-cols-3', cols === 4 && 'sm:grid-cols-2 lg:grid-cols-4')}>
      {items.map(([k, v], i) => (
        <div key={i}>
          <dt className="text-xs uppercase tracking-wide text-slate-500">{k}</dt>
          <dd className="mt-0.5 text-sm text-slate-800 dark:text-slate-100">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Alert({ tone = 'info', children }: { tone?: 'info' | 'warning' | 'danger' | 'success'; children: ReactNode }) {
  return (
    <div className={cn('rounded-lg border px-3 py-2 text-sm',
      tone === 'info' && 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200',
      tone === 'warning' && 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200',
      tone === 'danger' && 'border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200',
      tone === 'success' && 'border-emerald/30 bg-emerald/10 text-emerald')}>
      {children}
    </div>
  );
}

export function Pagination({ page, pageSize, total, base }: { page: number; pageSize: number; total: number; base: string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const href = (p: number) => `${base}${base.includes('?') ? '&' : '?'}page=${p}`;
  return (
    <div className="mt-3 flex items-center justify-between text-sm text-slate-500">
      <span>Page {page} of {pages} · {total} records</span>
      <div className="flex gap-2">
        {page > 1 && <Link className="btn-outline btn-sm" href={href(page - 1)}>Previous</Link>}
        {page < pages && <Link className="btn-outline btn-sm" href={href(page + 1)}>Next</Link>}
      </div>
    </div>
  );
}
