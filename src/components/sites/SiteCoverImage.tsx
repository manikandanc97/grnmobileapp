import React, { useState, useEffect, useRef } from 'react';
import { View, StyleSheet, ActivityIndicator, StyleProp, ImageStyle, ViewStyle } from 'react-native';
import { Image, ImageContentFit } from 'expo-image';
import { getSiteCoverImageUrl, getCachedSiteCoverImageUrl } from '@/services/siteImages';
import { Colors } from '@/constants/theme';

interface SiteCoverImageProps {
  coverImagePath?: string | null;
  fallbackUrl?: string | null;
  localUri?: string | null;
  style?: StyleProp<ImageStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  contentFit?: ImageContentFit;
  fallback?: React.ReactNode;
}

export const SiteCoverImage = React.memo(function SiteCoverImage({
  coverImagePath,
  fallbackUrl,
  localUri,
  style,
  containerStyle,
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
    return <View style={containerStyle}>{fallback}</View>;
  }

  return (
    <View style={[styles.wrap, containerStyle]}>
      {effectiveUri && (
        <Image
          source={{ uri: effectiveUri }}
          recyclingKey={coverImagePath || fallbackUrl || undefined}
          style={[styles.fill, style]}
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
        <View style={styles.loader}>
          <ActivityIndicator size="small" color={Colors.light.brand} />
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    position: 'relative',
  },
  fill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  loader: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.brandBg,
  },
});
