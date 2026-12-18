/**
 * GRN Construction - Authoritative Design Tokens (Single Source of Truth)
 *
 * Pure platform-agnostic token definitions shared by:
 * - `src/constants/theme.ts` (StyleSheet & imperative JS consumers)
 * - `scripts/generate-tokens-css.mjs` -> `src/styles/tokens.css` (Uniwind / Tailwind v4)
 *
 * Do not duplicate these values in CSS or component files.
 * After editing this file, run `npm run tokens:generate` to regenerate `src/styles/tokens.css`.
 */

export const BrandColors = {
  primary: '#0F5D71',
  accent: '#CB863F',
  accentInk: '#865320',
  accentBg: '#FBF1E4',
  brand: '#0F5D71',
  background: '#F8F7F4',
  surface: '#FFFFFF',
  text: '#173C43',
  textSecondary: '#607376',
  muted: '#67797B',
  success: '#247252',
  warning: '#94601E',
  error: '#B8413D',
  info: '#0F5D71',
  neutral: '#84939D',
  neutralInk: '#4E5D66',

  // Subtle & selected backgrounds
  selectedBg: '#E7F0F2',
  successBg: '#EDF6EF',
  warningBg: '#FBF1E4',
  errorBg: '#FCF0EE',
  infoBg: '#E7F0F2',
  neutralBg: '#EFF2F5',
  primaryBg: '#E7F0F2',
  brandBg: '#E7F0F2',

  // Borders
  border: '#DFE7E3',
  borderSubtle: '#EDF1EE',
  borderStrong: '#BBCDC8',
} as const;

export const Colors = {
  light: {
    // Semantic Tokens
    text: BrandColors.text,
    textSecondary: BrandColors.textSecondary,
    textMuted: BrandColors.muted,

    background: BrandColors.background,
    surface: BrandColors.surface,
    surfaceMuted: '#F0F4F1',
    selectedBg: BrandColors.selectedBg,
    accent: BrandColors.accent,
    accentInk: BrandColors.accentInk,
    accentBg: BrandColors.accentBg,
    onPrimary: '#FFFFFF',
    backdrop: 'rgba(23, 60, 67, 0.45)',

    border: BrandColors.border,
    borderSubtle: BrandColors.borderSubtle,
    borderStrong: BrandColors.borderStrong,

    primary: BrandColors.primary,
    primaryPressed: '#0B4757',
    primaryFocused: BrandColors.primary,

    success: BrandColors.success,
    warning: BrandColors.warning,
    error: BrandColors.error,
    info: BrandColors.info,
    neutral: BrandColors.neutral,
    neutralInk: BrandColors.neutralInk,

    successBg: BrandColors.successBg,
    warningBg: BrandColors.warningBg,
    errorBg: BrandColors.errorBg,
    infoBg: BrandColors.infoBg,
    neutralBg: BrandColors.neutralBg,
    primaryBg: BrandColors.primaryBg,
    brandBg: BrandColors.brandBg,

    brand: BrandColors.brand,

    // Legacy mappings for backward compatibility
    /** @deprecated Use surface */
    backgroundElement: BrandColors.surface,
    /** @deprecated Use surfaceMuted */
    backgroundSelected: '#E0E4E8',
    /** @deprecated Use text */
    primaryText: BrandColors.text,
  },
  dark: {
    text: '#F7F9FA',
    textSecondary: '#A7C4CC',
    textMuted: '#71808A',

    accent: BrandColors.accent,
    accentInk: '#F2C797',
    accentBg: '#3C3024',
    onPrimary: '#FFFFFF',
    backdrop: 'rgba(0, 0, 0, 0.65)',
    background: '#121212',
    surface: '#1E1E1E',
    surfaceMuted: '#2C2C2C',
    selectedBg: 'rgba(15, 93, 113, 0.24)',

    border: '#333333',
    borderSubtle: '#262626',
    borderStrong: '#444444',

    primary: BrandColors.primary,
    primaryPressed: '#0B4757',
    primaryFocused: BrandColors.primary,

    success: BrandColors.success,
    warning: BrandColors.warning,
    error: BrandColors.error,
    info: BrandColors.info,
    neutral: BrandColors.neutral,
    neutralInk: '#B9C4CC',

    successBg: 'rgba(36, 114, 82, 0.2)',
    warningBg: 'rgba(148, 96, 30, 0.2)',
    errorBg: 'rgba(184, 65, 61, 0.2)',
    infoBg: 'rgba(15, 93, 113, 0.2)',
    neutralBg: 'rgba(132, 147, 157, 0.2)',
    primaryBg: 'rgba(15, 93, 113, 0.2)',
    brandBg: 'rgba(15, 93, 113, 0.2)',

    brand: BrandColors.brand,

    // Legacy mappings for backward compatibility
    /** @deprecated Use surface */
    backgroundElement: '#1E1E1E',
    /** @deprecated Use surfaceMuted */
    backgroundSelected: '#2C2C2C',
    /** @deprecated Use text */
    primaryText: '#FFFFFF',
  },
} as const;

export const Typography = {
  display: { fontSize: 32, lineHeight: 40, fontWeight: '700' as const },
  pageTitle: { fontSize: 22, lineHeight: 28, fontWeight: '700' as const },
  screenHeading: { fontSize: 20, lineHeight: 26, fontWeight: '600' as const },
  sectionTitle: { fontSize: 17, lineHeight: 24, fontWeight: '600' as const },
  cardTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600' as const },
  body: { fontSize: 14, lineHeight: 20, fontWeight: '400' as const },
  secondary: { fontSize: 13, lineHeight: 18, fontWeight: '500' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' as const },
  formLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600' as const },
  label: { fontSize: 12, lineHeight: 16, fontWeight: '600' as const },
  button: { fontSize: 14, lineHeight: 20, fontWeight: '600' as const },
  buttonCompact: { fontSize: 13, lineHeight: 18, fontWeight: '600' as const },
  tab: { fontSize: 13, lineHeight: 18, fontWeight: '600' as const },
  tabActive: { fontSize: 13, lineHeight: 18, fontWeight: '700' as const },
  financialLarge: { fontSize: 20, lineHeight: 26, fontWeight: '700' as const, fontVariant: ['tabular-nums'] as ('tabular-nums')[] },
  financialMedium: { fontSize: 16, lineHeight: 22, fontWeight: '700' as const, fontVariant: ['tabular-nums'] as ('tabular-nums')[] },
  financialSmall: { fontSize: 14, lineHeight: 20, fontWeight: '600' as const, fontVariant: ['tabular-nums'] as ('tabular-nums')[] },
} as const;

export const Spacing = {
  // Standardized 4dp-grid design tokens (4, 8, 12, 16, 20, 24, 32, 40, 48, 64)
  xs: 4,
  sm: 8,
  smd: 12,
  md: 16,
  mdl: 20,
  lg: 24,
  xl: 32,
  xxl: 40,
  '2xl': 48,
  '3xl': 64,

  // Legacy mappings (Deprecated)
  /** @deprecated Use 'xs' (4) */
  half: 2,
  /** @deprecated Use 'xs' (4) or 'sm' (8) */
  one: 4,
  /** @deprecated Use 'sm' (8) */
  two: 8,
  /** @deprecated Use 'md' (16) */
  three: 16,
  /** @deprecated Use 'lg' (24) */
  four: 24,
  /** @deprecated Use 'xl' (32) */
  five: 32,
  /** @deprecated Use '3xl' (64) */
  six: 64,
} as const;

export const Radius = {
  xs: 6,
  sm: 10,
  md: 12,
  lg: 16,
  xl: 20,
  '2xl': 24,
  full: 9999,
} as const;

export const Shadows = {
  none: {
    shadowColor: 'transparent',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
  sm: {
    shadowColor: '#0F5D71',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.025,
    shadowRadius: 4,
    elevation: 1,
  },
  md: {
    shadowColor: '#0F5D71',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.035,
    shadowRadius: 8,
    elevation: 2,
  },
  lg: {
    shadowColor: '#0F5D71',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.06,
    shadowRadius: 18,
    elevation: 6,
  },
  glow: {
    shadowColor: BrandColors.brand,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
    elevation: 1,
  },
} as const;

export const IconSizes = {
  xs: 12,
  sm: 16,
  md: 20,
  lg: 24,
  xl: 32,
} as const;

export const IconStrokeWidths = {
  regular: 2,
  emphasis: 2.25,
} as const;

export const TouchTargets = {
  min: 48,
  compactVisual: 36,
} as const;

export const ButtonTokens = {
  standardHeight: 48,
  compactHeight: 36,
  paddingHorizontal: 16,
  compactPaddingHorizontal: 12,
  borderRadius: 12,
  compactBorderRadius: 10,
  iconSize: 16,
  compactIconSize: 14,
  iconGap: 8,
  compactIconGap: 6,
  disabledOpacity: 0.45,
} as const;

export const TabTokens = {
  minHeight: 48,
  paddingHorizontal: 12,
  paddingVertical: 12,
  indicatorHeight: 2,
  borderBottomWidth: 1,
  iconSize: 16,
  iconGap: 6,
} as const;

export const BorderWidths = {
  hairline: 1,
  medium: 1.5,
  strong: 2,
} as const;

export const OpacityTokens = {
  disabled: 0.45,
  pressed: 0.8,
  backdrop: 0.45,
} as const;

export const InputTokens = {
  minHeight: 48,
  multilineMinHeight: 100,
  borderRadius: Radius.md,
  paddingHorizontal: Spacing.md,
} as const;

export const CardTokens = {
  padding: Spacing.md,
  borderRadius: Radius.lg,
  borderWidth: BorderWidths.hairline,
  gap: Spacing.smd,
} as const;

export const ModalTokens = {
  sheetRadius: Radius.xl,
  dialogRadius: Radius.lg,
  padding: Spacing.mdl,
  maxWidthDialog: 360,
  maxWidthSheetWeb: 480,
} as const;

export const SheetMotionTokens = {
  initialOffsetPx: 420,
  dismissDistancePx: 88,
  minDismissDistancePx: 64,
  maxDismissDistancePx: 120,
  dismissDistanceRatio: 0.22,
  dismissVelocity: 0.65,
  minVelocityDragPx: 20,
  headerDragThresholdPx: 4,
  bodyDragThresholdPx: 4,
  headerDirectionalRatio: 1.25,
  bodyDirectionalRatio: 1.35,
  topScrollTolerancePx: 1,
  enterSpring: {
    damping: 26,
    stiffness: 280,
    mass: 0.9,
  },
  snapBackSpring: {
    damping: 24,
    stiffness: 280,
    mass: 0.9,
  },
  backdropEnterDurationMs: 180,
  backdropSnapDurationMs: 140,
  closeDurationMs: 160,
  backdropCloseDurationMs: 150,
  reducedMotionDurationMs: 80,
} as const;

export const HeaderTokens = {
  paddingHorizontal: Spacing.md,
  paddingVertical: Spacing.smd,
  actionButtonSize: TouchTargets.min,
  iconSize: IconSizes.md,
  strokeWidth: IconStrokeWidths.regular,
} as const;

export const LayoutTokens = {
  screenHorizontal: Spacing.md,
  sectionGap: Spacing.lg,
  cardGap: Spacing.smd,
  elementGap: Spacing.sm,
} as const;

export const AuthTokens = {
  brandMarkSize: 64,
  accentRuleWidth: Spacing.xl,
  accentRuleHeight: 3,
  accentRuleRadius: 2,
  accentRuleMarginBottom: 18,
  subtitleMaxWidth: 300,
} as const;

export const TooltipTokens = {
  headerBg: '#347C87',
  headerText: '#FFFFFF',
  headerCloseBg: 'rgba(255, 255, 255, 0.18)',
  headerDivider: '#2C6A74',
  bodyBg: '#E3F0EF',
  bodyText: '#2A555C',
  calcBg: '#FFFFFF',
  calcHeading: BrandColors.primary,
  calcLabel: '#365C63',
  calcValue: BrandColors.text,
  calcResult: BrandColors.primary,
  calcDivider: '#D4E4E2',
  actionBg: '#347C87',
  actionText: '#FFFFFF',
  borderColor: '#9AC0C5',
  shadowColor: '#0B3A42',
  shadowOffset: { width: 0, height: 8 },
  shadowOpacity: 0.22,
  shadowRadius: 18,
  elevation: 10,
} as const;

export const MaxContentWidth = 800;
