import { useCallback } from 'react';
import { View, Text, StyleSheet, Pressable, StyleProp, ViewStyle, useWindowDimensions, BackHandler } from 'react-native';
import { ArrowLeft, Search } from 'lucide-react-native';
import { useRouter, usePathname, useFocusEffect, useNavigation } from 'expo-router';
import { navigateBack, safePush, type StackNavigationLike } from '@/lib/navigationHistory';
import { Colors, HeaderTokens, Radius, Spacing, Typography } from '@/constants/theme';

interface Props {
  title: string;
  subtitle?: string;
  actionButton?: React.ReactNode;
  showBorder?: boolean;
  showBack?: boolean;
  showSearch?: boolean;
  onBack?: () => void;
  fallback?: string;
  style?: StyleProp<ViewStyle>;
}
export function ScreenHeader({
  title,
  subtitle,
  actionButton,
  showBorder = true,
  showBack = false,
  showSearch = false,
  onBack,
  fallback = '/(app)',
  style,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const navigation = useNavigation();
  const { width } = useWindowDimensions();
  const compact = width < 360 && Boolean(actionButton);

  const handleBackPress = useCallback(() => {
    if (onBack) {
      onBack();
      return;
    }
    navigateBack(router, pathname, fallback, navigation as unknown as StackNavigationLike);
  }, [onBack, router, pathname, fallback, navigation]);

  useFocusEffect(
    useCallback(() => {
      if (!showBack) return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (showBack) {
          handleBackPress();
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [showBack, handleBackPress]),
  );

  return (
    <View style={[styles.header, showBorder && styles.border, style]}>
      <View style={styles.row}>
        {showBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={4}
            onPress={handleBackPress}
            style={({ pressed }) => [styles.back, pressed && { opacity: 0.6 }]}
          >
            <ArrowLeft size={HeaderTokens.iconSize} color={Colors.light.brand} strokeWidth={HeaderTokens.strokeWidth} />
          </Pressable>
        ) : (
          <View style={styles.rail} />
        )}
        <View style={styles.text}>
          <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
            {title}
          </Text>
          {subtitle && (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          )}
        </View>
        {!compact && actionButton && <View style={styles.action}>{actionButton}</View>}
        {showSearch && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Smart Search"
            hitSlop={4}
            onPress={() => safePush(router, '/(app)/search')}
            style={({ pressed }) => [styles.back, pressed && { opacity: 0.6 }]}
          >
            <Search size={HeaderTokens.iconSize} color={Colors.light.brand} strokeWidth={HeaderTokens.strokeWidth} />
          </Pressable>
        )}
      </View>
      {compact && <View style={styles.compactAction}>{actionButton}</View>}
    </View>
  );
}
const styles = StyleSheet.create({
  header: {
    paddingHorizontal: HeaderTokens.paddingHorizontal,
    paddingVertical: HeaderTokens.paddingVertical,
    backgroundColor: Colors.light.background,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.smd },
  border: { borderBottomWidth: 1, borderBottomColor: Colors.light.border },
  text: { flex: 1, minWidth: 0 },
  title: { ...Typography.pageTitle, color: Colors.light.text },
  subtitle: { ...Typography.secondary, color: Colors.light.textSecondary, marginTop: 2 },
  back: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rail: { width: 3, height: 24, borderRadius: 2, backgroundColor: Colors.light.accent },
  action: { minHeight: 44, justifyContent: 'center' },
  compactAction: { marginTop: Spacing.smd, alignItems: 'flex-end' },
});
