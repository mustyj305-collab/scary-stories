export const TIMEZONE = 'Africa/Lagos';

const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, day: '2-digit', month: '2-digit', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIMEZONE, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
});

function toDate(v: string | Date): Date {
  if (v instanceof Date) return v;
  // plain dates (YYYY-MM-DD) are calendar dates: anchor at Lagos noon to avoid TZ shifts
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(`${v}T12:00:00+01:00`);
  return new Date(v);
}

/** DD/MM/YYYY in Africa/Lagos */
export function formatDate(v: string | Date | null | undefined): string {
  if (!v) return '—';
  const d = toDate(v);
  return Number.isNaN(d.getTime()) ? '—' : dateFmt.format(d);
}

/** DD/MM/YYYY HH:mm in Africa/Lagos */
export function formatDateTime(v: string | Date | null | undefined): string {
  if (!v) return '—';
  const d = toDate(v);
  return Number.isNaN(d.getTime()) ? '—' : dateTimeFmt.format(d).replace(',', '');
}

/** Today's calendar date in Lagos as YYYY-MM-DD */
export function todayLagos(): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return p;
}

/** Parse DD/MM/YYYY or YYYY-MM-DD into YYYY-MM-DD */
export function parseDateInput(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  throw new Error(`Invalid date "${v}". Use DD/MM/YYYY.`);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86400000);
}
