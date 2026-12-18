import { formatReportDateLabel } from '@/lib/exportUtils';
import { formatCurrency, roundCurrency } from '@/lib/finance';

export const MAX_PDF_EXPORT_ROWS = 5_000;

export type ReportFormat = 'pdf' | 'xlsx';
export type ReportSourceType =
  | 'site_accounts'
  | 'weekly_salary'
  | 'reports'
  | 'supplier_accounts';

export function assertExportRowLimit(format: ReportFormat, recordCount: number): void {
  if (format === 'pdf' && recordCount > MAX_PDF_EXPORT_ROWS) {
    throw new Error(
      `PDF export supports up to ${MAX_PDF_EXPORT_ROWS.toLocaleString()} records (${recordCount.toLocaleString()} matched). Please narrow your date range or filters, or export as Excel (.xlsx).`,
    );
  }
}

export type SpreadsheetCellKind = 'text' | 'date' | 'number' | 'currency';

export interface SpreadsheetColumn {
  key: string;
  label: string;
  width: number;
  align?: 'left' | 'right' | 'center';
  kind?: SpreadsheetCellKind;
}

export interface SpreadsheetCellValue {
  raw: string | number | null;
  display: string;
  kind?: SpreadsheetCellKind;
  tone?: 'default' | 'brand' | 'success' | 'warning' | 'error';
}

export interface SpreadsheetSummaryItem {
  label: string;
  value: string;
  tone?: 'default' | 'brand' | 'success' | 'warning' | 'error';
}

export interface SpreadsheetData {
  sheetName: string;
  columns: SpreadsheetColumn[];
  rows: SpreadsheetCellValue[][];
  totalsRows: SpreadsheetCellValue[][];
  summaryItems: SpreadsheetSummaryItem[];
}

export interface CanonicalReportSnapshot {
  id: string;
  sourceType: ReportSourceType;
  format: ReportFormat;
  reportName: string;
  siteName: string | null;
  subtitle: string | null;
  appliedFilters: string[];
  recordCount: number;
  filenameBase: string;
  generatedAtLabel: string;
  pdfHtml: string;
  spreadsheet: SpreadsheetData;
}

let snapshotCounter = 0;

export function nextSnapshotId(sourceType: ReportSourceType): string {
  snapshotCounter += 1;
  return `${sourceType}_${Date.now()}_${snapshotCounter}`;
}

export function textCell(val: string | null | undefined, fallback = '—'): SpreadsheetCellValue {
  const trimmed = (val ?? '').trim();
  return {
    raw: trimmed,
    display: trimmed || fallback,
    kind: 'text',
  };
}

export function dateCell(val: string | null | undefined): SpreadsheetCellValue {
  const trimmed = (val ?? '').trim();
  return {
    raw: trimmed,
    display: formatReportDateLabel(trimmed),
    kind: 'date',
  };
}

export function numberCell(val: number | null | undefined): SpreadsheetCellValue {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return { raw: null, display: '—', kind: 'number' };
  }
  return {
    raw: val,
    display: String(val),
    kind: 'number',
  };
}

export function currencyCell(
  val: number | null | undefined,
  tone?: SpreadsheetCellValue['tone'],
): SpreadsheetCellValue {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return { raw: null, display: '—', kind: 'currency', tone };
  }
  const rounded = roundCurrency(val);
  return {
    raw: rounded,
    display: formatCurrency(rounded),
    kind: 'currency',
    tone,
  };
}
