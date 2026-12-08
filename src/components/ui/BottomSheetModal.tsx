import React, { useEffect } from 'react';
import { resetExitAttempt } from '@/lib/doubleBackExit';
import {
  Modal,
  View,
  Text,
  Pressable,
  StyleSheet,
  Platform,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import {
  Colors,
  IconSizes,
  ModalTokens,
  Radius,
  Spacing,
  TouchTargets,
  Typography,
} from '@/constants/theme';

export interface BottomSheetModalProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  closeAccessibilityLabel?: string;
  contentStyle?: StyleProp<ViewStyle>;
  maxHeight?: `${number}%` | number;
}

export function BottomSheetModal({
  visible,
  title,
  onClose,
  children,
  closeAccessibilityLabel = 'Close modal',
  contentStyle,
  maxHeight = '80%',
}: BottomSheetModalProps) {
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, Spacing.md);

  useEffect(() => {
    resetExitAttempt({ dismissToast: true });
  }, [visible]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop} accessibilityViewIsModal aria-modal={true}>
        <Pressable
          style={styles.dismissArea}
          onPress={onClose}
          accessible={false}
          importantForAccessibility="no"
        />
        <View
          style={[
            styles.sheet,
            { paddingBottom: bottomInset, maxHeight },
            contentStyle,
          ]}
        >
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
              {title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={closeAccessibilityLabel}
              onPress={onClose}
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
            >
              <X size={IconSizes.md} color={Colors.light.textSecondary} strokeWidth={2} />
            </Pressable>
          </View>
          {children}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: Colors.light.backdrop,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  dismissArea: {
    flex: 1,
    width: '100%',
  },
  sheet: {
    width: '100%',
    maxWidth: Platform.OS === 'web' ? ModalTokens.maxWidthSheetWeb : '100%',
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: ModalTokens.sheetRadius,
    borderTopRightRadius: ModalTokens.sheetRadius,
    paddingHorizontal: ModalTokens.padding,
    paddingTop: Spacing.sm,
  },
  handle: {
    width: 44,
    height: 4,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.borderStrong,
    alignSelf: 'center',
    marginBottom: Spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.smd,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
    marginBottom: Spacing.sm,
  },
  title: {
    ...Typography.sectionTitle,
    color: Colors.light.text,
    flex: 1,
    minWidth: 0,
  },
  closeBtn: {
    width: TouchTargets.min,
    height: TouchTargets.min,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -Spacing.sm,
  },
  pressed: {
    opacity: 0.75,
  },
});
