import { SiteRow } from '@/types/database';
import { SiteStatusFilter } from '@/services/sites';

export function matchesSiteFilterAndSearch(
  row: SiteRow,
  statusFilter?: SiteStatusFilter,
  searchQuery?: string,
): boolean {
  if (statusFilter === 'Active' && (row.status === 'Completed' || row.status === 'On Hold')) {
    return false;
  }
  if (statusFilter && statusFilter !== 'All' && statusFilter !== 'Active' && row.status !== statusFilter) {
    return false;
  }

  const query = searchQuery?.trim().toLowerCase();
  if (!query) return true;

  return (
    row.name.toLowerCase().includes(query) ||
    row.location.toLowerCase().includes(query) ||
    (row.type ?? '').toLowerCase().includes(query) ||
    (row.status ?? '').toLowerCase().includes(query)
  );
}

export function computeMatchingSitesCount(
  rows: SiteRow[],
  statusFilter?: SiteStatusFilter,
  searchQuery?: string,
  unfilteredTotalCount?: number,
  isTruncated?: boolean,
): number {
  const isUnfiltered = (!statusFilter || statusFilter === 'All') && !searchQuery?.trim();
  if (isTruncated && isUnfiltered && typeof unfilteredTotalCount === 'number') {
    return unfilteredTotalCount;
  }
  return rows.filter((row) => matchesSiteFilterAndSearch(row, statusFilter, searchQuery)).length;
}
