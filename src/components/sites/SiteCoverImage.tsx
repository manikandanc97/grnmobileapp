import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Pressable, View, StyleSheet, StyleProp, ImageStyle, ViewStyle } from 'react-native';
import { Image, ImageContentFit } from 'expo-image';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { SkeletonImage } from '@/components/ui/LoadingSkeleton';
import { IconSizes } from '@/constants/theme';
import {
  getSiteCoverImageUrl,
  getCachedSiteCoverImageUrl,
  invalidateCachedSignedUrl,
} from '@/services/siteImages';
import { cn } from '@/lib/utils';

interface SiteCoverImageProps {
  coverImagePath?: string | null;
  fallbackUrl?: string | null;
  localUri?: string | null;
  style?: StyleProp<ImageStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  className?: string;
  containerClassName?: string;
  contentFit?: ImageContentFit;
  fallback?: React.ReactNode;
  showErrorRetry?: boolean;
}

export const SiteCoverImage = React.memo(function SiteCoverImage({
  coverImagePath,
  fallbackUrl,
  localUri,
  style,
  containerStyle,
  containerClassName,
  contentFit = 'cover',
  fallback = null,
  showErrorRetry,
}: SiteCoverImageProps) {
  const [signedState, setSignedState] = useState<{ path: string; url: string | null } | null>(null);
  const [failedSourceKey, setFailedSourceKey] = useState<string | null>(null);
  const [imageLoadingKey, setImageLoadingKey] = useState<string | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const retriedForPathRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const sourceKey = localUri || coverImagePath || fallbackUrl || '';
  const memUrl = coverImagePath && !localUri ? getCachedSiteCoverImageUrl(coverImagePath) : null;

  useEffect(() => {
    retriedForPathRef.current = null;
    setFailedSourceKey(null);
    setImageLoadingKey(null);
    setIsRetrying(false);
  }, [coverImagePath, localUri, fallbackUrl]);

  useEffect(() => {
    if (localUri || !coverImagePath || memUrl) return;

    let cancelled = false;
    getSiteCoverImageUrl(coverImagePath)
      .then((url) => {
        if (!cancelled) {
          setSignedState({ path: coverImagePath, url });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSignedState({ path: coverImagePath, url: null });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [coverImagePath, localUri, memUrl]);

  const signedUrl =
    memUrl || (coverImagePath && signedState?.path === coverImagePath ? signedState.url : null);
  const resolvingUrl = Boolean(
    coverImagePath && !localUri && !memUrl && signedState?.path !== coverImagePath,
  );
  const effectiveUri = localUri || signedUrl || fallbackUrl || null;
  const activeInstanceKey = effectiveUri ? `${effectiveUri}#${retryNonce}` : null;

  const urlResolutionFailed = Boolean(
    coverImagePath &&
      !localUri &&
      !memUrl &&
      signedState?.path === coverImagePath &&
      !signedState.url &&
      !fallbackUrl,
  );
  const isFailed = Boolean(sourceKey) && (failedSourceKey === sourceKey || urlResolutionFailed);
  const isLoading =
    isRetrying ||
    resolvingUrl ||
    Boolean(activeInstanceKey && !localUri && imageLoadingKey === activeInstanceKey && !isFailed);

  const handleRetry = useCallback(() => {
    if (!sourceKey || isRetrying) return;
    retriedForPathRef.current = null;
    setFailedSourceKey(null);

    if (!localUri && coverImagePath) {
      setIsRetrying(true);
      invalidateCachedSignedUrl(coverImagePath);
      getSiteCoverImageUrl(coverImagePath, true)
        .then((fresh) => {
          if (!mountedRef.current) return;
          setSignedState({ path: coverImagePath, url: fresh });
          if (fresh) {
            setRetryNonce((n) => n + 1);
          } else {
            setFailedSourceKey(sourceKey);
          }
        })
        .catch(() => {
          if (!mountedRef.current) return;
          setSignedState({ path: coverImagePath, url: null });
          setFailedSourceKey(sourceKey);
        })
        .finally(() => {
          if (mountedRef.current) setIsRetrying(false);
        });
      return;
    }

    setRetryNonce((n) => n + 1);
  }, [coverImagePath, isRetrying, localUri, sourceKey]);

  if (!effectiveUri && !isLoading && !isFailed) {
    return (
      <View className={containerClassName} style={containerStyle}>
        {fallback}
      </View>
    );
  }

  const shouldShowRetryUi = showErrorRetry ?? fallback === null;

  return (
    <View className={cn('relative overflow-hidden', containerClassName)} style={containerStyle}>
      {effectiveUri && !isFailed && (
        <Image
          key={retryNonce > 0 ? activeInstanceKey ?? undefined : undefined}
          source={{ uri: effectiveUri }}
          recyclingKey={coverImagePath || fallbackUrl || undefined}
          style={[StyleSheet.absoluteFill, style]}
          contentFit={contentFit}
          cachePolicy="memory-disk"
          transition={120}
          onLoadStart={() => {
            if (activeInstanceKey) {
              setImageLoadingKey(activeInstanceKey);
            }
          }}
          onLoad={() => {
            setImageLoadingKey(null);
            setFailedSourceKey(null);
          }}
          onError={() => {
            setImageLoadingKey(null);
            if (!localUri && coverImagePath && retriedForPathRef.current !== coverImagePath) {
              retriedForPathRef.current = coverImagePath;
              invalidateCachedSignedUrl(coverImagePath);
              getSiteCoverImageUrl(coverImagePath, true)
                .then((fresh) => {
                  if (!mountedRef.current) return;
                  if (fresh) {
                    setSignedState({ path: coverImagePath, url: fresh });
                    setRetryNonce((n) => n + 1);
                  } else {
                    setFailedSourceKey(sourceKey);
                  }
                })
                .catch(() => {
                  if (mountedRef.current) {
                    setFailedSourceKey(sourceKey);
                  }
                });
            } else if (sourceKey) {
              setFailedSourceKey(sourceKey);
            }
          }}
        />
      )}

      {isLoading && (
        <SkeletonImage
          width="100%"
          height="100%"
          borderRadius={0}
          style={StyleSheet.absoluteFill}
        />
      )}

      {isFailed && !isLoading && (
        fallback ? (
          <View style={StyleSheet.absoluteFill} className="items-center justify-center">
            {fallback}
          </View>
        ) : shouldShowRetryUi ? (
          <View
            style={StyleSheet.absoluteFill}
            className="items-center justify-center bg-surface-muted px-md gap-xs"
          >
            <AppIcon name="gallery" size={IconSizes.lg} tone="muted" />
            <Text className="text-caption font-medium text-foreground-secondary text-center">
              Unable to load photo
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Retry loading site cover photo"
              onPress={(e) => {
                e.stopPropagation();
                handleRetry();
              }}
              className="mt-xs flex-row items-center gap-xs px-smd py-xs rounded-full bg-surface border border-border active:opacity-pressed"
            >
              <AppIcon name="refresh" size={IconSizes.xs} tone="brand" />
              <Text className="text-caption font-semibold text-brand">Retry</Text>
            </Pressable>
          </View>
        ) : null
      )}
    </View>
  );
});
