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

export type SiteStatusBadgeTone = 'info' | 'accent' | 'neutral';

export interface SiteStatusStyle {
  colorToken: 'brand' | 'accent' | 'neutral';
  badgeTone: SiteStatusBadgeTone;
  containerClass: string;
  textClass: string;
  dotClass: string;
}

/**
 * Centralized visual token mapping for canonical project statuses.
 * - In Progress: Primary teal (`brand`, #0F5D71)
 * - Completed: Secondary brand gold (`accent`, #CB863F)
 * - On Hold: Muted slate gray (`neutral`, #84939D)
 */
export const SITE_STATUS_STYLES: Record<CanonicalSiteStatus, SiteStatusStyle> = {
  'In Progress': {
    colorToken: 'brand',
    badgeTone: 'info',
    containerClass: 'border-brand bg-brand-bg',
    textClass: 'text-brand font-bold',
    dotClass: 'bg-brand',
  },
  Completed: {
    colorToken: 'accent',
    badgeTone: 'accent',
    containerClass: 'border-accent bg-accent-bg',
    textClass: 'text-accent-ink font-bold',
    dotClass: 'bg-accent',
  },
  'On Hold': {
    colorToken: 'neutral',
    badgeTone: 'neutral',
    containerClass: 'border-neutral bg-neutral-bg',
    textClass: 'text-neutral-ink font-bold',
    dotClass: 'bg-neutral',
  },
};

export function getSiteStatusStyle(raw?: string | null): SiteStatusStyle {
  return SITE_STATUS_STYLES[normalizeSiteStatus(raw)];
}

export function getSiteStatusColor(
  raw: string | null | undefined,
  theme: { brand: string; accent: string; neutral: string },
): string {
  const { colorToken } = getSiteStatusStyle(raw);
  return theme[colorToken];
}
