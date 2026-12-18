import { Platform } from 'react-native';

export function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const REPORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * Formats ISO / YYYY-MM-DD date strings into a readable `dd MMM yyyy` label
 * without timezone drift. Falls back to the trimmed input or `—`.
 */
export function formatReportDateLabel(rawDate: string | null | undefined): string {
  const trimmed = (rawDate ?? '').trim();
  if (!trimmed) return '—';
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/.exec(trimmed);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const monthIdx = Number(ymdMatch[2]) - 1;
    const day = Number(ymdMatch[3]);
    if (
      monthIdx >= 0 &&
      monthIdx < REPORT_MONTH_NAMES.length &&
      day >= 1 &&
      day <= 31
    ) {
      return `${String(day).padStart(2, '0')} ${REPORT_MONTH_NAMES[monthIdx]} ${year}`;
    }
  }
  return trimmed;
}

/**
 * Formats a timestamp as `dd MMM yyyy, hh:mm am/pm` without external date library dependencies.
 */
export function formatPdfGeneratedAtLabel(date: Date = new Date()): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = REPORT_MONTH_NAMES[date.getMonth()] ?? 'Jan';
  const year = date.getFullYear();
  const hours24 = date.getHours();
  const hours12 = hours24 % 12 || 12;
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const period = hours24 >= 12 ? 'PM' : 'AM';
  return `${day} ${month} ${year}, ${String(hours12).padStart(2, '0')}:${minutes} ${period}`;
}

export interface SharedReportPdfHeaderOptions {
  reportTitle: string;
  logoSrc: string;
  generatedAtLabel?: string;
  recordCount?: number;
  recordLabel?: string;
  extraMetaLines?: string[];
}

/**
 * Common branded PDF header shared across all GRN Construction PDF exports and previews.
 * Renders the embedded GRN logo on the top-left, "GRN Construction" + report title beside it,
 * and generated date + record count aligned on the right above a primary teal divider.
 */
export function buildSharedReportPdfHeaderHtml(options: SharedReportPdfHeaderOptions): string {
  const {
    reportTitle,
    logoSrc,
    generatedAtLabel,
    recordCount,
    recordLabel = 'Entries',
    extraMetaLines = [],
  } = options;

  const resolvedGeneratedAt = (generatedAtLabel ?? '').trim() || formatPdfGeneratedAtLabel();
  const rightLines: string[] = [
    `<div>Generated: ${escapeHtml(resolvedGeneratedAt)}</div>`,
  ];

  if (typeof recordCount === 'number' && Number.isFinite(recordCount)) {
    rightLines.push(`<div>${escapeHtml(recordLabel)}: ${escapeHtml(String(recordCount))}</div>`);
  }

  for (const line of extraMetaLines) {
    if (line && line.trim()) {
      rightLines.push(`<div>${escapeHtml(line.trim())}</div>`);
    }
  }

  const logoHtml = logoSrc
    ? `<img class="logo" src="${escapeHtml(logoSrc)}" alt="GRN Construction" />`
    : '';

  return `<div class="header">
      <div class="brand-row">
        ${logoHtml}
        <div>
          <div class="brand-name">GRN Construction</div>
          <div class="report-subtitle">${escapeHtml(reportTitle)}</div>
        </div>
      </div>
      <div class="meta-right">
        ${rightLines.join('\n        ')}
      </div>
    </div>`;
}

/**
 * Centralized PDF report color tokens aligned with `BrandColors` in `src/constants/tokens.ts`.
 * Keeps all generated PDFs pure white on the page with subtle light teal surfaces,
 * primary teal table headers, dark teal headings, gold branding accent, and green/red amount text.
 */
export const REPORT_PDF_THEME = {
  pageBg: '#FFFFFF',
  surfaceTeal: '#E7F0F2',
  rowStripeTeal: '#F4F8F9',
  primary: '#0F5D71',
  onPrimary: '#FFFFFF',
  headingDarkTeal: '#173C43',
  textSecondary: '#607376',
  brandGold: '#CB863F',
  border: '#DFE7E3',
  borderStrong: '#BBCDC8',
  amountIn: '#247252',
  amountOut: '#B8413D',
} as const;

/**
 * Shared A4 print stylesheet for all GRN PDF reports.
 */
export function getSharedReportPdfStyles(): string {
  const t = REPORT_PDF_THEME;
  return `
      @page {
        size: A4;
        margin: 14mm 12mm 16mm 12mm;
        @bottom-left {
          content: "GRN Construction";
          font-size: 8.5px;
          color: ${t.textSecondary};
        }
        @bottom-right {
          content: "Page " counter(page) " of " counter(pages);
          font-size: 8.5px;
          color: ${t.textSecondary};
        }
      }
      * { box-sizing: border-box; }
      html, body {
        background: ${t.pageBg};
      }
      body {
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
        color: ${t.headingDarkTeal};
        margin: 0;
        padding: 0;
        background: ${t.pageBg};
        font-size: 10.5px;
        line-height: 1.38;
      }
      .header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        background: ${t.pageBg};
        border-bottom: 1.5px solid ${t.primary};
        padding-bottom: 10px;
        margin-bottom: 10px;
        page-break-after: avoid;
        break-after: avoid;
      }
      .brand-row {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
        flex: 1;
      }
      .logo {
        width: 36px;
        height: 36px;
        border-radius: 6px;
        object-fit: contain;
        flex-shrink: 0;
        display: block;
      }
      .brand-name {
        font-size: 16px;
        font-weight: 800;
        color: ${t.headingDarkTeal};
        margin: 0;
        letter-spacing: -0.2px;
      }
      .report-subtitle {
        font-size: 11px;
        color: ${t.brandGold};
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.6px;
        margin-top: 1px;
      }
      .meta-right {
        text-align: right;
        font-size: 10px;
        color: ${t.textSecondary};
        line-height: 1.45;
        flex-shrink: 0;
        white-space: nowrap;
      }
      .meta-box {
        background: ${t.surfaceTeal};
        border: 1px solid ${t.borderStrong};
        border-radius: 6px;
        padding: 8px 10px;
        margin-bottom: 10px;
        font-size: 10.5px;
        line-height: 1.5;
        color: ${t.headingDarkTeal};
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .meta-box strong { color: ${t.primary}; }
      .summary-grid {
        display: flex;
        gap: 8px;
        margin-bottom: 10px;
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .summary-card {
        flex: 1;
        border: 1px solid ${t.borderStrong};
        border-radius: 6px;
        padding: 7px 9px;
        background: ${t.surfaceTeal};
      }
      .summary-label {
        font-size: 9px;
        text-transform: uppercase;
        letter-spacing: 0.3px;
        color: ${t.textSecondary};
        font-weight: 600;
        margin-bottom: 2px;
      }
      .summary-value {
        font-size: 13px;
        font-weight: 700;
        color: ${t.headingDarkTeal};
      }
      .unit-section {
        margin-bottom: 10px;
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .section-title {
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        color: ${t.headingDarkTeal};
        letter-spacing: 0.4px;
        margin: 10px 0 5px;
        page-break-after: avoid;
        break-after: avoid;
      }
      .unit-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
      }
      .unit-pill {
        display: inline-block;
        background: ${t.surfaceTeal};
        border: 1px solid ${t.borderStrong};
        color: ${t.headingDarkTeal};
        border-radius: 999px;
        padding: 2px 8px;
        font-size: 10px;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 10px;
        margin-bottom: 10px;
        background: ${t.pageBg};
      }
      thead {
        display: table-header-group;
      }
      tfoot {
        display: table-footer-group;
      }
      tr {
        page-break-inside: avoid;
        break-inside: avoid;
      }
      th {
        background: ${t.primary};
        color: ${t.onPrimary};
        text-align: left;
        padding: 6px 6px;
        font-weight: 600;
        font-size: 9.5px;
        border: 1px solid ${t.primary};
        white-space: nowrap;
      }
      th.num, td.num {
        text-align: right;
      }
      td {
        border: 1px solid ${t.border};
        padding: 5px 6px;
        vertical-align: top;
        background: ${t.pageBg};
      }
      tbody tr:nth-child(even) td {
        background: ${t.rowStripeTeal};
      }
      tfoot td {
        font-weight: 700;
        background: ${t.surfaceTeal};
        color: ${t.headingDarkTeal};
        border-top: 1.5px solid ${t.borderStrong};
      }
      td.amount {
        font-weight: 700;
        white-space: nowrap;
      }
      .amt-in {
        color: ${t.amountIn};
        font-weight: 700;
      }
      .amt-out {
        color: ${t.amountOut};
        font-weight: 700;
      }
      .amt-neutral {
        color: ${t.headingDarkTeal};
        font-weight: 700;
      }
      .type-pill {
        display: inline-block;
        background: ${t.surfaceTeal};
        border: 1px solid ${t.border};
        border-radius: 4px;
        padding: 1px 5px;
        font-size: 9px;
        font-weight: 600;
        color: ${t.headingDarkTeal};
        white-space: nowrap;
      }
      .summary-box {
        background: ${t.surfaceTeal};
        padding: 10px 12px;
        border-radius: 6px;
        border: 1px solid ${t.borderStrong};
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .summary-row {
        display: flex;
        justify-content: space-between;
        margin-bottom: 4px;
        font-size: 11.5px;
        color: ${t.headingDarkTeal};
      }
      .summary-total {
        font-weight: 700;
        font-size: 13px;
        color: ${t.primary};
        border-top: 1px solid ${t.borderStrong};
        padding-top: 6px;
        margin-top: 4px;
        margin-bottom: 0;
      }
      .footer {
        margin-top: 10px;
        font-size: 9px;
        color: ${t.textSecondary};
        text-align: right;
      }
  `;
}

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

function isNativeModuleMissingError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
  return (
    msg.includes('cannot find native module') ||
    msg.includes('unavailabilityerror') ||
    msg.includes('is not available') ||
    msg.includes('exponentprint') ||
    msg.includes('expofile') ||
    msg.includes('exposharing')
  );
}

function printHtmlOnWeb(html: string, title: string): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.setAttribute('aria-hidden', 'true');
      iframe.setAttribute('data-testid', 'grn-pdf-print-frame');

      const cleanup = () => {
        setTimeout(() => {
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        }, 500);
      };

      iframe.onload = () => {
        try {
          const win = iframe.contentWindow;
          if (!win) {
            cleanup();
            reject(new Error('Could not access print frame window.'));
            return;
          }
          const prevTitle = document.title;
          document.title = title;
          win.focus();
          win.print();
          document.title = prevTitle;
          cleanup();
          resolve();
        } catch (err) {
          cleanup();
          reject(err);
        }
      };

      iframe.srcdoc = html;
      document.body.appendChild(iframe);
    } catch (err) {
      reject(err);
    }
  });
}

export async function exportHtmlAsPdf(html: string, title: string): Promise<void> {
  const safeBase = sanitizeExportFilenameBase(title, 'GRN_Report');
  const safePdfName = `${safeBase}.pdf`;

  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    await printHtmlOnWeb(html, safeBase);
    return;
  }

  let Print: typeof import('expo-print');
  let Sharing: typeof import('expo-sharing');
  try {
    Print = await import('expo-print');
    Sharing = await import('expo-sharing');
  } catch {
    throw new Error(
      'PDF export requires an updated Android/iOS build with expo-print and expo-sharing.'
    );
  }

  if (Platform.OS === 'web') {
    await Print.printAsync({ html });
    return;
  }

  let generatedUri: string;
  try {
    const result = await Print.printToFileAsync({ html });
    generatedUri = result?.uri || '';
  } catch (err) {
    if (isNativeModuleMissingError(err)) {
      throw new Error(
        'PDF export requires rebuilding the Android/iOS app with expo-print native module linked.'
      );
    }
    throw err;
  }

  if (!generatedUri) {
    throw new Error('Could not generate PDF file.');
  }

  let shareUri = generatedUri;
  let tempNamedFile: InstanceType<typeof import('expo-file-system').File> | null = null;
  try {
    const { Paths, File } = await import('expo-file-system');
    const sourceFile = new File(generatedUri);
    const targetFile = new File(Paths.cache, safePdfName);
    if (targetFile.exists) {
      targetFile.delete();
    }
    sourceFile.move(targetFile);
    shareUri = targetFile.uri;
    tempNamedFile = targetFile;
  } catch {
    // Keep original generatedUri from Print.printToFileAsync if rename/move is unsupported
  }

  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    try {
      await Sharing.shareAsync(shareUri, {
        mimeType: 'application/pdf',
        dialogTitle: safePdfName,
        UTI: 'com.adobe.pdf',
      });
    } finally {
      if (tempNamedFile && tempNamedFile.exists) {
        try {
          tempNamedFile.delete();
        } catch {
          // Non-fatal temp cleanup
        }
      }
    }
    return;
  }

  await Print.printAsync({ html });
}

const CSV_CLEANUP_DELAY_MS = 60_000;
const pendingCsvCleanups = new Map<string, ReturnType<typeof setTimeout>>();

function safeDeleteTempFile(file: { exists?: boolean; delete: () => void } | null | undefined): void {
  if (!file) return;
  try {
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Non-fatal temp cleanup
  }
}

function cancelScheduledCsvCleanup(uri: string): void {
  const existing = pendingCsvCleanups.get(uri);
  if (existing) {
    clearTimeout(existing);
    pendingCsvCleanups.delete(uri);
  }
}

function scheduleCsvCleanup(file: { uri: string; exists?: boolean; delete: () => void }): void {
  cancelScheduledCsvCleanup(file.uri);
  const timer = setTimeout(() => {
    pendingCsvCleanups.delete(file.uri);
    safeDeleteTempFile(file);
  }, CSV_CLEANUP_DELAY_MS);
  const timerHandle = timer as unknown as { unref?: () => void };
  if (typeof timerHandle.unref === 'function') {
    timerHandle.unref();
  }
  pendingCsvCleanups.set(file.uri, timer);
}

export async function exportRowsAsCsv(
  headers: string[],
  rows: (string | number | null | undefined)[][],
  filenameBase: string
): Promise<void> {
  const csvContent = buildCsvContent(headers, rows);
  const safeBase = sanitizeExportFilenameBase(filenameBase, 'GRN_Export');
  const safeName = `${safeBase}.csv`;

  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }

  let File: typeof import('expo-file-system').File;
  let Paths: typeof import('expo-file-system').Paths;
  let Sharing: typeof import('expo-sharing');
  try {
    const [fsMod, sharingMod] = await Promise.all([
      import('expo-file-system'),
      import('expo-sharing'),
    ]);
    File = fsMod.File;
    Paths = fsMod.Paths;
    Sharing = sharingMod;
  } catch {
    throw new Error(
      'CSV export requires an updated Android/iOS build with expo-file-system and expo-sharing.'
    );
  }

  const file = new File(Paths.cache, safeName);
  cancelScheduledCsvCleanup(file.uri);
  try {
    file.create({ overwrite: true });
    file.write(csvContent);
  } catch (err) {
    safeDeleteTempFile(file);
    if (isNativeModuleMissingError(err)) {
      throw new Error(
        'CSV export requires rebuilding the Android/iOS app with expo-file-system native module linked.'
      );
    }
    throw err;
  }

  if (!file.exists) {
    throw new Error('Failed to create CSV export file.');
  }

  let canShare = false;
  try {
    canShare = await Sharing.isAvailableAsync();
  } catch (err) {
    safeDeleteTempFile(file);
    throw err;
  }
  if (!canShare) {
    safeDeleteTempFile(file);
    throw new Error('File sharing is not available on this device.');
  }

  try {
    await Sharing.shareAsync(file.uri, {
      mimeType: 'text/csv',
      dialogTitle: safeName,
      UTI: 'public.comma-separated-values-text',
    });
    // Defer cleanup so Android receiving apps can finish reading the FileProvider URI
    scheduleCsvCleanup(file);
  } catch (err) {
    safeDeleteTempFile(file);
    if (isNativeModuleMissingError(err)) {
      throw new Error(
        'CSV export requires rebuilding the Android/iOS app with expo-sharing native module linked.'
      );
    }
    throw err;
  }
}

export const XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const XLSX_UTI = 'org.openxmlformats.spreadsheetml.sheet';
export const PDF_MIME_TYPE = 'application/pdf';
export const PDF_UTI = 'com.adobe.pdf';

export interface SaveReportFileOptions {
  uri?: string | null;
  webBlob?: Blob | null;
  filename: string;
  mimeType: string;
  uti: string;
}

export interface SaveReportFileResult {
  status: 'saved' | 'cancelled';
  savedUri?: string;
}

function isUserCancelledError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /cancel/i.test(msg);
}

export async function generateLocalPdfFile(
  html: string,
  filenameBase: string,
): Promise<string> {
  if (Platform.OS === 'web') {
    return '';
  }

  let Print: typeof import('expo-print');
  try {
    Print = await import('expo-print');
  } catch {
    throw new Error(
      'PDF generation requires an updated Android/iOS build with expo-print.',
    );
  }

  let generatedUri = '';
  try {
    const result = await Print.printToFileAsync({ html });
    generatedUri = result?.uri || '';
  } catch (err) {
    if (isNativeModuleMissingError(err)) {
      throw new Error(
        'PDF generation requires rebuilding the Android/iOS app with expo-print native module linked.',
      );
    }
    throw err;
  }

  if (!generatedUri) {
    throw new Error('Could not generate PDF file.');
  }

  const safePdfName = `${sanitizeExportFilenameBase(filenameBase, 'GRN_Report')}.pdf`;
  try {
    const { Paths, File } = await import('expo-file-system');
    const sourceFile = new File(generatedUri);
    const targetFile = new File(Paths.cache, safePdfName);
    if (targetFile.exists) {
      targetFile.delete();
    }
    sourceFile.move(targetFile);
    return targetFile.uri;
  } catch {
    return generatedUri;
  }
}

export async function generateLocalXlsxFile(
  arrayBuffer: ArrayBuffer,
  filenameBase: string,
): Promise<string> {
  if (Platform.OS === 'web') {
    return '';
  }

  const { Paths, File } = await import('expo-file-system');
  const safeName = `${sanitizeExportFilenameBase(filenameBase, 'GRN_Report')}.xlsx`;
  const targetFile = new File(Paths.cache, safeName);
  try {
    targetFile.create({ overwrite: true });
    targetFile.write(new Uint8Array(arrayBuffer));
    if (!targetFile.exists) {
      throw new Error('Failed to create Excel (.xlsx) file.');
    }
    return targetFile.uri;
  } catch (err) {
    safeDeleteTempFile(targetFile);
    if (isNativeModuleMissingError(err)) {
      throw new Error(
        'Excel export requires rebuilding the Android/iOS app with expo-file-system native module linked.',
      );
    }
    throw err;
  }
}

export async function saveGeneratedFileToDevice(
  options: SaveReportFileOptions,
): Promise<SaveReportFileResult> {
  const { uri, webBlob, filename, mimeType, uti } = options;

  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    if (!webBlob) {
      throw new Error('No report file data available to download.');
    }
    const url = URL.createObjectURL(webBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    return { status: 'saved' };
  }

  if (!uri) {
    throw new Error('No generated report file is available to save.');
  }

  if (Platform.OS === 'android') {
    const { Directory, File } = await import('expo-file-system');
    let pickedDir: InstanceType<typeof Directory> | null = null;
    try {
      pickedDir = await Directory.pickDirectoryAsync();
    } catch (err) {
      if (isUserCancelledError(err)) {
        return { status: 'cancelled' };
      }
      throw err;
    }

    if (!pickedDir) {
      return { status: 'cancelled' };
    }

    const sourceFile = new File(uri);
    const bytes = await sourceFile.bytes();
    const targetFile = pickedDir.createFile(filename, mimeType);
    targetFile.write(bytes);
    return { status: 'saved', savedUri: targetFile.uri };
  }

  const Sharing = await import('expo-sharing');
  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('File saving is not available on this device.');
  }
  await Sharing.shareAsync(uri, {
    mimeType,
    dialogTitle: filename,
    UTI: uti,
  });
  return { status: 'saved', savedUri: uri };
}
