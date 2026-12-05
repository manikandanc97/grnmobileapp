import { Platform, Share } from 'react-native';

export function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const FORMULA_DANGEROUS_START_RE = /^[\s\u0000-\u001F\u007F]*[=+\-@]|^[\t\r\n]/;
const UNSAFE_CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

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

export async function exportHtmlAsPdf(html: string, title: string): Promise<void> {
  let Print: typeof import('expo-print');
  let Sharing: typeof import('expo-sharing');
  try {
    Print = await import('expo-print');
    Sharing = await import('expo-sharing');
  } catch {
    throw new Error(
      'PDF export requires rebuilding the Android/iOS development build with expo-print.'
    );
  }

  if (Platform.OS === 'web') {
    await Print.printAsync({ html });
    return;
  }

  const { uri } = await Print.printToFileAsync({ html });
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      dialogTitle: title,
      UTI: 'com.adobe.pdf',
    });
  } else {
    await Print.printAsync({ html });
  }
}

export async function exportRowsAsCsv(
  headers: string[],
  rows: (string | number | null | undefined)[][],
  filenameBase: string
): Promise<void> {
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  const csvContent = '\uFEFF' + csvLines.join('\r\n');
  const safeName = filenameBase.replace(/[^a-zA-Z0-9_-]/g, '_') + '.csv';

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

  try {
    const [{ Paths, File }, Sharing] = await Promise.all([
      import('expo-file-system'),
      import('expo-sharing'),
    ]);
    const file = new File(Paths.cache, safeName);
    file.write(csvContent);
    const canShare = await Sharing.isAvailableAsync();
    if (canShare) {
      await Sharing.shareAsync(file.uri, {
        mimeType: 'text/csv',
        dialogTitle: safeName,
        UTI: 'public.comma-separated-values-text',
      });
      return;
    }
  } catch {
    // Fallback to native Share sheet if expo-file-system / expo-sharing native modules are unavailable
  }

  await Share.share({
    title: safeName,
    message: csvLines.join('\n'),
  });
}
