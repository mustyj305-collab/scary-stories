import { NextResponse, type NextRequest } from 'next/server';
import { getSession } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';
import { contentDisposition } from '@/lib/storage';
import { ReportError } from '@/lib/reports/build';
import { generateReport, loadBranding } from '@/lib/reports/service';
import { renderCsv, renderPdf, renderXlsx } from '@/lib/reports/render';
import { FORMATS, type ReportFormat } from '@/lib/reports/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Report export. Every request is authorised on the server: the template's
 * permission and confidentiality are checked, data is read through the
 * user's own session (RLS), and each export is written to the reports register.
 */
export async function GET(req: NextRequest) {
  const s = await getSession();
  if (!s || s.profile.status !== 'active' || s.mfaRequired) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  const rl = rateLimit(`rpt:${s.userId}`, 30, 60_000);
  if (!rl.ok) return NextResponse.json({ error: 'Too many report requests. Please wait a moment.' }, { status: 429, headers: { 'Retry-After': String(rl.retryAfter) } });
  const sp = req.nextUrl.searchParams;
  const key = sp.get('template') ?? '';
  const format = (sp.get('format') ?? 'pdf') as ReportFormat;
  if (!FORMATS.includes(format) || format === 'print') return NextResponse.json({ error: 'Unsupported format' }, { status: 400 });
  try {
    const report = await generateReport(s, key, sp, format);
    const base = `${report.reference ?? 'report'} ${report.title}`.replace(/[^\w\s.-]+/g, '').replace(/\s+/g, '_').slice(0, 120);
    const headers: Record<string, string> = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
    if (format === 'csv') {
      return new NextResponse(renderCsv(report), { headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': contentDisposition('attachment', `${base}.csv`) } });
    }
    const branding = await loadBranding();
    if (format === 'xlsx') {
      const buf = await renderXlsx(report, branding);
      return new NextResponse(buf as unknown as BodyInit, { headers: { ...headers, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': contentDisposition('attachment', `${base}.xlsx`) } });
    }
    const pdf = renderPdf(report, branding);
    const inline = sp.get('inline') === '1';
    return new NextResponse(pdf as unknown as BodyInit, { headers: { ...headers, 'Content-Type': 'application/pdf', 'Content-Disposition': contentDisposition(inline ? 'inline' : 'attachment', `${base}.pdf`) } });
  } catch (e) {
    const status = e instanceof ReportError ? e.status : 500;
    if (status === 500) console.error('report failed', key, e);
    return NextResponse.json({ error: e instanceof Error && status !== 500 ? e.message : 'The report could not be generated.' }, { status });
  }
}
