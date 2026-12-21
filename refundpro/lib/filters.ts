/** Turn month / quarter / year shortcuts into an explicit date range. */
export function resolvePeriod(sp: Record<string, string | undefined>): { date_from?: string; date_to?: string } {
  if (sp.month && /^\d{4}-\d{2}$/.test(sp.month)) {
    const [y, m] = sp.month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { date_from: `${sp.month}-01`, date_to: `${sp.month}-${String(last).padStart(2, '0')}` };
  }
  if (sp.quarter && /^\d{4}-Q[1-4]$/.test(sp.quarter)) {
    const y = Number(sp.quarter.slice(0, 4)); const q = Number(sp.quarter.slice(-1));
    const sm = (q - 1) * 3 + 1; const em = sm + 2;
    const last = new Date(Date.UTC(y, em, 0)).getUTCDate();
    return { date_from: `${y}-${String(sm).padStart(2, '0')}-01`, date_to: `${y}-${String(em).padStart(2, '0')}-${last}` };
  }
  if (sp.year && /^\d{4}$/.test(sp.year)) return { date_from: `${sp.year}-01-01`, date_to: `${sp.year}-12-31` };
  return { date_from: sp.date_from || undefined, date_to: sp.date_to || undefined };
}
