import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleProp, View, ViewStyle } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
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
  onViewDetails?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  viewDetailsLabel?: string;
  editLabel?: string;
  deleteLabel?: string;
  readOnlyReason?: string | null;
  customActions?: ActionMenuItem[];
  triggerIconColor?: string;
  triggerStyle?: StyleProp<ViewStyle>;
  compactTrigger?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

export function EntityActionMenu({
  title,
  subtitle,
  onViewDetails,
  onEdit,
  onDelete,
  viewDetailsLabel = 'View Details',
  editLabel = 'Edit',
  deleteLabel = 'Delete',
  readOnlyReason,
  customActions = [],
  triggerIconColor,
  triggerStyle,
  compactTrigger = false,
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
        className={cn(
          'items-center justify-center rounded-sm active:opacity-pressed',
          compactTrigger
            ? 'w-touch-min h-touch-min'
            : 'min-w-touch-min min-h-touch-min active:bg-surface-muted',
        )}
        style={triggerStyle}
        onPress={(event) => {
          event.stopPropagation?.();
          setVisible(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint="Opens action menu with options"
      >
        {compactTrigger ? (
          <View className="w-8 h-8 rounded-sm items-center justify-center">
            <AppIcon
              name="menu"
              size={IconSizes.sm}
              color={triggerIconColor || theme.textSecondary}
            />
          </View>
        ) : (
          <AppIcon
            name="menu"
            size={IconSizes.md}
            color={triggerIconColor || theme.textSecondary}
          />
        )}
      </Pressable>

      {visible ? (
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
            <View className="rounded-card bg-surface border border-border overflow-hidden">
              {onViewDetails ? (
                <Pressable
                  testID={`${testID}-view-details`}
                  className={cn(
                    'flex-row items-center min-h-touch-min px-md py-smd active:bg-surface-muted gap-smd',
                    (onEdit || customActions.length > 0 || onDelete) &&
                      'border-b border-border-subtle',
                  )}
                  onPress={() => closeMenu(onViewDetails)}
                  accessibilityRole="menuitem"
                  accessibilityLabel={viewDetailsLabel}
                >
                  <View className="w-8 h-8 rounded-sm bg-surface-muted items-center justify-center shrink-0">
                    <AppIcon name="viewDetails" size={IconSizes.sm} tone="secondary" />
                  </View>
                  <Text className="flex-1 text-body font-semibold text-heading">
                    {viewDetailsLabel}
                  </Text>
                  <AppIcon name="next" size={IconSizes.sm} tone="muted" />
                </Pressable>
              ) : null}

              {onEdit ? (
                <Pressable
                  testID={`${testID}-edit`}
                  className={cn(
                    'flex-row items-center min-h-touch-min px-md py-smd active:bg-surface-muted gap-smd',
                    (customActions.length > 0 || onDelete) &&
                      'border-b border-border-subtle',
                  )}
                  onPress={() => closeMenu(onEdit)}
                  accessibilityRole="menuitem"
                  accessibilityLabel={editLabel}
                >
                  <View className="w-8 h-8 rounded-sm bg-brand-bg items-center justify-center shrink-0">
                    <AppIcon name="edit" size={IconSizes.sm} tone="brand" />
                  </View>
                  <Text className="flex-1 text-body font-semibold text-heading">
                    {editLabel}
                  </Text>
                  <AppIcon name="next" size={IconSizes.sm} tone="muted" />
                </Pressable>
              ) : null}

              {customActions.map((action, index) => (
                <Pressable
                  key={action.key}
                  className={cn(
                    'flex-row items-center min-h-touch-min px-md py-smd gap-smd',
                    action.destructive ? 'active:bg-error-bg' : 'active:bg-surface-muted',
                    (index < customActions.length - 1 || onDelete) &&
                      'border-b border-border-subtle',
                  )}
                  onPress={() => closeMenu(action.onPress)}
                  accessibilityRole="menuitem"
                  accessibilityLabel={action.label}
                >
                  <View
                    className={cn(
                      'w-8 h-8 rounded-sm items-center justify-center shrink-0',
                      action.destructive ? 'bg-error-bg' : 'bg-brand-bg',
                    )}
                  >
                    {action.icon}
                  </View>
                  <Text
                    className={cn(
                      'flex-1 text-body font-semibold',
                      action.destructive ? 'text-error' : 'text-heading',
                    )}
                  >
                    {action.label}
                  </Text>
                  <AppIcon
                    name="next"
                    size={IconSizes.sm}
                    tone={action.destructive ? 'error' : 'muted'}
                  />
                </Pressable>
              ))}

              {onDelete ? (
                <Pressable
                  testID={`${testID}-delete`}
                  className="flex-row items-center min-h-touch-min px-md py-smd active:bg-error-bg gap-smd"
                  onPress={() => closeMenu(onDelete)}
                  accessibilityRole="menuitem"
                  accessibilityLabel={deleteLabel}
                >
                  <View className="w-8 h-8 rounded-sm bg-error-bg items-center justify-center shrink-0">
                    <AppIcon name="delete" size={IconSizes.sm} tone="error" />
                  </View>
                  <Text className="flex-1 text-body font-semibold text-error">
                    {deleteLabel}
                  </Text>
                  <AppIcon name="next" size={IconSizes.sm} tone="error" />
                </Pressable>
              ) : null}
            </View>

            {readOnlyReason ? (
              <View className="flex-row items-start gap-sm rounded-md bg-surface-muted border border-border px-smd py-sm mt-xs">
                <View className="w-8 h-8 rounded-xs bg-warning-bg items-center justify-center shrink-0 mt-0.5">
                  <AppIcon name="lock" size={IconSizes.sm} tone="warning" />
                </View>
                <View className="flex-1 min-w-0 gap-0.5">
                  <Text className="text-caption font-semibold text-foreground">
                    Read-Only Entry
                  </Text>
                  <Text className="text-caption text-foreground-secondary">
                    {readOnlyReason}
                  </Text>
                </View>
              </View>
            ) : null}
          </View>
        </BottomSheetModal>
      ) : null}
    </>
  );
}
