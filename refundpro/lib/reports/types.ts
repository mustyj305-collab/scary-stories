export type ColKind = 'text' | 'money' | 'date' | 'datetime' | 'pct' | 'int';
export interface Col { key: string; label: string; kind?: ColKind; total?: boolean }
export type Cell = string | number | null | undefined;
export type Row = Record<string, Cell>;

export interface TableSection { type: 'table'; heading?: string; columns: Col[]; rows: Row[]; totals?: boolean; note?: string }
export interface KVSection { type: 'kv'; heading?: string; items: [string, string][] }
export interface TextSection { type: 'text'; heading?: string; text: string }
export type Section = TableSection | KVSection | TextSection;

export interface Branding {
  orgName: string; legalName: string; address: string; primary: string; secondary: string;
  header: string | null; footer: string | null; logo: { data: Uint8Array; format: 'PNG' | 'JPEG' } | null;
}

export interface ReportData {
  key: string;
  title: string;
  subtitle?: string;
  period: string;
  sections: Section[];
  confidential: boolean;
  watermark: string | null;
  orientation: 'portrait' | 'landscape';
  showSignatures: boolean;
  header: string | null;
  footer: string | null;
  generatedAt: Date;
  preparedBy: string;
  approvedBy?: string | null;
  reference?: string;
}

export const FORMATS = ['pdf', 'xlsx', 'csv', 'print'] as const;
export type ReportFormat = (typeof FORMATS)[number];
