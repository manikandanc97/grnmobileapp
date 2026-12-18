import React from 'react';
import type { LucideIcon } from 'lucide-react-native';
import { AppIcons, type AppIconName } from '@/constants/icons';
import { IconSizes, IconStrokeWidths } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type IconSizeToken = keyof typeof IconSizes;

export type IconTone =
  | 'default'
  | 'secondary'
  | 'muted'
  | 'brand'
  | 'primary'
  | 'onPrimary'
  | 'success'
  | 'warning'
  | 'error'
  | 'accent'
  | 'accentInk';

export interface AppIconProps {
  name?: AppIconName;
  icon?: LucideIcon;
  size?: IconSizeToken | number;
  tone?: IconTone;
  color?: string;
  strokeWidth?: number;
}

/**
 * Centralized outline icon renderer backed by GRN design tokens.
 * Ensures uniform stroke weight, token-based sizing, and theme-aware colors.
 */
export function AppIcon({
  name,
  icon,
  size = 'md',
  tone = 'default',
  color,
  strokeWidth = IconStrokeWidths.regular,
}: AppIconProps) {
  const theme = useTheme();
  const IconComponent = icon ?? (name ? AppIcons[name] : AppIcons.info);
  const resolvedSize = typeof size === 'number' ? size : IconSizes[size];

  let resolvedColor = color;
  if (!resolvedColor) {
    switch (tone) {
      case 'secondary':
        resolvedColor = theme.textSecondary;
        break;
      case 'muted':
        resolvedColor = theme.textMuted;
        break;
      case 'brand':
        resolvedColor = theme.brand;
        break;
      case 'primary':
        resolvedColor = theme.primary;
        break;
      case 'onPrimary':
        resolvedColor = theme.onPrimary;
        break;
      case 'success':
        resolvedColor = theme.success;
        break;
      case 'warning':
        resolvedColor = theme.warning;
        break;
      case 'error':
        resolvedColor = theme.error;
        break;
      case 'accent':
        resolvedColor = theme.accent;
        break;
      case 'accentInk':
        resolvedColor = theme.accentInk;
        break;
      case 'default':
      default:
        resolvedColor = theme.text;
        break;
    }
  }

  return (
    <IconComponent
      size={resolvedSize}
      color={resolvedColor}
      strokeWidth={strokeWidth}
    />
  );
}
