'use server';
import { getSession } from '@/lib/auth';
import { generateReport } from '@/lib/reports/service';

/** Register a print of a report (same authorisation as any export); returns the report reference. */
export async function registerPrint(query: string): Promise<{ ok: boolean; reference?: string; error?: string }> {
  const s = await getSession();
  if (!s || s.profile.status !== 'active' || s.mfaRequired) return { ok: false, error: 'Not authenticated' };
  try {
    const sp = new URLSearchParams(query);
    const r = await generateReport(s, sp.get('template') ?? '', sp, 'print');
    return { ok: true, reference: r.reference };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Not permitted' };
  }
}
