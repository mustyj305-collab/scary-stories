import { describe, expect, it } from 'vitest';
import { renderCsv, renderPdf, renderXlsx } from '@/lib/reports/render';
import { fmtCell, totalsRow } from '@/lib/reports/format';
import type { Branding, ReportData, TableSection } from '@/lib/reports/types';
import ExcelJS from 'exceljs';

const branding: Branding = { orgName: 'RefundPro Test', legalName: 'RefundPro Ltd', address: 'Lagos', primary: '#0B1F3A', secondary: '#059669', header: 'Header', footer: 'Footer', logo: null };
const table: TableSection = {
  type: 'table', heading: 'Allocations', totals: true,
  columns: [{ key: 'label', label: 'Line' }, { key: 'pct', label: '%', kind: 'pct' }, { key: 'amt', label: 'Amount', kind: 'money' }, { key: 'paid', label: 'Paid', kind: 'money' }],
  rows: [{ label: 'Client', pct: 50, amt: 5_000_000_00, paid: 1_000_000_01 }, { label: '=HYPERLINK("x")', pct: 25, amt: 2_500_000_00, paid: null }],
};
const report: ReportData = {
  key: 'company_breakdown', title: 'Company Financial Breakdown', period: '01/01/2026 – 31/01/2026', sections: [{ type: 'kv', heading: 'Summary', items: [['Received', '₦10,000,000.00']] }, table],
  confidential: true, watermark: 'CONFIDENTIAL', orientation: 'landscape', showSignatures: true, header: null, footer: null,
  generatedAt: new Date('2026-02-01T10:00:00Z'), preparedBy: 'Test Officer', reference: 'RPT-2026-0001',
};

describe('report formatting', () => {
  it('formats money in naira with two decimals', () => {
    expect(fmtCell(123456789, 'money')).toBe('₦1,234,567.89');
    expect(fmtCell(null, 'money')).toBe('—');
    expect(fmtCell('2026-03-05', 'date')).toBe('05/03/2026');
  });
  it('totals money columns exactly in kobo', () => {
    const t = totalsRow(table)!;
    expect(t.amt).toBe(7_500_000_00);
    expect(t.paid).toBe(1_000_000_01);
    expect(t.pct).toBeUndefined();
  });
});

describe('report renderers', () => {
  it('renders CSV with exact decimals, totals and formula-injection guard', () => {
    const csv = renderCsv(report);
    expect(csv).toContain('5000000.00');
    expect(csv).toContain('1000000.01');
    expect(csv).toContain('TOTAL,,7500000.00,1000000.01');
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain('CONFIDENTIAL');
  });
  it('renders a valid PDF', () => {
    const pdf = renderPdf(report, branding);
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(2000);
  });
  it('renders an Excel workbook with SUM formulas', async () => {
    const buf = await renderXlsx(report, branding);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(buf) as never);
    const ws = wb.getWorksheet('Allocations')!;
    expect(ws.getRow(1).getCell(3).value).toBe('Amount');
    expect(ws.getRow(2).getCell(3).value).toBe(5000000);
    const total = ws.getRow(4).getCell(3).value as { formula: string; result: number };
    expect(total.formula).toBe('SUM(C2:C3)');
    expect(total.result).toBe(7500000);
  });
});
