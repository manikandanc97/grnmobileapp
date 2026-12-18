import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { AppButton } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { IconSizes } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';

interface PdfReportPreviewProps {
  pdfUri: string | null;
  pdfHtml: string;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

const MIN_ZOOM = 1.0;
const MAX_ZOOM = 3.0;
const ZOOM_STEP = 0.25;

let NativePdfComponent: React.ComponentType<Record<string, unknown>> | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('react-native-pdf');
  NativePdfComponent = mod?.default ?? mod;
} catch {
  NativePdfComponent = null;
}

export function PdfReportPreview({
  pdfUri,
  pdfHtml,
  loading,
  error,
  onRetry,
}: PdfReportPreviewProps) {
  return (
    <PdfReportPreviewInner
      key={pdfUri ?? 'none'}
      pdfUri={pdfUri}
      pdfHtml={pdfHtml}
      loading={loading}
      error={error}
      onRetry={onRetry}
    />
  );
}

function PdfReportPreviewInner({
  pdfUri,
  pdfHtml,
  loading,
  error,
  onRetry,
}: PdfReportPreviewProps) {
  const theme = useTheme();
  const pdfRef = useRef<{ setPage: (page: number) => void } | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [scale, setScale] = useState(1.0);
  const [viewerError, setViewerError] = useState<string | null>(null);

  const handleZoomOut = useCallback(() => {
    setScale((prev) => Math.max(MIN_ZOOM, Number((prev - ZOOM_STEP).toFixed(2))));
  }, []);

  const handleZoomIn = useCallback(() => {
    setScale((prev) => Math.min(MAX_ZOOM, Number((prev + ZOOM_STEP).toFixed(2))));
  }, []);

  const handleResetZoom = useCallback(() => {
    setScale(1.0);
  }, []);

  const handlePrevPage = useCallback(() => {
    if (currentPage <= 1) return;
    const next = currentPage - 1;
    pdfRef.current?.setPage(next);
    setCurrentPage(next);
  }, [currentPage]);

  const handleNextPage = useCallback(() => {
    if (currentPage >= totalPages) return;
    const next = currentPage + 1;
    pdfRef.current?.setPage(next);
    setCurrentPage(next);
  }, [currentPage, totalPages]);

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center px-screen-x gap-md bg-background">
        <ActivityIndicator size="large" color={theme.primary} />
        <Text className="text-body font-semibold text-heading">
          Generating PDF preview...
        </Text>
        <Text variant="muted" className="text-center">
          Preparing formatted report pages locally.
        </Text>
      </View>
    );
  }

  if (error || viewerError) {
    return (
      <View className="flex-1 justify-center px-screen-x bg-background">
        <ErrorState
          title="Could not preview PDF"
          message={error || viewerError || 'Failed to render PDF preview.'}
          onRetry={onRetry}
        />
      </View>
    );
  }

  if (Platform.OS === 'web') {
    return (
      <View className="flex-1 bg-surface-muted p-sm">
        <View className="flex-1 rounded-md overflow-hidden border border-border bg-surface">
          {React.createElement('iframe', {
            srcDoc: pdfHtml,
            title: 'PDF Report Preview',
            style: { width: '100%', height: '100%', border: 'none' },
          })}
        </View>
      </View>
    );
  }

  if (!pdfUri) {
    return (
      <View className="flex-1 items-center justify-center px-screen-x bg-background">
        <AppButton
          title="Retry Preview"
          onPress={onRetry}
          variant="outline"
          icon={<AppIcon name="refresh" size={IconSizes.sm} tone="brand" />}
        />
      </View>
    );
  }

  if (!NativePdfComponent) {
    return (
      <View className="flex-1 justify-center px-screen-x bg-background">
        <ErrorState
          title="PDF Viewer Unavailable"
          message="The native PDF viewer module is not linked in this build. Rebuild the Android/iOS client to enable in-app PDF rendering."
          onRetry={onRetry}
        />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-surface-muted">
      {/* Native PDF Renderer on neutral document-viewer background */}
      <View className="flex-1 px-xs pt-xs">
        <NativePdfComponent
          ref={pdfRef}
          source={{ uri: pdfUri, cache: false }}
          scale={scale}
          minScale={MIN_ZOOM}
          maxScale={MAX_ZOOM}
          fitPolicy={0}
          spacing={16}
          enableDoubleTapZoom={true}
          showsVerticalScrollIndicator={true}
          enableAntialiasing={true}
          onLoadComplete={(pages: number) => {
            const safeTotal = Math.max(1, pages || 1);
            setTotalPages(safeTotal);
            setCurrentPage((prev) => Math.min(Math.max(1, prev), safeTotal));
          }}
          onPageChanged={(page: number, pages: number) => {
            const safeTotal = pages > 0 ? pages : totalPages;
            if (pages > 0) setTotalPages(pages);
            setCurrentPage(Math.min(safeTotal, Math.max(1, page || 1)));
          }}
          onScaleChanged={(nextScale: number) => {
            if (Number.isFinite(nextScale)) {
              setScale(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(nextScale.toFixed(2)))));
            }
          }}
          onError={(err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err || 'Failed to load PDF.');
            setViewerError(msg);
          }}
          style={[styles.pdf, { backgroundColor: theme.surfaceMuted }]}
        />
      </View>

      {/* Compact Bottom Viewer Toolbar (above Download Action Bar) */}
      <View className="flex-row items-center justify-between px-screen-x py-xs bg-surface border-t border-border">
        <View className="flex-row items-center gap-xs">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous page"
            disabled={currentPage <= 1}
            onPress={handlePrevPage}
            className={cn(
              'w-8 h-8 rounded-sm border border-border items-center justify-center bg-background',
              currentPage <= 1 && 'opacity-40',
            )}
          >
            <AppIcon name="prev" size={IconSizes.sm} tone="secondary" />
          </Pressable>
          <Text className="text-caption font-semibold text-heading tabular-nums px-xs">
            Page {currentPage} of {totalPages}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next page"
            disabled={currentPage >= totalPages}
            onPress={handleNextPage}
            className={cn(
              'w-8 h-8 rounded-sm border border-border items-center justify-center bg-background',
              currentPage >= totalPages && 'opacity-40',
            )}
          >
            <AppIcon name="next" size={IconSizes.sm} tone="secondary" />
          </Pressable>
        </View>

        <View className="flex-row items-center gap-xs">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom out"
            disabled={scale <= MIN_ZOOM}
            onPress={handleZoomOut}
            className={cn(
              'w-8 h-8 rounded-sm border border-border items-center justify-center bg-background',
              scale <= MIN_ZOOM && 'opacity-40',
            )}
          >
            <AppIcon name="decrement" size={IconSizes.sm} tone="secondary" />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reset zoom"
            onPress={handleResetZoom}
            className="px-sm h-8 rounded-sm border border-border items-center justify-center bg-background"
          >
            <Text className="text-caption font-semibold text-heading tabular-nums">
              {Math.round(scale * 100)}%
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom in"
            disabled={scale >= MAX_ZOOM}
            onPress={handleZoomIn}
            className={cn(
              'w-8 h-8 rounded-sm border border-border items-center justify-center bg-background',
              scale >= MAX_ZOOM && 'opacity-40',
            )}
          >
            <AppIcon name="add" size={IconSizes.sm} tone="secondary" />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pdf: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
});
