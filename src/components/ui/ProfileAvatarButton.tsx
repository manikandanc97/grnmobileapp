import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Image } from 'expo-image';
import { useAuth } from '@/providers/AuthProvider';
import { useAccountSheet } from '@/providers/AccountSheetProvider';
import { getUserDisplayProfile } from '@/lib/accountIdentity';
import { Colors, TouchTargets, Typography } from '@/constants/theme';

interface Props {
  size?: number;
  onPress?: () => void;
}

/**
 * Circular profile avatar button for navigation headers that opens the centralized Account bottom sheet.
 */
export function ProfileAvatarButton({ size = 38, onPress }: Props) {
  const { session } = useAuth();
  const { openAccountSheet } = useAccountSheet();
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);

  const { displayName, initials, avatarUrl } = getUserDisplayProfile(session?.user);
  const showAvatarImage = Boolean(avatarUrl && failedAvatarUrl !== avatarUrl);

  const handlePress = () => {
    if (onPress) {
      onPress();
      return;
    }
    openAccountSheet();
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`My Account, ${displayName}`}
      hitSlop={4}
      onPress={handlePress}
      style={({ pressed }) => [styles.touchTarget, pressed && styles.pressed]}
    >
      <View
        style={[
          styles.avatarCircle,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
          },
        ]}
      >
        {showAvatarImage && avatarUrl ? (
          <Image
            source={{ uri: avatarUrl }}
            style={styles.avatarImage}
            contentFit="cover"
            transition={150}
            onError={() => setFailedAvatarUrl(avatarUrl)}
          />
        ) : (
          <Text style={styles.initialsText} numberOfLines={1}>
            {initials}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  touchTarget: {
    width: TouchTargets.min,
    height: TouchTargets.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarCircle: {
    backgroundColor: Colors.light.brandBg,
    borderWidth: 1.5,
    borderColor: Colors.light.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  initialsText: {
    ...Typography.tabActive,
    color: Colors.light.brand,
    letterSpacing: 0.4,
  },
  pressed: {
    opacity: 0.7,
  },
});
