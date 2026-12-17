import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleProp, View, ViewStyle } from 'react-native';
import { ChevronRight, MoreVertical, Pencil, Trash2 } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { IconSizes } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';

export interface ActionMenuItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  onPress: () => void;
  destructive?: boolean;
}

export interface EntityActionMenuProps {
  title?: string;
  subtitle?: string;
  onEdit?: () => void;
  onDelete?: () => void;
  editLabel?: string;
  deleteLabel?: string;
  customActions?: ActionMenuItem[];
  triggerIconColor?: string;
  triggerStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  testID?: string;
}

export function EntityActionMenu({
  title,
  subtitle,
  onEdit,
  onDelete,
  editLabel = 'Edit',
  deleteLabel = 'Delete',
  customActions = [],
  triggerIconColor,
  triggerStyle,
  accessibilityLabel = 'More options',
  testID = 'entity-action-menu',
}: EntityActionMenuProps) {
  const theme = useTheme();
  const [visible, setVisible] = useState(false);

  const displayTitle = useMemo(() => {
    if (title && title.trim()) return title.trim();
    if (accessibilityLabel && accessibilityLabel.trim() && accessibilityLabel !== 'More options') {
      const cleaned = accessibilityLabel.replace(/^Actions for\s+/i, '').trim();
      if (cleaned) return cleaned;
    }
    return 'Manage Entry';
  }, [title, accessibilityLabel]);

  const closeMenu = useCallback((callback?: () => void) => {
    setVisible(false);
    callback?.();
  }, []);

  return (
    <>
      <Pressable
        testID={`${testID}-trigger`}
        className="min-w-touch-min min-h-touch-min items-center justify-center rounded-sm active:bg-surface-muted active:opacity-pressed"
        style={triggerStyle}
        onPress={(event) => {
          event.stopPropagation?.();
          setVisible(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint="Opens action menu with options"
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      >
        <MoreVertical
          size={IconSizes.md}
          color={triggerIconColor || theme.textSecondary}
          strokeWidth={2.2}
        />
      </Pressable>

      <BottomSheetModal
        visible={visible}
        title={displayTitle}
        subtitle={subtitle}
        onClose={() => closeMenu()}
        closeAccessibilityLabel="Close actions"
        keyboardAware={false}
        testID={testID}
      >
        <View className="gap-sm pt-xs pb-sm" accessibilityRole="menu">
          {onEdit ? (
            <Pressable
              testID={`${testID}-edit`}
              className="flex-row items-center min-h-touch-min p-smd rounded-md bg-background active:bg-selected gap-smd"
              onPress={() => closeMenu(onEdit)}
              accessibilityRole="menuitem"
              accessibilityLabel={editLabel}
            >
              <View className="w-10 h-10 rounded-sm bg-brand-bg items-center justify-center">
                <Pencil size={18} color={theme.brand} strokeWidth={2.2} />
              </View>
              <View className="flex-1 min-w-0">
                <Text variant="large" className="text-heading">
                  {editLabel}
                </Text>
                <Text variant="muted" className="text-foreground-secondary">
                  Modify details, counts, or rates
                </Text>
              </View>
              <ChevronRight size={18} color={theme.textMuted} />
            </Pressable>
          ) : null}

          {customActions.map((action) => (
            <Pressable
              key={action.key}
              className={cn(
                'flex-row items-center min-h-touch-min p-smd rounded-md bg-background gap-smd',
                action.destructive ? 'active:bg-error-bg' : 'active:bg-selected'
              )}
              onPress={() => closeMenu(action.onPress)}
              accessibilityRole="menuitem"
              accessibilityLabel={action.label}
            >
              <View
                className={cn(
                  'w-10 h-10 rounded-sm items-center justify-center',
                  action.destructive ? 'bg-error-bg' : 'bg-brand-bg'
                )}
              >
                {action.icon}
              </View>
              <View className="flex-1 min-w-0">
                <Text
                  variant="large"
                  className={action.destructive ? 'text-error' : 'text-heading'}
                >
                  {action.label}
                </Text>
              </View>
              <ChevronRight
                size={18}
                color={action.destructive ? theme.error : theme.textMuted}
              />
            </Pressable>
          ))}

          {onDelete ? (
            <Pressable
              testID={`${testID}-delete`}
              className="flex-row items-center min-h-touch-min p-smd rounded-md bg-background active:bg-error-bg gap-smd"
              onPress={() => closeMenu(onDelete)}
              accessibilityRole="menuitem"
              accessibilityLabel={deleteLabel}
            >
              <View className="w-10 h-10 rounded-sm bg-error-bg items-center justify-center">
                <Trash2 size={18} color={theme.error} strokeWidth={2.2} />
              </View>
              <View className="flex-1 min-w-0">
                <Text variant="large" className="text-error">
                  {deleteLabel}
                </Text>
                <Text variant="muted" className="text-foreground-secondary">
                  Permanently remove this item
                </Text>
              </View>
              <ChevronRight size={18} color={theme.error} />
            </Pressable>
          ) : null}
        </View>
      </BottomSheetModal>
    </>
  );
}
