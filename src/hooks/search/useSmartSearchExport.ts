import { useRef, useState } from 'react';
import { router } from 'expo-router';
import { fetchAllReportsForExport } from '@/services/reports';
import { safePush } from '@/lib/navigationHistory';
import { createSmartSearchReportSnapshot, type ReportFormat } from '@/lib/reportExport';
import type { ReportDateRange } from '@/lib/reportsCalculations';
import { registerReportSnapshot } from '@/lib/reportPreviewStore';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import type { SiteItem } from '@/types/dashboard';

interface UseSmartSearchExportParams {
  userId: string | null | undefined;
  sites: SiteItem[];
  selectedSiteId: string;
  selectedSiteLabel: string;
  activeSiteIds: Set<string>;
  dateRange: ReportDateRange;
  debouncedQuery: string;
  matchingCount: number;
  mountedRef: { current: boolean };
}

export function useSmartSearchExport({
  userId,
  sites,
  selectedSiteId,
  selectedSiteLabel,
  activeSiteIds,
  dateRange,
  debouncedQuery,
  matchingCount,
  mountedRef,
}: UseSmartSearchExportParams) {
  const exportingRef = useRef(false);
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [exporting, setExporting] = useState(false);

  const handleExport = async (format: ReportFormat) => {
    if (exportingRef.current || exporting || matchingCount === 0) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      const scopedSiteId = selectedSiteId !== 'all' ? selectedSiteId : undefined;
      const fullResult = await fetchAllReportsForExport({
        userId: userId ?? undefined,
        sites,
        siteId: scopedSiteId,
        activeSiteIds,
        dateRange,
        searchQuery: debouncedQuery,
      });
      const snapshot = createSmartSearchReportSnapshot({
        format,
        result: fullResult,
        meta: {
          searchQuery: debouncedQuery,
          siteLabel: selectedSiteLabel,
          dateRange,
        },
      });
      const snapshotId = registerReportSnapshot(snapshot);
      if (mountedRef.current) {
        setExportModalVisible(false);
      }
      safePush(router, {
        pathname: '/reports/preview',
        params: { id: snapshotId },
      });
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          'Preview Failed',
          parseAppError(err, 'Could not prepare report preview.').message,
          undefined,
          `reports-export-err:${Date.now()}`,
        );
      }
    } finally {
      exportingRef.current = false;
      if (mountedRef.current) {
        setExporting(false);
      }
    }
  };

  return {
    exportModalVisible,
    setExportModalVisible,
    exporting,
    handleExport,
  };
}
