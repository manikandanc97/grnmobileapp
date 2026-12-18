import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const tokensPath = path.join(rootDir, 'src', 'constants', 'tokens.ts');
const outputPath = path.join(rootDir, 'src', 'styles', 'tokens.css');

const tokens = await import(pathToFileURL(tokensPath).href);

const {
  AuthTokens,
  BorderWidths,
  ButtonTokens,
  CardTokens,
  Colors,
  HeaderTokens,
  IconSizes,
  InputTokens,
  LayoutTokens,
  MaxContentWidth,
  ModalTokens,
  OpacityTokens,
  Radius,
  Shadows,
  Spacing,
  TabTokens,
  TouchTargets,
  Typography,
} = tokens;

const toKebab = (str) =>
  str
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();

const hexToRgba = (hex, alpha) => {
  if (hex === 'transparent') return 'transparent';
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

const shadowToCss = (shadow) => {
  if (shadow.shadowOpacity === 0 || shadow.shadowColor === 'transparent') {
    return 'none';
  }
  const { width, height } = shadow.shadowOffset;
  const color = hexToRgba(shadow.shadowColor, shadow.shadowOpacity);
  return `${width}px ${height}px ${shadow.shadowRadius}px ${color}`;
};

const mapSemanticColors = (palette) => ({
  background: palette.background,
  surface: palette.surface,
  'surface-muted': palette.surfaceMuted,
  selected: palette.selectedBg,
  foreground: palette.text,
  heading: palette.text,
  'foreground-secondary': palette.textSecondary,
  muted: palette.textMuted,
  primary: palette.primary,
  'primary-pressed': palette.primaryPressed,
  'primary-bg': palette.primaryBg,
  'on-primary': palette.onPrimary,
  brand: palette.brand,
  'brand-bg': palette.brandBg,
  accent: palette.accent,
  'accent-ink': palette.accentInk,
  'accent-bg': palette.accentBg,
  success: palette.success,
  'success-bg': palette.successBg,
  warning: palette.warning,
  'warning-bg': palette.warningBg,
  error: palette.error,
  'error-bg': palette.errorBg,
  info: palette.info,
  'info-bg': palette.infoBg,
  neutral: palette.neutral,
  'neutral-ink': palette.neutralInk,
  'neutral-bg': palette.neutralBg,
  border: palette.border,
  'border-subtle': palette.borderSubtle,
  'border-strong': palette.borderStrong,
  backdrop: palette.backdrop,
});

const lightColors = mapSemanticColors(Colors.light);
const darkColors = mapSemanticColors(Colors.dark);

const deprecatedSpacingKeys = new Set(['half', 'one', 'two', 'three', 'four', 'five', 'six']);

const spacingEntries = [
  ...Object.entries(Spacing)
    .filter(([key]) => !deprecatedSpacingKeys.has(key))
    .map(([key, value]) => [key, `${value}px`]),
  ['screen-x', `${LayoutTokens.screenHorizontal}px`],
  ['section-gap', `${LayoutTokens.sectionGap}px`],
  ['card-gap', `${LayoutTokens.cardGap}px`],
  ['element-gap', `${LayoutTokens.elementGap}px`],
  ['touch-min', `${TouchTargets.min}px`],
  ['touch-compact', `${TouchTargets.compactVisual}px`],
  ['icon-sm', `${IconSizes.sm}px`],
  ['icon-md', `${IconSizes.md}px`],
  ['icon-lg', `${IconSizes.lg}px`],
  ['icon-xl', `${IconSizes.xl}px`],
  ['btn-height', `${ButtonTokens.standardHeight}px`],
  ['btn-compact-height', `${ButtonTokens.compactHeight}px`],
  ['btn-px', `${ButtonTokens.paddingHorizontal}px`],
  ['btn-compact-px', `${ButtonTokens.compactPaddingHorizontal}px`],
  ['btn-icon-gap', `${ButtonTokens.iconGap}px`],
  ['btn-compact-icon-gap', `${ButtonTokens.compactIconGap}px`],
  ['input-height', `${InputTokens.minHeight}px`],
  ['input-multiline-height', `${InputTokens.multilineMinHeight}px`],
  ['input-px', `${InputTokens.paddingHorizontal}px`],
  ['card', `${CardTokens.padding}px`],
  ['modal', `${ModalTokens.padding}px`],
  ['tab-height', `${TabTokens.minHeight}px`],
  ['tab-px', `${TabTokens.paddingHorizontal}px`],
  ['tab-py', `${TabTokens.paddingVertical}px`],
  ['tab-indicator', `${TabTokens.indicatorHeight}px`],
  ['tab-icon-gap', `${TabTokens.iconGap}px`],
  ['header-px', `${HeaderTokens.paddingHorizontal}px`],
  ['header-py', `${HeaderTokens.paddingVertical}px`],
  ['header-action', `${HeaderTokens.actionButtonSize}px`],
  ['auth-rule-w', `${AuthTokens.accentRuleWidth}px`],
  ['auth-rule-h', `${AuthTokens.accentRuleHeight}px`],
  ['auth-rule-mb', `${AuthTokens.accentRuleMarginBottom}px`],
];

const radiusEntries = [
  ...Object.entries(Radius).map(([key, value]) => [key, `${value}px`]),
  ['card', `${CardTokens.borderRadius}px`],
  ['input', `${InputTokens.borderRadius}px`],
  ['button', `${ButtonTokens.borderRadius}px`],
  ['button-compact', `${ButtonTokens.compactBorderRadius}px`],
  ['sheet', `${ModalTokens.sheetRadius}px`],
  ['dialog', `${ModalTokens.dialogRadius}px`],
  ['auth-rule', `${AuthTokens.accentRuleRadius}px`],
];

const containerEntries = [
  ['dialog', `${ModalTokens.maxWidthDialog}px`],
  ['sheet-web', `${ModalTokens.maxWidthSheetWeb}px`],
  ['content', `${MaxContentWidth}px`],
  ['auth-subtitle', `${AuthTokens.subtitleMaxWidth}px`],
];

const lines = [
  '/* GENERATED FILE — DO NOT EDIT DIRECTLY.',
  ' * Source of truth: src/constants/tokens.ts',
  ' * Regenerate with: npm run tokens:generate',
  ' */',
  '',
  '@theme {',
  '  /* Semantic Colors (light defaults; overridden per theme in @layer theme) */',
  ...Object.entries(lightColors).map(([key, value]) => `  --color-${key}: ${value};`),
  '',
  '  /* Typography */',
  ...Object.entries(Typography).flatMap(([key, style]) => {
    const name = toKebab(key);
    return [
      `  --text-${name}: ${style.fontSize}px;`,
      `  --text-${name}--line-height: ${style.lineHeight}px;`,
      `  --text-${name}--font-weight: ${style.fontWeight};`,
    ];
  }),
  '',
  '  /* Spacing & Component Sizing */',
  ...spacingEntries.map(([key, value]) => `  --spacing-${key}: ${value};`),
  '',
  '  /* Border Radius */',
  ...radiusEntries.map(([key, value]) => `  --radius-${key}: ${value};`),
  '',
  '  /* Container Max Widths */',
  ...containerEntries.map(([key, value]) => `  --container-${key}: ${value};`),
  '',
  '  /* Shadows */',
  ...Object.entries(Shadows).map(([key, shadow]) => `  --shadow-${key}: ${shadowToCss(shadow)};`),
  '}',
  '',
  '@layer theme {',
  '  :root {',
  '    @variant light {',
  ...Object.entries(lightColors).map(([key, value]) => `      --color-${key}: ${value};`),
  '    }',
  '',
  '    @variant dark {',
  ...Object.entries(darkColors).map(([key, value]) => `      --color-${key}: ${value};`),
  '    }',
  '  }',
  '}',
  '',
  '/* Border Width & Opacity Utilities */',
  `@utility border-hairline {`,
  `  border-width: ${BorderWidths.hairline}px;`,
  `}`,
  '',
  `@utility border-medium {`,
  `  border-width: ${BorderWidths.medium}px;`,
  `}`,
  '',
  `@utility border-strong {`,
  `  border-width: ${BorderWidths.strong}px;`,
  `}`,
  '',
  `@utility border-b-tab {`,
  `  border-bottom-width: ${TabTokens.borderBottomWidth}px;`,
  `}`,
  '',
  `@utility opacity-disabled {`,
  `  opacity: ${OpacityTokens.disabled};`,
  `}`,
  '',
  `@utility opacity-pressed {`,
  `  opacity: ${OpacityTokens.pressed};`,
  `}`,
  '',
];

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, lines.join('\n'), 'utf8');
console.log(`Generated ${path.relative(rootDir, outputPath)} from ${path.relative(rootDir, tokensPath)}`);
