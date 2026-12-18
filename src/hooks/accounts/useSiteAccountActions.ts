import { useCallback } from 'react';
import {
  deleteSiteAccountEntry,
  fetchAllSiteAccountLedgerForExport,
  type SiteAccountSummary,
  type UnifiedLedgerItem,
} from '@/services/siteAccounts';
import { deleteSiteLabor, getSiteLaborByDate } from '@/services/siteLabor';
import type { SiteAccountLedgerFilters } from '@/lib/siteAccountsLedger';
import { toast } from '@/lib/toast';

interface UseSiteAccountActionsParams {
  normalizedSiteId: string;
  userId: string | null | undefined;
  summary: SiteAccountSummary | null;
  filters: SiteAccountLedgerFilters;
  runFetch: (options?: { forceRefresh?: boolean; isPullRefresh?: boolean }) => Promise<void>;
}

export function useSiteAccountActions({
  normalizedSiteId,
  userId,
  summary,
  filters,
  runFetch,
}: UseSiteAccountActionsParams) {
  const fetchExportEntries = useCallback(
    async (scope: 'all' | 'filtered') => {
      if (!normalizedSiteId) {
        return { entries: [] as UnifiedLedgerItem[], summary: summary ?? null, totalCount: 0 };
      }
      if (scope === 'filtered') {
        return fetchAllSiteAccountLedgerForExport({
          siteId: normalizedSiteId,
          userId: userId ?? undefined,
          searchQuery: filters.query,
          transactionType: filters.transactionType,
          dateRange: filters.dateRange,
          customStartDate: filters.customStartDate,
          customEndDate: filters.customEndDate,
        });
      }
      return fetchAllSiteAccountLedgerForExport({
        siteId: normalizedSiteId,
        userId: userId ?? undefined,
      });
    },
    [
      normalizedSiteId,
      userId,
      filters.query,
      filters.transactionType,
      filters.dateRange,
      filters.customStartDate,
      filters.customEndDate,
      summary,
    ],
  );

  const deleteEntry = useCallback(
    async (item: UnifiedLedgerItem) => {
      if (item.source === 'site_labor_daily') {
        const record = await getSiteLaborByDate(
          item.siteId,
          item.date,
          userId ?? undefined,
        );
        if (!record) {
          throw new Error('Original daily attendance record could not be found.');
        }
        await deleteSiteLabor(
          record.id,
          item.siteId,
          record.work_date,
          userId ?? undefined,
        );
        toast.success(
          'Attendance Deleted',
          `Removed daily labour attendance for ${item.date}.`,
        );
        await runFetch({ forceRefresh: true });
        return;
      }

      await deleteSiteAccountEntry(item, userId ?? undefined);
      toast.success('Deleted', `"${item.description}" removed from accounts.`);
      await runFetch({ forceRefresh: true });
    },
    [userId, runFetch],
  );

  return {
    fetchExportEntries,
    deleteEntry,
  };
}
