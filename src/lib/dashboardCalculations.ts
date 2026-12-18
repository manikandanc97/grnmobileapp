import { fromPaise, toPaise } from '@/lib/finance';
import { normalizeSiteStatus } from '@/lib/siteStatus';
import { parseBudgetInput } from '@/services/sites';

export type DashboardPeriod = 'today' | 'week' | 'month' | 'all';

export type BudgetCoverageStatus = 'none' | 'partial' | 'complete';

export interface SiteStatusCountItem {
  status: string;
  count: number;
}

export interface LifetimeBudgetOverview {
  totalBudget: number;
  totalExpense: number;
  remainingBudget: number | null;
  utilizationPercent: number | null;
  isOverBudget: boolean;
  budgetCoverage: BudgetCoverageStatus;
  sitesWithBudgetCount: number;
  missingBudgetCount: number;
  zeroBudgetCount: number;
}

export interface SiteCostBreakdownItem {
  siteId: string;
  siteName: string;
  laborCost: number;
  materialCost: number;
  expenseCost: number;
  totalCost: number;
}

export interface DashboardMetrics {
  period: DashboardPeriod;
  activeSites: number;
  totalProjects: number;
  totalActiveLabor: number; // Headcount (today or latest)
  laborWorkerDays: number;  // Sum of worker-days in period
  laborCost: number;        // Total labour cost in period
  materialCost: number;     // Total material purchase cost in period
  thisMonthExpenses: number; // Other expenses in period
  siteBreakdown: SiteCostBreakdownItem[];
  totalBudget: number;
  totalExpense: number;
  remainingBudget: number | null;
  utilizationPercent: number | null;
  isOverBudget: boolean;
  budgetCoverage: BudgetCoverageStatus;
  sitesWithBudgetCount: number;
  missingBudgetCount: number;
  zeroBudgetCount: number;
  statusCounts: SiteStatusCountItem[];
}

export interface DashboardMetricsResult {
  data: DashboardMetrics;
  isCached: boolean;
  cachedAt: string | null;
}

function isValidCalendarDateIst(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
}

function getTodayIstString(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function normalizeBusinessDateStr(dateStr?: string | null): string | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  const exactMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (exactMatch) {
    const year = parseInt(exactMatch[1], 10);
    const month = parseInt(exactMatch[2], 10);
    const day = parseInt(exactMatch[3], 10);
    return isValidCalendarDateIst(year, month, day) ? `${exactMatch[1]}-${exactMatch[2]}-${exactMatch[3]}` : null;
  }
  const parsed = new Date(trimmed);
  if (isNaN(parsed.getTime())) {
    return null;
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(parsed);
}

export function getPeriodRange(period: DashboardPeriod): { startDate: string | null; endDate: string | null; todayStr: string } {
  const todayStr = getTodayIstString();
  const [y, m, d] = todayStr.split('-').map(Number);

  if (period === 'today') {
    return { startDate: todayStr, endDate: todayStr, todayStr };
  }
  if (period === 'week') {
    const istMiddayUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    const dayOfWeek = istMiddayUtc.getUTCDay(); // 0=Sun..6=Sat
    const diffToMon = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    istMiddayUtc.setUTCDate(istMiddayUtc.getUTCDate() - diffToMon);
    const startStr = `${istMiddayUtc.getUTCFullYear()}-${String(istMiddayUtc.getUTCMonth() + 1).padStart(2, '0')}-${String(istMiddayUtc.getUTCDate()).padStart(2, '0')}`;
    return { startDate: startStr, endDate: todayStr, todayStr };
  }
  if (period === 'month') {
    return { startDate: `${y}-${String(m).padStart(2, '0')}-01`, endDate: todayStr, todayStr };
  }
  return { startDate: null, endDate: null, todayStr };
}

const STATUS_DISPLAY_ORDER: Record<string, number> = {
  'In Progress': 1,
  Completed: 2,
  'On Hold': 3,
};

function resolveNumericBudget(raw: number | string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? fromPaise(toPaise(raw)) : null;
  }
  if (typeof raw === 'string') {
    return parseBudgetInput(raw);
  }
  return null;
}

export function computeLifetimeBudgetOverview(
  sites: readonly { budget?: number | string | null; deleted_at?: string | null }[],
  totalExpense: number,
): LifetimeBudgetOverview {
  const accessibleSites = sites.filter((s) => !s.deleted_at);
  let totalBudgetPaise = 0;
  let sitesWithBudgetCount = 0;
  let missingBudgetCount = 0;
  let zeroBudgetCount = 0;

  for (const site of accessibleSites) {
    const budget = resolveNumericBudget(site.budget);
    if (budget === null) {
      missingBudgetCount += 1;
      continue;
    }
    if (budget === 0) {
      zeroBudgetCount += 1;
      continue;
    }
    sitesWithBudgetCount += 1;
    totalBudgetPaise += toPaise(budget);
  }

  const totalBudget = fromPaise(totalBudgetPaise);
  const expensePaise = toPaise(totalExpense);
  const resolvedExpense = fromPaise(expensePaise);

  let budgetCoverage: BudgetCoverageStatus = 'none';
  if (accessibleSites.length > 0 && sitesWithBudgetCount === accessibleSites.length) {
    budgetCoverage = 'complete';
  } else if (sitesWithBudgetCount > 0) {
    budgetCoverage = 'partial';
  }

  // Compute remaining balance whenever combined project budget is positive (even if some sites are unbudgeted)
  const remainingBudget =
    totalBudgetPaise > 0
      ? fromPaise(totalBudgetPaise - expensePaise)
      : null;
  const utilizationPercent =
    totalBudget > 0
      ? Math.round(((resolvedExpense / totalBudget) * 100) * 10) / 10
      : null;
  const isOverBudget = totalBudget > 0 && resolvedExpense > totalBudget;

  return {
    totalBudget,
    totalExpense: resolvedExpense,
    remainingBudget,
    utilizationPercent,
    isOverBudget,
    budgetCoverage,
    sitesWithBudgetCount,
    missingBudgetCount,
    zeroBudgetCount,
  };
}

export function computeSiteStatusCounts(
  sites: readonly { status?: string | null; deleted_at?: string | null }[],
): SiteStatusCountItem[] {
  const counts = new Map<string, number>();
  for (const site of sites) {
    if (site.deleted_at) continue;
    const status = normalizeSiteStatus(site.status);
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([status, count]) => ({ status, count }))
    .sort((a, b) => {
      const orderA = STATUS_DISPLAY_ORDER[a.status] ?? 99;
      const orderB = STATUS_DISPLAY_ORDER[b.status] ?? 99;
      if (orderA !== orderB) return orderA - orderB;
      if (b.count !== a.count) return b.count - a.count;
      return a.status.localeCompare(b.status);
    });
}
