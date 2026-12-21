'use client';
import { useActionState, useEffect, useRef, useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { useRouter } from 'next/navigation';
import { Loader2, X } from 'lucide-react';
import type { ActionResult } from '@/lib/action';
import { cn } from '@/lib/utils';

type Action = (prev: ActionResult, fd: FormData) => Promise<ActionResult>;

export function SubmitButton({ children, className, variant = 'primary', pendingText }: { children: ReactNode; className?: string; variant?: 'primary' | 'success' | 'danger' | 'outline'; pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={cn(`btn-${variant}`, className)}>
      {pending && <Loader2 className="h-4 w-4 animate-spin" />}
      {pending ? pendingText ?? 'Saving…' : children}
    </button>
  );
}

/** Form bound to a server action; shows errors, refreshes or redirects on success. */
export function ActionForm({ action, children, className, onSuccess, resetOnSuccess, successMessage, confirm }: {
  action: Action; children: ReactNode; className?: string; onSuccess?: (r: ActionResult) => void;
  resetOnSuccess?: boolean; successMessage?: string; confirm?: string;
}) {
  const [state, formAction] = useActionState(action, { ok: false });
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!state.at) return;
    if (state.ok) {
      if (resetOnSuccess) ref.current?.reset();
      onSuccess?.(state);
      // close the surrounding modal, if any
      if (!state.message) ref.current?.closest('dialog')?.close();
      if (state.redirect) router.push(state.redirect); else router.refresh();
    }
  }, [state.at]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <form ref={ref} action={formAction} className={className}
      onSubmit={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      {children}
      {state.at && !state.ok && state.message && (
        <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">{state.message}</p>
      )}
      {state.at && state.ok && (state.message || successMessage) && (
        <p className="mt-3 rounded-lg border border-emerald/30 bg-emerald/10 px-3 py-2 text-sm text-emerald">{state.message ?? successMessage}</p>
      )}
    </form>
  );
}

/** Button that opens a modal containing a form. */
export function Modal({ trigger, title, children, wide, triggerClassName }: { trigger: ReactNode; title: string; children: ReactNode; wide?: boolean; triggerClassName?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open) ref.current?.showModal(); else ref.current?.close(); }, [open]);
  return (
    <>
      <button type="button" className={triggerClassName ?? 'btn-primary'} onClick={() => setOpen(true)}>{trigger}</button>
      <dialog ref={ref} onClose={() => setOpen(false)}
        className={cn('w-[calc(100%-2rem)] rounded-2xl border border-slate-200 bg-white p-0 text-slate-800 shadow-2xl backdrop:bg-navy/50 backdrop:backdrop-blur-sm dark:border-navy-600 dark:bg-navy-800 dark:text-slate-100',
          wide ? 'max-w-4xl' : 'max-w-xl')}>
        {open && (
          <div>
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3 dark:border-navy-700">
              <h3 className="font-semibold text-navy dark:text-white">{title}</h3>
              <button type="button" aria-label="Close" className="btn-ghost btn-sm" onClick={() => setOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="max-h-[80vh] overflow-y-auto p-5">{children}</div>
          </div>
        )}
      </dialog>
    </>
  );
}

/** One-click action (with optional confirmation and reason prompt). */
export function ActionButton({ action, fields, children, className, confirm, reasonPrompt }: {
  action: Action; fields?: Record<string, string>; children: ReactNode; className?: string; confirm?: string; reasonPrompt?: string;
}) {
  const [state, formAction, pending] = useActionState(action, { ok: false });
  const router = useRouter();
  const reasonRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!state.at) return;
    if (state.ok) { if (state.redirect) router.push(state.redirect); else router.refresh(); }
    else if (state.message) window.alert(state.message);
  }, [state.at]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <form action={formAction} className="inline"
      onSubmit={(e) => {
        if (reasonPrompt) {
          const r = window.prompt(reasonPrompt);
          if (!r || r.trim().length < 5) { e.preventDefault(); if (r !== null) window.alert('Please give a reason of at least 5 characters.'); return; }
          if (reasonRef.current) reasonRef.current.value = r.trim();
        } else if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}>
      {Object.entries(fields ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <input ref={reasonRef} type="hidden" name="reason" />
      <button type="submit" disabled={pending} className={className ?? 'btn-outline btn-sm'}>
        {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{children}
      </button>
    </form>
  );
}

/** Auto-submitting filter bar (GET form). */
export function FilterBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <form className={cn('no-print mb-4 flex flex-wrap items-end gap-2', className)}
      onChange={(e) => { const t = e.target as HTMLElement; if (t.tagName === 'SELECT' || (t as HTMLInputElement).type === 'date') (e.currentTarget as HTMLFormElement).requestSubmit(); }}>
      {children}
    </form>
  );
}
