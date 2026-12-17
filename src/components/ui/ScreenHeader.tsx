import { useCallback } from 'react';
import { BackHandler, Pressable, StyleProp, View, ViewStyle, useWindowDimensions } from 'react-native';
import { ArrowLeft, Search } from 'lucide-react-native';
import { useFocusEffect, useNavigation, usePathname, useRouter } from 'expo-router';
import { Text } from '@/components/primitives/text';
import { HeaderTokens } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { navigateBack, safePush, type StackNavigationLike } from '@/lib/navigationHistory';
import { cn } from '@/lib/utils';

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
  className?: string;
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
  className,
}: Props) {
  const theme = useTheme();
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
    }, [showBack, handleBackPress])
  );

  return (
    <View
      style={style}
      className={cn(
        'px-header-px py-header-py bg-background',
        showBorder && 'border-b border-border',
        className
      )}
    >
      <View className="flex-row items-center gap-smd">
        {showBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={4}
            onPress={handleBackPress}
            className="w-touch-min h-touch-min rounded-md bg-surface border border-border items-center justify-center active:opacity-60"
          >
            <ArrowLeft
              size={HeaderTokens.iconSize}
              color={theme.brand}
              strokeWidth={HeaderTokens.strokeWidth}
            />
          </Pressable>
        ) : (
          <View className="w-1 h-6 rounded-auth-rule bg-accent" />
        )}
        <View className="flex-1 min-w-0">
          <Text variant="h2" accessibilityRole="header" numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text className="text-secondary text-foreground-secondary mt-0.5" numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {!compact && actionButton ? (
          <View className="min-h-11 justify-center">{actionButton}</View>
        ) : null}
        {showSearch ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search Reports"
            hitSlop={4}
            onPress={() => safePush(router, '/(app)/(tabs)/reports')}
            className="w-touch-min h-touch-min rounded-md bg-surface border border-border items-center justify-center active:opacity-60"
          >
            <Search
              size={HeaderTokens.iconSize}
              color={theme.brand}
              strokeWidth={HeaderTokens.strokeWidth}
            />
          </Pressable>
        ) : null}
      </View>
      {compact ? <View className="mt-smd items-end">{actionButton}</View> : null}
    </View>
  );
}
