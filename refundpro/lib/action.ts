import { friendlyError } from './utils';

export interface ActionResult { ok: boolean; message?: string; redirect?: string; data?: unknown; at?: number }
export const initialState: ActionResult = { ok: false };

/** Wrap a server action body: converts thrown errors into a user-facing result. */
export async function run(fn: () => Promise<Partial<ActionResult> | void>): Promise<ActionResult> {
  try {
    const r = await fn();
    return { ok: true, ...(r ?? {}), at: Date.now() };
  } catch (e) {
    // Next.js redirect() throws a special error that must propagate
    if (e && typeof e === 'object' && 'digest' in e && String((e as { digest?: string }).digest).startsWith('NEXT_REDIRECT')) throw e;
    return { ok: false, message: friendlyError(e), at: Date.now() };
  }
}

/** Throw if a Supabase response has an error. */
export function check<T>(res: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (res.error) throw new Error(res.error.message);
  return res.data as NonNullable<T>;
}
