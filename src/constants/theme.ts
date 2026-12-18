/**
 * GRN Construction - Enterprise Design System Foundation
 *
 * Re-exports all pure design tokens from `@/constants/tokens` and adds
 * platform-resolved `Fonts` for StyleSheet and imperative consumers.
 */

import { Platform } from 'react-native';
import type { Colors } from '@/constants/tokens';

export {
  AuthTokens,
  BorderWidths,
  BrandColors,
  ButtonTokens,
  CardTokens,
  Colors,
  HeaderTokens,
  IconSizes,
  IconStrokeWidths,
  InputTokens,
  LayoutTokens,
  MaxContentWidth,
  ModalTokens,
  OpacityTokens,
  Radius,
  Shadows,
  SheetMotionTokens,
  Spacing,
  TabTokens,
  TooltipTokens,
  TouchTargets,
  Typography,
} from '@/constants/tokens';

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});
