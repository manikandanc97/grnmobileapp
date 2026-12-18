import React, { useState } from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { BorderWidths, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface UserAvatarProps {
  avatarUrl?: string | null;
  initials: string;
  size: number;
  borderColor?: string;
  borderWidth?: number;
  backgroundColor?: string;
  initialsColor?: string;
  initialsFontSize?: number;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Shared circular user avatar that renders a cached profile image and falls
 * back to user initials when the image is unavailable or fails to load.
 */
export function UserAvatar({
  avatarUrl,
  initials,
  size,
  borderColor,
  borderWidth = BorderWidths.medium,
  backgroundColor,
  initialsColor,
  initialsFontSize,
  accessibilityLabel,
  style,
}: UserAvatarProps) {
  const theme = useTheme();
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const showAvatarImage = Boolean(avatarUrl && failedAvatarUrl !== avatarUrl);
  const resolvedFontSize = initialsFontSize ?? Math.max(10, Math.round(size * 0.36));
  const resolvedBorderColor = borderColor ?? theme.borderStrong;
  const resolvedBackgroundColor = backgroundColor ?? theme.brandBg;
  const resolvedInitialsColor = initialsColor ?? theme.brand;

  return (
    <View
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius: Radius.full,
          borderWidth,
          borderColor: resolvedBorderColor,
          backgroundColor: resolvedBackgroundColor,
        },
        style,
      ]}
    >
      {showAvatarImage && avatarUrl ? (
        <Image
          source={{ uri: avatarUrl }}
          style={styles.image}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={150}
          onError={() => setFailedAvatarUrl(avatarUrl)}
          accessibilityLabel={accessibilityLabel}
        />
      ) : (
        <Text
          style={[
            styles.initials,
            {
              color: resolvedInitialsColor,
              fontSize: resolvedFontSize,
              lineHeight: Math.round(resolvedFontSize * 1.2),
            },
          ]}
          numberOfLines={1}
          maxFontSizeMultiplier={1.2}
        >
          {initials}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  initials: {
    fontWeight: '700',
    textAlign: 'center',
    includeFontPadding: false,
  },
});
