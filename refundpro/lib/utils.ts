import { clsx, type ClassValue } from 'clsx';
export function cn(...inputs: ClassValue[]) { return clsx(inputs); }

/** Translate database errors into readable messages. */
export function friendlyError(err: unknown): string {
  const msg = typeof err === 'string' ? err : (err as { message?: string })?.message ?? 'Unexpected error';
  if (/row-level security|PERMISSION_DENIED|permission denied/i.test(msg)) {
    const m = /PERMISSION_DENIED:?\s*(.*)/.exec(msg);
    return m && m[1] ? `Not authorised: ${m[1]}` : 'You are not authorised to perform this action.';
  }
  const codes: [RegExp, string][] = [
    [/DUPLICATE_SUSPECTED/, 'A matching transaction already exists. Tick "confirm duplicate" only if this is genuinely a separate payment.'],
    [/OVERPAYMENT: (.*)/, 'Payment exceeds the outstanding authorised balance.'],
    [/POOL_EXCEEDED/, 'Distributions exceed the approved facilitator pool.'],
    [/UNBALANCED/, 'Ledger entries do not balance.'],
    [/override_justified/, 'A manual override needs a reason (min 5 characters) and a supporting document.'],
    [/lawful_basis_before_authorise/, 'This allocation requires verified lawful basis before it can be authorised.'],
    [/custom_basis_fields/, 'A custom basis needs an amount and a note.'],
  ];
  for (const [re, text] of codes) if (re.test(msg)) return text;
  return msg.replace(/^(COMPLIANCE|SEGREGATION_OF_DUTIES|APPROVAL_LIMIT|IMMUTABLE):\s*/, '');
}

export function str(fd: FormData, k: string): string | null {
  const v = fd.get(k);
  if (v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}
export function bool(fd: FormData, k: string): boolean {
  const v = fd.get(k);
  return v === 'on' || v === 'true' || v === '1';
}
export function initials(name: string | null | undefined): string {
  return (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
}
