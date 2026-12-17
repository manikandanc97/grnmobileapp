import React, { useEffect } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleProp,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, X } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { IconSizes, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { resetExitAttempt } from '@/lib/doubleBackExit';
import { cn } from '@/lib/utils';

export interface BottomSheetModalProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  onBack?: () => void;
  backAccessibilityLabel?: string;
  children: React.ReactNode;
  closeAccessibilityLabel?: string;
  contentStyle?: StyleProp<ViewStyle>;
  contentClassName?: string;
  maxHeight?: `${number}%` | number;
  showHeader?: boolean;
  keyboardAware?: boolean;
  dismissOnBackdropPress?: boolean;
  testID?: string;
}

export function BottomSheetModal({
  visible,
  title,
  subtitle,
  onClose,
  onBack,
  backAccessibilityLabel = 'Go back',
  children,
  closeAccessibilityLabel = 'Close modal',
  contentStyle,
  contentClassName,
  maxHeight = '80%',
  showHeader = true,
  keyboardAware = true,
  dismissOnBackdropPress = true,
  testID,
}: BottomSheetModalProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, Spacing.md);

  useEffect(() => {
    resetExitAttempt({ dismissToast: true });
  }, [visible]);

  const sheetTree = (
    <View
      className="flex-1 bg-backdrop justify-end items-center"
      accessibilityViewIsModal
      aria-modal={true}
    >
      <Pressable
        className="flex-1 w-full"
        onPress={dismissOnBackdropPress ? onClose : undefined}
        accessible={false}
        importantForAccessibility="no"
      />
      <View
        className={cn(
          'w-full bg-surface rounded-t-sheet px-modal pt-sm',
          Platform.OS === 'web' && 'max-w-sheet-web',
          contentClassName
        )}
        style={[{ paddingBottom: bottomInset, maxHeight }, contentStyle]}
      >
        <View className="w-11 h-1 rounded-full bg-border-strong self-center mb-sm" />
        {showHeader ? (
          <View className="flex-row items-center justify-between pb-smd border-b border-border-subtle mb-sm">
            {onBack ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={backAccessibilityLabel}
                onPress={onBack}
                className="w-touch-min h-touch-min items-center justify-center -ml-sm mr-xs active:opacity-pressed"
              >
                <ArrowLeft size={IconSizes.md} color={theme.brand} strokeWidth={2} />
              </Pressable>
            ) : null}
            <View className="flex-1 min-w-0">
              <Text
                variant="h4"
                className="text-heading"
                accessibilityRole="header"
                numberOfLines={1}
              >
                {title}
              </Text>
              {subtitle ? (
                <Text
                  variant="muted"
                  className="text-foreground-secondary mt-xs"
                  numberOfLines={1}
                >
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={closeAccessibilityLabel}
              onPress={onClose}
              className="w-touch-min h-touch-min items-center justify-center -mr-sm active:opacity-pressed"
            >
              <X size={IconSizes.md} color={theme.textSecondary} strokeWidth={2} />
            </Pressable>
          </View>
        ) : null}
        {children}
      </View>
    </View>
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
      testID={testID}
    >
      {keyboardAware ? (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          className="flex-1"
        >
          {sheetTree}
        </KeyboardAvoidingView>
      ) : (
        sheetTree
      )}
    </Modal>
  );
}
