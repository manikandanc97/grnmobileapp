import React, { useState, useEffect, useRef } from 'react';
import { View, StyleSheet, StyleProp, ImageStyle, ViewStyle } from 'react-native';
import { Image, ImageContentFit } from 'expo-image';
import { SkeletonImage } from '@/components/ui/LoadingSkeleton';
import { getSiteCoverImageUrl, getCachedSiteCoverImageUrl } from '@/services/siteImages';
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
}

export const SiteCoverImage = React.memo(function SiteCoverImage({
  coverImagePath,
  fallbackUrl,
  localUri,
  style,
  containerStyle,
  className,
  containerClassName,
  contentFit = 'cover',
  fallback = null,
}: SiteCoverImageProps) {
  const [signedState, setSignedState] = useState<{ path: string; url: string | null } | null>(null);
  const retriedForPathRef = useRef<string | null>(null);
  const memUrl = coverImagePath && !localUri ? getCachedSiteCoverImageUrl(coverImagePath) : null;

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
  const loading = Boolean(coverImagePath && !localUri && !memUrl && signedState?.path !== coverImagePath);
  const effectiveUri = localUri || signedUrl || fallbackUrl || null;

  if (!effectiveUri && !loading) {
    return (
      <View className={containerClassName} style={containerStyle}>
        {fallback}
      </View>
    );
  }

  return (
    <View className={cn('relative overflow-hidden', containerClassName)} style={containerStyle}>
      {effectiveUri && (
        <Image
          source={{ uri: effectiveUri }}
          recyclingKey={coverImagePath || fallbackUrl || undefined}
          className={cn('absolute inset-0', className)}
          style={style}
          contentFit={contentFit}
          cachePolicy="memory-disk"
          transition={120}
          onError={() => {
            if (!localUri && coverImagePath && retriedForPathRef.current !== coverImagePath) {
              retriedForPathRef.current = coverImagePath;
              getSiteCoverImageUrl(coverImagePath, true)
                .then((fresh) => {
                  if (fresh) setSignedState({ path: coverImagePath, url: fresh });
                })
                .catch(() => {});
            }
          }}
        />
      )}
      {loading && !effectiveUri && (
        <SkeletonImage
          width="100%"
          height="100%"
          borderRadius={0}
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
});
