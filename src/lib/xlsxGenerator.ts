import type { Cell, Row } from 'write-excel-file/universal';
import type {
  CanonicalReportSnapshot,
  SpreadsheetCellValue,
  SpreadsheetColumn,
} from '@/lib/reportExport';

export const MAX_XLSX_EXPORT_ROWS = 15_000;

const FORMULA_DANGEROUS_START_RE = /^[\s\u0000-\u001F\u007F]*[=+\-@]|^[\t\r\n]/;

function sanitizeSheetName(raw: string): string {
  const cleaned = String(raw || 'Report')
    .replace(/[\[\]:*?/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'Report').slice(0, 31);
}

function sanitizeExcelText(raw: string): string {
  if (FORMULA_DANGEROUS_START_RE.test(raw)) {
    return `'${raw}`;
  }
  return raw;
}

function resolveExcelTextColor(tone?: SpreadsheetCellValue['tone']): string {
  switch (tone) {
    case 'success':
      return '#247252';
    case 'error':
      return '#B8413D';
    case 'brand':
      return '#0F5D71';
    case 'warning':
      return '#94601E';
    default:
      return '#173C43';
  }
}

function toExcelCell(
  cell: SpreadsheetCellValue,
  column: SpreadsheetColumn | undefined,
  options?: { isTotals?: boolean; isEvenRow?: boolean },
): Cell {
  const align = column?.align ?? (cell.kind === 'number' || cell.kind === 'currency' ? 'right' : 'left');
  const textColor = resolveExcelTextColor(cell.tone);
  const baseStyle = options?.isTotals
    ? {
        fontWeight: 'bold' as const,
        backgroundColor: '#F0F4F1',
        textColor,
      }
    : options?.isEvenRow
      ? {
          backgroundColor: '#F8F7F4',
          textColor,
        }
      : {
          textColor,
        };

  if (cell.raw === null || cell.raw === undefined || cell.raw === '') {
    return {
      value: cell.display === '—' ? '—' : '',
      type: String,
      align,
      ...baseStyle,
    };
  }

  if (typeof cell.raw === 'number' && Number.isFinite(cell.raw)) {
    if (cell.kind === 'currency') {
      return {
        value: cell.raw,
        type: Number,
        format: '₹#,##0.00',
        align: 'right',
        ...baseStyle,
      };
    }
    return {
      value: cell.raw,
      type: Number,
      format: Number.isInteger(cell.raw) ? '#,##0' : '#,##0.##',
      align: 'right',
      ...baseStyle,
    };
  }

  const stringValue =
    cell.kind === 'date' && cell.display && cell.display !== '—'
      ? cell.display
      : String(cell.raw);

  return {
    value: sanitizeExcelText(stringValue),
    type: String,
    align,
    ...baseStyle,
  };
}

export function buildXlsxSheetData(snapshot: CanonicalReportSnapshot): {
  sheetData: Row[];
  sheetName: string;
  columns: { width: number }[];
} {
  const { spreadsheet } = snapshot;
  if (spreadsheet.rows.length > MAX_XLSX_EXPORT_ROWS) {
    throw new Error(
      `Excel export supports up to ${MAX_XLSX_EXPORT_ROWS.toLocaleString()} rows in-memory (${spreadsheet.rows.length.toLocaleString()} requested). Narrow the site or date-range filter to export without truncation.`,
    );
  }
  const colCount = Math.max(spreadsheet.columns.length, 2);

  const padRow = (cells: Cell[]): Row => {
    const out = [...cells];
    while (out.length < colCount) {
      out.push(null);
    }
    return out;
  };

  const sheetData: Row[] = [];

  // Title row
  sheetData.push(
    padRow([
      {
        value: `GRN Construction — ${snapshot.reportName}`,
        type: String,
        fontWeight: 'bold',
        fontSize: 13,
        textColor: '#0F5D71',
      },
    ]),
  );

  if (snapshot.siteName) {
    sheetData.push(
      padRow([
        { value: 'Site', type: String, fontWeight: 'bold', textColor: '#607376' },
        { value: sanitizeExcelText(snapshot.siteName), type: String, textColor: '#173C43' },
      ]),
    );
  }

  if (snapshot.subtitle) {
    sheetData.push(
      padRow([
        { value: 'Scope / Period', type: String, fontWeight: 'bold', textColor: '#607376' },
        { value: sanitizeExcelText(snapshot.subtitle), type: String, textColor: '#173C43' },
      ]),
    );
  }

  if (snapshot.appliedFilters.length > 0) {
    sheetData.push(
      padRow([
        { value: 'Applied Filters', type: String, fontWeight: 'bold', textColor: '#607376' },
        {
          value: sanitizeExcelText(snapshot.appliedFilters.join(' · ')),
          type: String,
          textColor: '#173C43',
        },
      ]),
    );
  }

  sheetData.push(
    padRow([
      { value: 'Generated', type: String, fontWeight: 'bold', textColor: '#607376' },
      { value: snapshot.generatedAtLabel, type: String, textColor: '#173C43' },
    ]),
  );
  sheetData.push(
    padRow([
      { value: 'Records', type: String, fontWeight: 'bold', textColor: '#607376' },
      { value: snapshot.recordCount, type: Number, format: '#,##0', textColor: '#173C43' },
    ]),
  );

  // Blank separator row
  sheetData.push([]);

  // Table header row
  const headerRow: Row = spreadsheet.columns.map((col) => ({
    value: col.label,
    type: String,
    fontWeight: 'bold',
    backgroundColor: '#0F5D71',
    textColor: '#FFFFFF',
    align: col.align ?? 'left',
  }));
  sheetData.push(headerRow);

  // Data rows
  spreadsheet.rows.forEach((row, rowIdx) => {
    sheetData.push(
      row.map((cell, idx) =>
        toExcelCell(cell, spreadsheet.columns[idx], { isEvenRow: rowIdx % 2 === 1 }),
      ),
    );
  });

  // Totals rows
  if (spreadsheet.totalsRows.length > 0) {
    sheetData.push([]);
    for (const totalRow of spreadsheet.totalsRows) {
      sheetData.push(
        totalRow.map((cell, idx) =>
          toExcelCell(cell, spreadsheet.columns[idx], { isTotals: true }),
        ),
      );
    }
  }

  return {
    sheetData,
    sheetName: sanitizeSheetName(spreadsheet.sheetName),
    columns: spreadsheet.columns.map((col) => ({ width: Math.max(10, col.width) })),
  };
}

export async function buildXlsxArrayBuffer(
  snapshot: CanonicalReportSnapshot,
): Promise<ArrayBuffer> {
  const { default: writeXlsxFile } = await import('write-excel-file/universal');
  const { sheetData, sheetName, columns } = buildXlsxSheetData(snapshot);
  const result = writeXlsxFile(sheetData, {
    sheet: sheetName,
    columns,
  });
  return result.toArrayBuffer();
}

export async function buildXlsxBlob(
  snapshot: CanonicalReportSnapshot,
): Promise<Blob> {
  const { default: writeXlsxFile } = await import('write-excel-file/universal');
  const { sheetData, sheetName, columns } = buildXlsxSheetData(snapshot);
  const result = writeXlsxFile(sheetData, {
    sheet: sheetName,
    columns,
  });
  return result.toBlob();
}
