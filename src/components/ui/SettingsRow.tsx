import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcons } from '@/constants/icons';
import { Spacing, Typography, Radius, Shadows, IconSizes, IconStrokeWidths, TouchTargets } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

interface SettingsRowProps {
  icon: React.ReactNode;
  iconBgColor?: string;
  title: string;
  subtitle?: string;
  value?: string | React.ReactNode;
  showChevron?: boolean;
  onPress?: () => void;
  isDestructive?: boolean;
  hideDivider?: boolean;
}

export function SettingsRow({
  icon,
  iconBgColor,
  title,
  subtitle,
  value,
  showChevron = true,
  onPress,
  isDestructive = false,
  hideDivider = false,
}: SettingsRowProps) {
  const theme = useTheme();

  const content = (
    <>
      <View style={styles.left}>
        <View
          style={[
            styles.iconContainer,
            { backgroundColor: iconBgColor || theme.surfaceMuted },
            isDestructive && { backgroundColor: theme.errorBg },
          ]}
        >
          {icon}
        </View>
        <View style={styles.textContainer}>
          <Text
            style={[
              styles.title,
              { color: isDestructive ? theme.error : theme.text },
            ]}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text style={[styles.subtitle, { color: theme.textSecondary }]}>{subtitle}</Text>
          ) : null}
        </View>
      </View>
      <View style={styles.right}>
        {value
          ? typeof value === 'string'
            ? <Text style={[styles.valueText, { color: theme.textSecondary }]}>{value}</Text>
            : value
          : null}
        {showChevron && onPress ? (
          <AppIcons.next
            size={IconSizes.sm}
            color={theme.textMuted}
            strokeWidth={IconStrokeWidths.regular}
            style={styles.chevron}
          />
        ) : null}
      </View>
    </>
  );

  return (
    <View style={{ backgroundColor: theme.surface }}>
      {onPress ? (
        <Pressable
          style={({ pressed }) => [
            styles.container,
            pressed && { backgroundColor: theme.surfaceMuted },
          ]}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={title}
        >
          {content}
        </Pressable>
      ) : (
        <View style={styles.container}>{content}</View>
      )}
      {!hideDivider ? (
        <View style={[styles.divider, { backgroundColor: theme.borderSubtle }]} />
      ) : null}
    </View>
  );
}

export function SettingsGroup({ children, title }: { children: React.ReactNode; title?: string }) {
  const theme = useTheme();

  return (
    <View style={styles.groupWrapper}>
      {title ? (
        <Text style={[styles.groupTitle, { color: theme.textSecondary }]}>{title}</Text>
      ) : null}
      <View
        style={[
          styles.groupContainer,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  groupWrapper: {
    marginBottom: Spacing.lg,
  },
  groupTitle: {
    ...Typography.formLabel,
    letterSpacing: 0.4,
    marginBottom: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },
  groupContainer: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
    ...Shadows.sm,
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.md,
    minHeight: TouchTargets.min,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: Spacing.md,
  },
  iconContainer: {
    width: 38,
    height: 38,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.md,
  },
  textContainer: {
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    ...Typography.cardTitle,
    fontWeight: '600',
  },
  subtitle: {
    ...Typography.caption,
    marginTop: 2,
  },
  right: {
    flexShrink: 1,
    maxWidth: '58%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  valueText: {
    flexShrink: 1,
    textAlign: 'right',
    ...Typography.body,
    fontWeight: '500',
  },
  chevron: {
    marginLeft: 4,
  },
  divider: {
    height: 1,
    marginLeft: Spacing.md + 38 + Spacing.md,
  },
});
