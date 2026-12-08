import { StyleSheet } from 'react-native';
import {
  CardTokens,
  Colors,
  InputTokens,
  Radius,
  Spacing,
  TouchTargets,
  Typography,
} from '@/constants/theme';

/** Shared visual treatments for every feature, including inline site editors. */
export const UiStyles = StyleSheet.create({
  card: {
    backgroundColor: Colors.light.surface,
    borderWidth: CardTokens.borderWidth,
    borderColor: Colors.light.border,
    borderRadius: CardTokens.borderRadius,
    padding: CardTokens.padding,
  },
  input: {
    minHeight: InputTokens.minHeight,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: InputTokens.borderRadius,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: InputTokens.paddingHorizontal,
    color: Colors.light.text,
    ...Typography.body,
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.brandBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    ...Typography.sectionTitle,
    color: Colors.light.text,
    marginBottom: Spacing.md,
  },
  sectionLabel: {
    ...Typography.formLabel,
    color: Colors.light.textSecondary,
    marginBottom: Spacing.sm,
  },
  chip: {
    minHeight: TouchTargets.min,
    paddingHorizontal: Spacing.smd,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipSelected: {
    borderColor: Colors.light.brand,
    backgroundColor: Colors.light.brandBg,
  },
});
