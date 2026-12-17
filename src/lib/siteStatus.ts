export const SITE_STATUS_OPTIONS = ['In Progress', 'Completed', 'On Hold'] as const;

export type CanonicalSiteStatus = (typeof SITE_STATUS_OPTIONS)[number];

export const IN_PROGRESS_DB_STATUSES = [
  'In Progress',
  'On Track',
  'Finishing',
  'Delayed',
] as const;

/**
 * Maps legacy and canonical site status values into the 3 supported statuses:
 * 'In Progress' | 'Completed' | 'On Hold'.
 * Never auto-classifies 'Delayed' as 'On Hold'.
 */
export function normalizeSiteStatus(raw?: string | null): CanonicalSiteStatus {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (trimmed === 'Completed') return 'Completed';
  if (trimmed === 'On Hold') return 'On Hold';
  return 'In Progress';
}

export function isSiteInProgress(raw?: string | null): boolean {
  return normalizeSiteStatus(raw) === 'In Progress';
}
