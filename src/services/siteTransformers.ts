import { formatDatabaseError } from '@/lib/errorHandler';
import { formatCurrency } from '@/lib/finance';
import { Database, SiteRow } from '@/types/database';
import { SiteItem, SiteStatus, SiteType } from '@/types/dashboard';
import { normalizeSiteStatus } from '@/lib/siteStatus';
import { parseStrictDateInput } from '@/lib/dateUtils';

export type SiteInsert = Database['public']['Tables']['sites']['Insert'];
export type SiteUpdate = Database['public']['Tables']['sites']['Update'];

export interface CreateSiteParams {
  id?: string;
  name: string;
  location: string;
  type: SiteType;
  status?: SiteStatus;
  startDate?: string;
  expectedCompletion?: string;
  budget?: string;
}

/**
 * Format numeric budget into user-friendly currency string using centralized formatCurrency
 */
export function formatSiteBudget(budget: number | null): string | undefined {
  if (budget === null || budget === undefined) return undefined;
  return formatCurrency(budget);
}

/**
 * Parse input string into a standard non-negative finite numeric budget.
 * Returns null for empty input or invalid/negative/non-finite strings.
 */
export function parseBudgetInput(value: string): number | null {
  if (!value || !value.trim()) return null;
  const clean = value.replace(/[₹,\s]/g, '').toLowerCase();
  const match = clean.match(/^([+-]?\d+(?:\.\d+)?)(cr|lakh|l|k)?$/);
  if (!match) return null;
  const base = Number(match[1]);
  if (!Number.isFinite(base) || base < 0) return null;

  const suffix = match[2];
  let multiplier = 1;
  if (suffix === 'cr') multiplier = 10000000;
  else if (suffix === 'l' || suffix === 'lakh') multiplier = 100000;
  else if (suffix === 'k') multiplier = 1000;

  const result = base * multiplier;
  return Number.isFinite(result) && result >= 0 ? result : null;
}

/**
 * Parse input date string (e.g. DD/MM/YYYY or YYYY-MM-DD) into YYYY-MM-DD for PostgreSQL
 * with strict calendar & leap-year validation and Asia/Kolkata timezone normalization.
 */
export function parseDateInput(value: string): string | null {
  return parseStrictDateInput(value);
}

/**
 * Transform PostgreSQL row into UI SiteItem model
 */
export function transformSiteRow(row: SiteRow): SiteItem {
  return {
    id: row.id,
    name: row.name,
    location: row.location,
    type: (row.type as SiteType) || 'Residential',
    progress: Number(row.progress) || 0,
    status: normalizeSiteStatus(row.status),
    startDate: row.start_date ?? undefined,
    expectedCompletion: row.expected_completion ?? undefined,
    budget: row.budget !== null ? formatSiteBudget(row.budget) : undefined,
    imageUrl: (row as { image_url?: string | null }).image_url ?? undefined,
    coverImagePath: (row as { cover_image_path?: string | null }).cover_image_path ?? undefined,
  };
}

export { formatDatabaseError };

export interface SitesFetchResult {
  data: SiteRow[];
  isCached: boolean;
  cachedAt: string | null;
  isPartialCache?: boolean;
  totalCount?: number;
}

export const SITE_COLUMNS =
  'id, owner_id, name, location, type, progress, status, start_date, expected_completion, budget, cover_image_path, created_at, updated_at, deleted_at';

export interface SitesPageResult {
  items: SiteRow[];
  nextCursor: { createdAt: string; id: string } | null;
  hasMore: boolean;
  totalCount?: number;
}

export type SiteStatusFilter = 'All' | 'In Progress' | 'Completed' | 'On Hold' | (string & {});
