import { Platform } from 'react-native';

export function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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
