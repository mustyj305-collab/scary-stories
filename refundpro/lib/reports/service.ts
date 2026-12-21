import 'server-only';
import { createClient } from '../supabase/server';
import { createAdminClient } from '../supabase/admin';
import { profileNames } from '../lookups';
import type { SessionContext } from '../auth';
import { buildReport, countRows, ReportError, templateExists, type TemplateConfig } from './build';
import type { Branding, ReportData, ReportFormat } from './types';

/** Template configuration is not sensitive; read it with the service role so client users can use their two templates. */
export async function loadTemplate(key: string): Promise<TemplateConfig> {
  if (!templateExists(key)) throw new ReportError('Unknown report template.', 404);
  const { data } = await createAdminClient().from('report_templates').select('*').eq('key', key).maybeSingle();
  if (!data) throw new ReportError('Unknown report template.', 404);
  return data as TemplateConfig;
}

export async function loadBranding(): Promise<Branding> {
  const admin = createAdminClient();
  const { data } = await admin.from('system_settings').select('key, value').in('key', ['organisation', 'branding']);
  const v = Object.fromEntries((data ?? []).map((r) => [r.key, r.value as Record<string, string | null>]));
  const org = v.organisation ?? {}; const br = v.branding ?? {};
  let logo: Branding['logo'] = null;
  if (org.logo_path) {
    const { data: blob } = await admin.storage.from('branding').download(org.logo_path);
    if (blob && /image\/(png|jpeg)/.test(blob.type || (org.logo_path.endsWith('.png') ? 'image/png' : 'image/jpeg'))) {
      logo = { data: new Uint8Array(await blob.arrayBuffer()), format: org.logo_path.toLowerCase().endsWith('.png') ? 'PNG' : 'JPEG' };
    }
  }
  return {
    orgName: org.name ?? 'RefundPro', legalName: org.legal_name ?? '', address: org.address ?? '',
    primary: br.primary ?? '#0B1F3A', secondary: br.secondary ?? '#059669',
    header: br.report_header ?? null, footer: br.report_footer ?? null, logo,
  };
}

/** Build a report for the signed-in user and record it in the reports register. */
export async function generateReport(s: SessionContext, key: string, params: URLSearchParams, format: ReportFormat | 'preview'): Promise<ReportData> {
  const t = await loadTemplate(key);
  if (format !== 'preview' && s.isStaff && !s.can('export') && !s.can('download')) throw new ReportError('Not authorised: export permission required.', 403);
  const supabase = await createClient();
  const names = await profileNames();
  const report = await buildReport(t, { s, supabase, params, names });
  if (format !== 'preview') {
    const clean = Object.fromEntries([...params.entries()].filter(([k]) => !['format', 'template'].includes(k)));
    const { data, error } = await supabase.from('reports').insert({
      template_key: key, title: report.title, params: clean, format, is_confidential: report.confidential, row_count: countRows(report),
    }).select('reference').single();
    if (error) throw new ReportError(`Could not register the report: ${error.message}`, 403);
    report.reference = data.reference;
  }
  return report;
}
