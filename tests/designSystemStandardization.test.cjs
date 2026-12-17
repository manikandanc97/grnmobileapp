'use strict';

/**
 * Design System Standardization & UI Consistency Regression Tests
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('Design System [Tokens]: theme.ts & tokens.ts export complete centralized tokens and 4dp spacing scale', () => {
  const theme = readSrc('src/constants/theme.ts');
  const tokens = readSrc('src/constants/tokens.ts');
  for (const token of [
    'InputTokens',
    'CardTokens',
    'ModalTokens',
    'HeaderTokens',
    'LayoutTokens',
    'BorderWidths',
    'OpacityTokens',
    'ButtonTokens',
    'TabTokens',
    'TouchTargets',
  ]) {
    assert.ok(theme.includes(token), `theme.ts must re-export ${token}`);
    assert.ok(tokens.includes(`export const ${token}`), `tokens.ts must export ${token}`);
  }
  assert.ok(tokens.includes('smd: 12'), 'Spacing must include 12dp (smd)');
  assert.ok(tokens.includes('mdl: 20'), 'Spacing must include 20dp (mdl)');
  assert.ok(tokens.includes('xxl: 40'), 'Spacing must include 40dp (xxl)');
  assert.ok(tokens.includes('formLabel:'), 'Typography must include formLabel');
  assert.ok(tokens.includes('screenHeading:'), 'Typography must include screenHeading');
  assert.ok(tokens.includes('financialLarge:'), 'Typography must include financialLarge');
  assert.ok(tokens.includes("primary: '#0F5D71'"), 'Brand primary must be #0F5D71');
  assert.ok(tokens.includes("accent: '#CB863F'"), 'Brand accent must be #CB863F');
  assert.ok(tokens.includes("background: '#F8F7F4'"), 'Background must be #F8F7F4');
  assert.ok(tokens.includes("selectedBg: '#E7F0F2'"), 'Selected background must be #E7F0F2');
  assert.ok(!tokens.includes('brandSecondary'), 'Redundant brandSecondary token must be removed');
});

test('Design System [Inputs]: TextField, SelectField, DateField, SearchBar, and UiStyles use InputTokens.minHeight (48dp)', () => {
  const tokens = readSrc('src/constants/tokens.ts');
  assert.match(tokens, /InputTokens\s*=\s*\{[\s\S]*?minHeight:\s*48/);

  for (const rel of [
    'src/components/ui/TextField.tsx',
    'src/components/ui/SelectField.tsx',
    'src/components/ui/DateField.tsx',
    'src/components/ui/SearchBar.tsx',
    'src/constants/uiStyles.ts',
  ]) {
    const src = readSrc(rel);
    assert.ok(
      src.includes('InputTokens.minHeight') || src.includes('min-h-input'),
      `${rel} must use InputTokens.minHeight or min-h-input`
    );
  }
});

test('Design System [Modals & Action Bars]: Screens reuse shared BottomSheetModal and BottomActionBar', () => {
  for (const rel of [
    'src/app/(app)/(tabs)/sites.tsx',
    'src/app/(app)/(tabs)/reports.tsx',
    'src/components/account/AccountBottomSheet.tsx',
  ]) {
    const src = readSrc(rel);
    assert.ok(src.includes('<BottomSheetModal'), `${rel} must use shared BottomSheetModal`);
  }

  for (const rel of [
    'src/app/(app)/(tabs)/sites.tsx',
    'src/app/(app)/materials/index.tsx',
    'src/app/(app)/expenses/index.tsx',
    'src/app/(app)/sites/[id].tsx',
    'src/app/(app)/(tabs)/reports.tsx',
  ]) {
    const src = readSrc(rel);
    assert.ok(src.includes('<BottomActionBar'), `${rel} must use shared BottomActionBar`);
  }
});

test('Design System [Colors]: No hardcoded hex colors in app routes or root layout', () => {
  const routesToCheck = [
    'src/app/_layout.tsx',
    'src/app/(auth)/index.tsx',
    'src/app/(auth)/verify-otp.tsx',
    'src/app/(app)/(tabs)/index.tsx',
    'src/app/(app)/(tabs)/sites.tsx',
    'src/app/(app)/(tabs)/reports.tsx',
    'src/app/(app)/(tabs)/search.tsx',
    'src/app/(app)/sites/[id].tsx',
    'src/app/(app)/materials/index.tsx',
    'src/app/(app)/labor/index.tsx',
    'src/app/(app)/labor/weekly.tsx',
    'src/app/(app)/expenses/index.tsx',
    'src/app/(app)/search.tsx',
    'src/app/(app)/more/notifications.tsx',
  ];

  for (const rel of routesToCheck) {
    const src = readSrc(rel);
    const matches = src.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
    assert.equal(matches.length, 0, `${rel} must not contain hardcoded hex colors (found: ${matches.join(', ')})`);
  }
});

test('Skeleton system exports all shared primitives and respects reduced motion + unmount cleanup', () => {
  const src = readSrc('src/components/ui/LoadingSkeleton.tsx');
  for (const name of [
    'SkeletonBlock',
    'SkeletonText',
    'SkeletonCircle',
    'SkeletonImage',
    'SkeletonCard',
    'SkeletonListItem',
    'LoadingSkeleton',
  ]) {
    assert.match(src, new RegExp(`export function ${name}\\b`), `Missing ${name}`);
  }
  assert.match(src, /AccessibilityInfo\.isReduceMotionEnabled/, 'Must check reduced motion');
  assert.match(src, /reduceMotionChanged/, 'Must listen to reduceMotionChanged');
  assert.match(src, /stopSharedPulse\(\)/, 'Must stop shared pulse on unmount/reduced-motion');
});

test('Core screens use screen-specific skeletons and preserve cached content during refresh', () => {
  const checks = [
    ['src/app/(app)/(tabs)/index.tsx', 'DashboardSkeleton', /!refreshing && !metrics/],
    ['src/app/(app)/(tabs)/sites.tsx', 'SitesListSkeleton', /loading && !refreshing && sites\.length === 0/],
    ['src/components/materials/MaterialsModuleContent.tsx', 'MaterialsListSkeleton', /loading &&[\s\S]*?!refreshing &&/],
    ['src/app/(app)/labor/index.tsx', 'DailyLabourSkeleton', /sitesLoading && activeSites\.length === 0/],
    ['src/app/(app)/labor/weekly.tsx', 'WeeklySalarySkeleton', /loading && !refreshing/],
    ['src/app/(app)/expenses/index.tsx', 'ExpensesListSkeleton', /loading && !refreshing && expenses\.length === 0/],
    ['src/app/(app)/(tabs)/reports.tsx', 'ReportsSkeleton', /loading && !refreshing/],
  ];

  for (const [file, skeletonName, guardRegex] of checks) {
    const src = readSrc(file);
    assert.ok(src.includes(skeletonName), `${file} should render ${skeletonName}`);
    assert.match(src, guardRegex, `${file} should guard skeleton visibility properly`);
    assert.doesNotMatch(src, /<LoadingSkeleton\s+type="card"/, `${file} should not use generic card skeletons`);
  }
});

test('Detail, search, notifications, profile, and form screens replace generic spinners/cards with specific skeletons', () => {
  const checks = [
    ['src/app/(app)/sites/[id].tsx', 'SiteDetailsSkeleton'],
    ['src/components/sites/details/SiteOverviewTab.tsx', 'SiteSpendingChartSkeleton'],
    ['src/components/sites/details/SiteLabourTab.tsx', 'SiteLabourTabSkeleton'],
    ['src/components/materials/MaterialsModuleContent.tsx', 'SiteMaterialsTabSkeleton'],
    ['src/components/sites/details/SiteAccountsTab.tsx', 'SiteCostCashTabSkeleton'],
    ['src/app/(app)/materials/[id].tsx', 'MaterialDetailsSkeleton'],
    ['src/app/(app)/expenses/[id].tsx', 'ExpenseDetailsSkeleton'],
    ['src/components/search/SmartSearchView.tsx', 'SearchResultsSkeleton'],
    ['src/app/(app)/more/notifications.tsx', 'NotificationsSkeleton'],
    ['src/components/forms/SiteForm.tsx', 'SiteFormSkeleton'],
    ['src/components/forms/MaterialForm.tsx', 'MaterialFormSkeleton'],
    ['src/components/forms/ExpenseForm.tsx', 'ExpenseFormSkeleton'],
    ['src/app/(app)/expenses/add.tsx', 'ExpenseFormSkeleton'],
    ['src/app/(app)/materials/add.tsx', 'MaterialFormSkeleton'],
  ];

  for (const [file, skeletonName] of checks) {
    const src = readSrc(file);
    assert.ok(src.includes(skeletonName), `${file} should render ${skeletonName}`);
    assert.doesNotMatch(src, /<LoadingSkeleton\s+type="card"/, `${file} should not use generic card skeletons`);
  }

  assert.doesNotMatch(readSrc('src/app/(app)/more/notifications.tsx'), /<ActivityIndicator/);
  assert.doesNotMatch(readSrc('src/components/forms/MaterialForm.tsx'), /<ActivityIndicator/);
  assert.doesNotMatch(readSrc('src/components/forms/ExpenseForm.tsx'), /<ActivityIndicator/);
  assert.doesNotMatch(readSrc('src/components/forms/SiteForm.tsx'), /Loading site details\.\.\./);
});
