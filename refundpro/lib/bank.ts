import 'server-only';
import { decryptSecret } from './crypto';

/** Full account number only for users allowed to see banking details; otherwise ••••1234 */
export function accountDisplay(enc: string | null | undefined, last4: string | null | undefined, canSee: boolean): string {
  if (!enc && !last4) return '—';
  if (canSee && enc) {
    try { return decryptSecret(enc) ?? `••••${last4 ?? ''}`; } catch { return `••••${last4 ?? ''}`; }
  }
  return `••••${last4 ?? ''}`;
}
