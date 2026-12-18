import React from 'react';
import { View, StyleSheet, Image } from 'react-native';
import { SkeletonBlock } from '@/components/ui/LoadingSkeleton';
import { Colors, Radius, Shadows, Spacing } from '@/constants/theme';
import { GRN_LOGO_BASE64 } from '@/constants/logoDataUri';

export function StartupScreen() {
  return (
    <View
      style={styles.screen}
      accessibilityRole="progressbar"
      accessibilityLabel="Restoring session"
    >
      <Image
        source={{ uri: GRN_LOGO_BASE64 }}
        style={styles.logo}
        resizeMode="cover"
        accessibilityLabel="GRN Constructions"
      />
      <View style={styles.skeletonBar}>
        <SkeletonBlock width={140} height={8} borderRadius={Radius.full} tone="strong" />
        <SkeletonBlock width={96} height={8} borderRadius={Radius.full} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.light.background,
    padding: Spacing.lg,
  },
  logo: {
    width: 140,
    height: 140,
    borderRadius: 24,
    overflow: 'hidden',
    ...Shadows.md,
  },
  skeletonBar: {
    alignItems: 'center',
    gap: 8,
    marginTop: 36,
  },
});
