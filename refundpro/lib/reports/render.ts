import 'server-only';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { formatDateTime } from '../dates';
import { koboToDecimalString } from '../money';
import { fmtCell, rawCell, totalsRow } from './format';
import type { Branding, ReportData, TableSection } from './types';

let fonts: { regular: string; bold: string } | null = null;
function loadFonts() {
  if (!fonts) {
    const dir = path.join(process.cwd(), 'assets', 'fonts');
    fonts = {
      regular: readFileSync(path.join(dir, 'DejaVuSans.ttf')).toString('base64'),
      bold: readFileSync(path.join(dir, 'DejaVuSans-Bold.ttf')).toString('base64'),
    };
  }
  return fonts;
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [11, 31, 58];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const FONT = 'DejaVu';

export function renderPdf(r: ReportData, b: Branding): Uint8Array {
  const doc = new jsPDF({ orientation: r.orientation, unit: 'pt', format: 'a4', compress: true });
  const f = loadFonts();
  doc.addFileToVFS('DejaVuSans.ttf', f.regular); doc.addFont('DejaVuSans.ttf', FONT, 'normal');
  doc.addFileToVFS('DejaVuSans-Bold.ttf', f.bold); doc.addFont('DejaVuSans-Bold.ttf', FONT, 'bold');
  doc.setFont(FONT, 'normal');
  doc.setProperties({ title: r.title, subject: r.reference ?? r.title, author: b.orgName, creator: 'RefundPro' });

  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 36;
  const primary = hexToRgb(b.primary);
  const secondary = hexToRgb(b.secondary);

  // ---- Cover header (first page)
  doc.setFillColor(...primary); doc.rect(0, 0, W, 64, 'F');
  let x = M;
  if (b.logo) { try { doc.addImage(b.logo.data, b.logo.format, M, 12, 40, 40); x = M + 50; } catch { /* ignore bad logo */ } }
  doc.setTextColor(255, 255, 255);
  doc.setFont(FONT, 'bold'); doc.setFontSize(14); doc.text(b.orgName, x, 30);
  doc.setFont(FONT, 'normal'); doc.setFontSize(8); doc.text([b.legalName, b.address].filter(Boolean).join(' · '), x, 44);
  if (r.header ?? b.header) doc.text(String(r.header ?? b.header), W - M, 44, { align: 'right' });
  doc.setTextColor(20, 20, 20);
  doc.setFont(FONT, 'bold'); doc.setFontSize(16); doc.text(r.title, M, 94);
  doc.setFont(FONT, 'normal'); doc.setFontSize(9); doc.setTextColor(90, 90, 90);
  const meta = [
    `Reference: ${r.reference ?? '—'}`, `Generated: ${formatDateTime(r.generatedAt)} (WAT)`,
    `Reporting period: ${r.period}`, `Prepared by: ${r.preparedBy}`,
  ];
  doc.text(meta[0], M, 110); doc.text(meta[1], W / 2, 110);
  doc.text(meta[2], M, 123); doc.text(meta[3], W / 2, 123);
  if (r.subtitle) { doc.setTextColor(50, 50, 50); doc.text(doc.splitTextToSize(r.subtitle, W - 2 * M), M, 138); }
  let y = r.subtitle ? 156 : 140;
  doc.setDrawColor(...secondary); doc.setLineWidth(1.5); doc.line(M, y - 6, W - M, y - 6);

  const ensure = (need: number) => { if (y + need > H - 60) { doc.addPage(); y = 50; } };

  for (const s of r.sections) {
    if (s.heading) { ensure(40); doc.setFont(FONT, 'bold'); doc.setFontSize(11); doc.setTextColor(...primary); doc.text(s.heading, M, y + 8); y += 18; }
    doc.setFont(FONT, 'normal'); doc.setTextColor(20, 20, 20);
    if (s.type === 'text') {
      doc.setFontSize(9);
      const lines = doc.splitTextToSize(s.text, W - 2 * M) as string[];
      for (const ln of lines) { ensure(14); doc.text(ln, M, y + 8); y += 12; }
      y += 8;
    } else if (s.type === 'kv') {
      autoTable(doc, {
        startY: y, margin: { left: M, right: M, top: 50, bottom: 50 }, theme: 'plain',
        styles: { font: FONT, fontSize: 9, cellPadding: 3 },
        columnStyles: { 0: { cellWidth: (W - 2 * M) * 0.4, textColor: [90, 90, 90] }, 1: { fontStyle: 'bold' } },
        body: s.items.map(([k, v]) => [k, v]),
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
    } else {
      const tot = totalsRow(s);
      const money = new Set(s.columns.filter((c) => ['money', 'pct', 'int'].includes(c.kind ?? '')).map((c) => c.key));
      autoTable(doc, {
        startY: y, margin: { left: M, right: M, top: 50, bottom: 50 }, theme: 'grid',
        styles: { font: FONT, fontSize: s.columns.length > 10 ? 6.5 : 8, cellPadding: 3, lineColor: [225, 229, 236], lineWidth: 0.5, overflow: 'linebreak' },
        headStyles: { fillColor: primary, textColor: 255, fontStyle: 'bold', font: FONT },
        footStyles: { fillColor: [236, 253, 245], textColor: [20, 20, 20], fontStyle: 'bold', font: FONT },
        alternateRowStyles: { fillColor: [247, 249, 252] },
        head: [s.columns.map((c) => c.label)],
        body: s.rows.length ? s.rows.map((row) => s.columns.map((c) => fmtCell(row[c.key], c.kind))) : [[{ content: 'No records for this selection.', colSpan: s.columns.length }]],
        foot: tot ? [s.columns.map((c, i) => (i === 0 ? 'TOTAL' : tot[c.key] === undefined ? '' : fmtCell(tot[c.key], c.kind)))] : undefined,
        showFoot: 'lastPage',
        didParseCell: (d) => { const key = s.columns[d.column.index]?.key; if (key && money.has(key)) d.cell.styles.halign = 'right'; },
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
      if (s.note) { doc.setFontSize(8); doc.setTextColor(90, 90, 90); const ls = doc.splitTextToSize(s.note, W - 2 * M) as string[]; for (const ln of ls) { ensure(12); doc.text(ln, M, y + 6); y += 10; } }
      y += 10;
    }
  }

  // ---- Signatures
  if (r.showSignatures) {
    ensure(90);
    y += 10;
    const colW = (W - 2 * M - 40) / 3;
    const sig = [['Prepared by', r.preparedBy], ['Reviewed by', ''], ['Approved by', r.approvedBy ?? '']];
    doc.setFontSize(8.5); doc.setTextColor(40, 40, 40);
    sig.forEach(([label, name], i) => {
      const sx = M + i * (colW + 20);
      doc.setDrawColor(120, 120, 120); doc.setLineWidth(0.6); doc.line(sx, y + 40, sx + colW, y + 40);
      doc.setFont(FONT, 'bold'); doc.text(label, sx, y + 52);
      doc.setFont(FONT, 'normal'); doc.text(`Name: ${name || '______________________'}`, sx, y + 64);
      doc.text('Signature & date: ______________', sx, y + 76);
    });
  }

  // ---- Every page: watermark, footer, page numbers
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    if (r.watermark) {
      doc.saveGraphicsState();
      doc.setGState(new (doc as unknown as { GState: new (o: object) => unknown }).GState({ opacity: 0.08 }) as never);
      doc.setFont(FONT, 'bold'); doc.setFontSize(r.orientation === 'landscape' ? 72 : 60); doc.setTextColor(220, 38, 38);
      const w = doc.getTextWidth(r.watermark); const a = Math.PI / 6;
      doc.text(r.watermark, W / 2 - (w / 2) * Math.cos(a), H / 2 + (w / 2) * Math.sin(a), { angle: 30 });
      doc.restoreGraphicsState();
    }
    doc.setFont(FONT, 'normal'); doc.setFontSize(7.5); doc.setTextColor(110, 110, 110);
    doc.setDrawColor(225, 229, 236); doc.line(M, H - 34, W - M, H - 34);
    const foot = [r.footer ?? b.footer, r.confidential ? 'CONFIDENTIAL — not for onward distribution' : null, r.reference].filter(Boolean).join(' · ');
    doc.text(foot, M, H - 22);
    doc.text(`Page ${i} of ${pages}`, W - M, H - 22, { align: 'right' });
    if (i > 1) { doc.setFontSize(8); doc.text(`${b.orgName} — ${r.title}`, M, 30); }
  }
  return new Uint8Array(doc.output('arraybuffer'));
}

export async function renderXlsx(r: ReportData, b: Branding): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = b.orgName; wb.created = r.generatedAt; wb.title = r.title;
  const tables = r.sections.filter((s): s is TableSection => s.type === 'table');
  const info = wb.addWorksheet('Report');
  info.columns = [{ width: 34 }, { width: 60 }];
  const head = info.addRow([b.orgName]); head.font = { bold: true, size: 14 };
  info.addRow([r.title]).font = { bold: true, size: 12 };
  if (r.confidential) info.addRow(['CONFIDENTIAL']).font = { bold: true, color: { argb: 'FFDC2626' } };
  info.addRow(['Reference', r.reference ?? '']);
  info.addRow(['Generated', `${formatDateTime(r.generatedAt)} (WAT)`]);
  info.addRow(['Reporting period', r.period]);
  info.addRow(['Prepared by', r.preparedBy]);
  if (r.subtitle) info.addRow(['Notes', r.subtitle]);
  for (const s of r.sections) {
    if (s.type === 'kv') { info.addRow([]); if (s.heading) info.addRow([s.heading]).font = { bold: true }; for (const [k, v] of s.items) info.addRow([k, v]); }
    if (s.type === 'text') { info.addRow([]); if (s.heading) info.addRow([s.heading]).font = { bold: true }; info.addRow([s.text]); }
  }
  const used = new Set<string>();
  tables.forEach((t, i) => {
    let name = (t.heading ?? `Table ${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 28).trim() || `Table ${i + 1}`;
    while (used.has(name)) name = `${name.slice(0, 25)} ${i + 1}`;
    used.add(name);
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }], pageSetup: { orientation: r.orientation, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.columns = t.columns.map((c) => ({ header: c.label, key: c.key, width: c.kind === 'money' ? 18 : Math.min(Math.max(c.label.length + 4, 12), 42) }));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${b.primary.replace('#', '')}` } };
    for (const row of t.rows) ws.addRow(Object.fromEntries(t.columns.map((c) => [c.key, rawCell(row[c.key], c.kind)])));
    const tot = totalsRow(t);
    if (tot && t.rows.length) {
      // live SUM formulas so the sheet stays correct if edited
      const values = t.columns.map((c, ci) => {
        if (ci === 0) return 'TOTAL';
        if (tot[c.key] === undefined) return null;
        const col = ws.getColumn(ci + 1).letter;
        return { formula: `SUM(${col}2:${col}${t.rows.length + 1})`, result: rawCell(tot[c.key], c.kind) as number };
      });
      const tr = ws.addRow(values); tr.font = { bold: true };
    }
    t.columns.forEach((c, ci) => { if (c.kind === 'money') ws.getColumn(ci + 1).numFmt = '"₦"#,##0.00;[Red]-"₦"#,##0.00'; if (c.kind === 'pct') ws.getColumn(ci + 1).numFmt = '0.00"%"'; });
    if (t.note) { ws.addRow([]); ws.addRow([t.note]).font = { italic: true }; }
  });
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}

export function renderCsv(r: ReportData): string {
  const out: string[] = [];
  const meta = [['Report', r.title], ['Reference', r.reference ?? ''], ['Generated', formatDateTime(r.generatedAt)], ['Period', r.period], ['Prepared by', r.preparedBy]];
  if (r.confidential) meta.push(['Classification', 'CONFIDENTIAL']);
  out.push(Papa.unparse(meta));
  for (const s of r.sections) {
    out.push('');
    if (s.type === 'kv') { if (s.heading) out.push(Papa.unparse([[s.heading]])); out.push(Papa.unparse(s.items)); continue; }
    if (s.type === 'text') { out.push(Papa.unparse([[s.heading ?? 'Note'], [s.text]])); continue; }
    if (s.heading) out.push(Papa.unparse([[s.heading]]));
    const cell = (v: unknown, kind?: string) => (kind === 'money' ? (v === null || v === undefined ? '' : koboToDecimalString(Number(v))) : (rawCell(v as never, kind as never) ?? ''));
    const rows = s.rows.map((row) => s.columns.map((c) => cell(row[c.key], c.kind)));
    const tot = totalsRow(s);
    if (tot) rows.push(s.columns.map((c, i) => (i === 0 ? 'TOTAL' : tot[c.key] === undefined ? '' : cell(tot[c.key], c.kind))));
    // guard against CSV formula injection when opened in spreadsheet software
    const safe = rows.map((rw) => rw.map((v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) && !/^-?\d/.test(v) ? `'${v}` : v)));
    out.push(Papa.unparse({ fields: s.columns.map((c) => (c.kind === 'money' ? `${c.label} (NGN)` : c.label)), data: safe }));
  }
  return '\uFEFF' + out.join('\r\n');
}
