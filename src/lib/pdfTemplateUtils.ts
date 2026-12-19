import { BrandColors } from '@/constants/tokens';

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

  const normalizedSubtitle = reportTitle.trim().replace(/^GRN\s+/i, '') || 'Reports';

  const logoHtml = logoSrc
    ? `<img class="logo" src="${escapeHtml(logoSrc)}" alt="GRN Construction" />`
    : '';

  return `<div class="header">
      <div class="brand-row">
        ${logoHtml}
        <div>
          <div class="brand-name"><span class="brand-primary">GRN</span> <span class="brand-secondary">Construction</span></div>
          <div class="report-subtitle">${escapeHtml(normalizedSubtitle)}</div>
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
  pageBg: BrandColors.surface,
  surfaceTeal: BrandColors.primaryBg,
  rowStripeTeal: '#F4F8F9',
  primary: BrandColors.primary,
  onPrimary: '#FFFFFF',
  headingDarkTeal: BrandColors.text,
  textSecondary: BrandColors.textSecondary,
  brandGold: BrandColors.accent,
  border: BrandColors.border,
  borderStrong: BrandColors.borderStrong,
  amountIn: BrandColors.success,
  amountOut: BrandColors.error,
} as const;

/**
 * Shared A4 print stylesheet for all GRN PDF reports.
 */
export function getSharedReportPdfStyles(): string {
  const t = REPORT_PDF_THEME;
  return `
      @page {
        size: A4;
        margin: 14mm 13mm 16mm 13mm;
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
        width: 100%;
        max-width: 100%;
        background: ${t.pageBg};
      }
      body {
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
        color: ${t.headingDarkTeal};
        margin: 0;
        padding: 0 2px;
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
        color: ${t.primary};
        margin: 0;
        letter-spacing: -0.2px;
      }
      .brand-primary {
        color: ${t.primary};
      }
      .brand-secondary {
        color: ${t.brandGold};
      }
      .report-subtitle {
        font-size: 11px;
        color: ${t.primary};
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
        max-width: 100%;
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
        padding: 5px 5px;
        font-weight: 600;
        font-size: 9px;
        border: 1px solid ${t.primary};
        white-space: nowrap;
      }
      th.num, td.num {
        text-align: right;
      }
      td {
        border: 1px solid ${t.border};
        padding: 5px 5px;
        vertical-align: top;
        background: ${t.pageBg};
        overflow-wrap: anywhere;
        word-break: break-word;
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
