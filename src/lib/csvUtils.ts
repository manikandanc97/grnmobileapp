const FORMULA_DANGEROUS_START_RE = /^[\s\u0000-\u001F\u007F]*[=+\-@]|^[\t\r\n]/;
const UNSAFE_CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function sanitizeExportFilenameBase(raw: string, fallback = 'GRN_Export'): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return cleaned || fallback;
}

export function escapeCsvCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) {
    return '';
  }
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : '';
  }

  let s = String(val).replace(UNSAFE_CONTROL_CHARS_RE, '');
  if (FORMULA_DANGEROUS_START_RE.test(s)) {
    s = `'${s}`;
  }

  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildCsvContent(
  headers: string[],
  rows: (string | number | null | undefined)[][],
): string {
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  return '\uFEFF' + csvLines.join('\r\n');
}
