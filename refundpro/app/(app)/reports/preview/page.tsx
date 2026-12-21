import Link from 'next/link';
import { requireSession } from '@/lib/auth';
import { generateReport, loadBranding } from '@/lib/reports/service';
import { ReportError } from '@/lib/reports/build';
import { ReportView } from '@/components/report-view';
import { Alert, PageHeader } from '@/components/ui';
import { ReportToolbar } from './toolbar';

export const metadata = { title: 'Report preview' };

export default async function ReportPreviewPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession({ staff: true });
  const sp = await searchParams;
  const params = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== 'format') as [string, string][]);
  const query = params.toString();
  let content;
  try {
    const [report, branding] = await Promise.all([generateReport(s, sp.template ?? '', params, 'preview'), loadBranding()]);
    content = (
      <>
        <PageHeader title={report.title} description="Preview — exactly the figures that will be exported. Each export is given a reference and recorded." back={{ href: '/reports', label: 'Reports' }}
          actions={<ReportToolbar query={query} canExport={s.can('export') || s.can('download')} />} />
        <ReportView r={report} b={branding} />
      </>
    );
  } catch (e) {
    const msg = e instanceof ReportError || e instanceof Error ? e.message : 'The report could not be generated.';
    content = (<><PageHeader title="Report preview" back={{ href: '/reports', label: 'Reports' }} /><Alert tone="danger">{msg}</Alert><p className="mt-3"><Link className="link" href="/reports">Back to the Reports Centre</Link></p></>);
  }
  return <div>{content}</div>;
}
