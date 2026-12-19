import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { AppButton } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { PdfReportPreview } from '@/components/reports/PdfReportPreview';
import { SpreadsheetReportPreview } from '@/components/reports/SpreadsheetReportPreview';
import { IconSizes } from '@/constants/theme';
import { parseAppError } from '@/lib/errorHandler';
import {
  PDF_MIME_TYPE,
  PDF_UTI,
  XLSX_MIME_TYPE,
  XLSX_UTI,
  exportHtmlAsPdf,
  generateLocalPdfFile,
  generateLocalXlsxFile,
  saveGeneratedFileToDevice,
} from '@/lib/exportUtils';
import {
  cleanupReportSnapshot,
  getReportSnapshot,
  getSnapshotTempFileUri,
  setSnapshotTempFileUri,
} from '@/lib/reportPreviewStore';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

export default function ReportPreviewScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const snapshotId = typeof id === 'string' ? id : '';
  const snapshot = useMemo(() => getReportSnapshot(snapshotId), [snapshotId]);

  const [pdfUri, setPdfUri] = useState<string | null>(() =>
    snapshot?.format === 'pdf' ? getSnapshotTempFileUri(snapshotId) : null,
  );
  const [generatingPreview, setGeneratingPreview] = useState(
    () => snapshot?.format === 'pdf' && !getSnapshotTempFileUri(snapshotId),
  );
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (snapshotId) {
        void cleanupReportSnapshot(snapshotId);
      }
    };
  }, [snapshotId]);

  const handleRetryPreview = useCallback(() => {
    setGenerationError(null);
    setGeneratingPreview(true);
    setRetryToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!snapshot || snapshot.format !== 'pdf') return;
    const existingUri = getSnapshotTempFileUri(snapshot.id);
    if (existingUri) return;

    let cancelled = false;
    void generateLocalPdfFile(snapshot.pdfHtml, snapshot.filenameBase)
      .then((uri) => {
        if (cancelled || !mountedRef.current) return;
        if (uri) {
          setSnapshotTempFileUri(snapshot.id, uri);
        }
        setPdfUri(uri || 'web://pdf-preview');
        setGenerationError(null);
      })
      .catch((err) => {
        if (cancelled || !mountedRef.current) return;
        setGenerationError(
          parseAppError(err, 'Could not generate PDF preview.').message,
        );
      })
      .finally(() => {
        if (!cancelled && mountedRef.current) {
          setGeneratingPreview(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [snapshot, retryToken]);

  const handleCancel = useCallback(() => {
    if (savingRef.current) return;
    if (snapshotId) {
      void cleanupReportSnapshot(snapshotId);
    }
    router.back();
  }, [snapshotId]);

  const handleDownload = useCallback(async () => {
    if (!snapshot || savingRef.current || saving) return;
    savingRef.current = true;
    setSaving(true);
    try {
      if (snapshot.format === 'pdf') {
        const filename = `${snapshot.filenameBase}.pdf`;
        if (Platform.OS === 'web') {
          await exportHtmlAsPdf(snapshot.pdfHtml, snapshot.filenameBase);
          toast.success('PDF Ready', `${filename} sent to print/save.`);
          await cleanupReportSnapshot(snapshot.id);
          router.back();
          return;
        }

        let targetUri = pdfUri || getSnapshotTempFileUri(snapshot.id);
        if (!targetUri) {
          targetUri = await generateLocalPdfFile(snapshot.pdfHtml, snapshot.filenameBase);
          setSnapshotTempFileUri(snapshot.id, targetUri);
          if (mountedRef.current) setPdfUri(targetUri);
        }

        const result = await saveGeneratedFileToDevice({
          uri: targetUri,
          filename,
          mimeType: PDF_MIME_TYPE,
          uti: PDF_UTI,
        });

        if (result.status === 'cancelled') {
          return;
        }

        toast.success('PDF Downloaded', `${filename} saved to Downloads.`);
        await cleanupReportSnapshot(snapshot.id);
        router.back();
        return;
      }

      // Excel (.xlsx) download
      const filename = `${snapshot.filenameBase}.xlsx`;
      if (Platform.OS === 'web') {
        const { buildXlsxBlob } = await import('@/lib/xlsxGenerator');
        const webBlob = await buildXlsxBlob(snapshot);
        await saveGeneratedFileToDevice({
          webBlob,
          filename,
          mimeType: XLSX_MIME_TYPE,
          uti: XLSX_UTI,
        });
        toast.success('Excel Saved', `${filename} downloaded.`);
        await cleanupReportSnapshot(snapshot.id);
        router.back();
        return;
      }

      let targetUri = getSnapshotTempFileUri(snapshot.id);
      if (!targetUri) {
        const { buildXlsxArrayBuffer } = await import('@/lib/xlsxGenerator');
        const buffer = await buildXlsxArrayBuffer(snapshot);
        targetUri = await generateLocalXlsxFile(buffer, snapshot.filenameBase);
        setSnapshotTempFileUri(snapshot.id, targetUri);
      }

      const result = await saveGeneratedFileToDevice({
        uri: targetUri,
        filename,
        mimeType: XLSX_MIME_TYPE,
        uti: XLSX_UTI,
      });

      if (result.status === 'cancelled') {
        return;
      }

      toast.success('Excel Downloaded', `${filename} saved to Downloads.`);
      await cleanupReportSnapshot(snapshot.id);
      router.back();
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          'Download Failed',
          parseAppError(err, 'Could not save report file.').message,
        );
      }
    } finally {
      savingRef.current = false;
      if (mountedRef.current) {
        setSaving(false);
      }
    }
  }, [snapshot, saving, pdfUri]);

  if (!snapshot) {
    return (
      <ScreenWrapper withBottomInset>
        <ScreenHeader
          title="Report Preview"
          showBack
          onBack={() => router.back()}
        />
        <View className="flex-1 justify-center px-screen-x">
          <ErrorState
            title="Report Unavailable"
            message="This report preview has expired or could not be loaded. Please go back and export again."
            onRetry={() => router.back()}
            retryLabel="Go Back"
          />
        </View>
      </ScreenWrapper>
    );
  }

  const entryLabel = `${snapshot.recordCount} ${snapshot.recordCount === 1 ? 'entry' : 'entries'}`;
  const headerSubtitle = [snapshot.siteName || snapshot.reportName, entryLabel]
    .filter(Boolean)
    .join(' · ');
  const isPdf = snapshot.format === 'pdf';
  const metadataItems = [
    snapshot.siteName ? snapshot.reportName : null,
    ...snapshot.appliedFilters,
  ].filter((item): item is string => Boolean(item && item.trim()));
  const metadataText = metadataItems.join(' · ');
  const downloadDisabled =
    saving || (isPdf && (generatingPreview || Boolean(generationError) || !pdfUri));

  return (
    <ScreenWrapper withBottomInset={false}>
      <ScreenHeader
        title={isPdf ? 'PDF Preview' : 'Excel Preview'}
        subtitle={headerSubtitle}
        showBack
        onBack={handleCancel}
        actionButton={
          <View
            className={cn(
              'w-9 h-9 rounded-md border items-center justify-center',
              isPdf
                ? 'bg-error-bg border-error/20'
                : 'bg-success-bg border-success/20',
            )}
          >
            <AppIcon
              name={isPdf ? 'exportPdf' : 'exportExcel'}
              size={IconSizes.md}
              tone={isPdf ? 'error' : 'success'}
            />
          </View>
        }
      />

      {/* Compact Report Metadata Row */}
      {metadataText ? (
        <View className="bg-surface border-b border-border px-screen-x py-xs">
          <Text
            numberOfLines={1}
            className="text-micro font-medium text-foreground-secondary"
          >
            {metadataText}
          </Text>
        </View>
      ) : null}

      {/* Main Preview Body */}
      <View className="flex-1">
        {isPdf ? (
          <PdfReportPreview
            pdfUri={pdfUri}
            pdfHtml={snapshot.pdfHtml}
            loading={generatingPreview}
            error={generationError}
            onRetry={handleRetryPreview}
          />
        ) : (
          <SpreadsheetReportPreview spreadsheet={snapshot.spreadsheet} />
        )}
      </View>

      {/* Fixed Bottom Action Bar */}
      <BottomActionBar>
        <AppButton
          title="Cancel"
          variant="outline"
          disabled={saving}
          onPress={handleCancel}
          icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
          className="flex-1"
        />
        <AppButton
          title={isPdf ? 'Download PDF' : 'Download Excel'}
          variant="primary"
          loading={saving}
          loadingText="Saving..."
          disabled={downloadDisabled}
          onPress={() => void handleDownload()}
          icon={
            <AppIcon
              name={isPdf ? 'exportPdf' : 'exportExcel'}
              size={IconSizes.sm}
              tone="onPrimary"
            />
          }
          className="flex-1"
        />
      </BottomActionBar>
    </ScreenWrapper>
  );
}
