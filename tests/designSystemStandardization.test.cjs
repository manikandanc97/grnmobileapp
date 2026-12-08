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

test('Design System [Tokens]: theme.ts exports complete centralized tokens and 4dp spacing scale', () => {
  const theme = readSrc('src/constants/theme.ts');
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
    assert.ok(theme.includes(`export const ${token}`), `theme.ts must export ${token}`);
  }
  assert.ok(theme.includes('smd: 12'), 'Spacing must include 12dp (smd)');
  assert.ok(theme.includes('mdl: 20'), 'Spacing must include 20dp (mdl)');
  assert.ok(theme.includes('xxl: 40'), 'Spacing must include 40dp (xxl)');
  assert.ok(theme.includes('formLabel:'), 'Typography must include formLabel');
  assert.ok(theme.includes('screenHeading:'), 'Typography must include screenHeading');
  assert.ok(theme.includes('financialLarge:'), 'Typography must include financialLarge');
  assert.ok(theme.includes("primary: '#0F5D71'"), 'Brand primary must be #0F5D71');
  assert.ok(theme.includes("accent: '#CB863F'"), 'Brand accent must be #CB863F');
  assert.ok(theme.includes("background: '#F8F7F4'"), 'Background must be #F8F7F4');
  assert.ok(theme.includes("selectedBg: '#E7F0F2'"), 'Selected background must be #E7F0F2');
  assert.ok(!theme.includes('brandSecondary'), 'Redundant brandSecondary token must be removed');
});

test('Design System [Inputs]: TextField, SelectField, DateField, SearchBar, and UiStyles use InputTokens.minHeight (48dp)', () => {
  const theme = readSrc('src/constants/theme.ts');
  assert.match(theme, /InputTokens\s*=\s*\{[\s\S]*?minHeight:\s*48/);

  for (const rel of [
    'src/components/ui/TextField.tsx',
    'src/components/ui/SelectField.tsx',
    'src/components/ui/DateField.tsx',
    'src/components/ui/SearchBar.tsx',
    'src/constants/uiStyles.ts',
  ]) {
    const src = readSrc(rel);
    assert.ok(src.includes('InputTokens.minHeight'), `${rel} must use InputTokens.minHeight`);
  }
});

test('Design System [Modals & Action Bars]: Screens reuse shared BottomSheetModal and BottomActionBar', () => {
  for (const rel of [
    'src/components/dashboard/OverviewSection.tsx',
    'src/app/(app)/sites/index.tsx',
    'src/app/(app)/reports.tsx',
    'src/components/account/AccountBottomSheet.tsx',
  ]) {
    const src = readSrc(rel);
    assert.ok(src.includes('<BottomSheetModal'), `${rel} must use shared BottomSheetModal`);
  }

  for (const rel of [
    'src/app/(app)/sites/index.tsx',
    'src/app/(app)/materials/index.tsx',
    'src/app/(app)/expenses/index.tsx',
    'src/app/(app)/cash-book/index.tsx',
    'src/app/(app)/sites/[id].tsx',
    'src/app/(app)/reports.tsx',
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
    'src/app/(app)/index.tsx',
    'src/app/(app)/sites/index.tsx',
    'src/app/(app)/sites/[id].tsx',
    'src/app/(app)/materials/index.tsx',
    'src/app/(app)/labor/index.tsx',
    'src/app/(app)/labor/weekly.tsx',
    'src/app/(app)/expenses/index.tsx',
    'src/app/(app)/cash-book/index.tsx',
    'src/app/(app)/reports.tsx',
    'src/app/(app)/search.tsx',
    'src/app/(app)/settings.tsx',
    'src/app/(app)/more/profile.tsx',
    'src/app/(app)/more/notifications.tsx',
    'src/app/(app)/more/about.tsx',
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
    ['src/app/(app)/index.tsx', 'DashboardSkeleton', /!refreshing && !metrics/],
    ['src/app/(app)/sites/index.tsx', 'SitesListSkeleton', /loading && !refreshing && sites\.length === 0/],
    ['src/components/materials/MaterialsModuleContent.tsx', 'MaterialsListSkeleton', /loading &&[\s\S]*?!refreshing &&/],
    ['src/app/(app)/labor/index.tsx', 'DailyLabourSkeleton', /sitesLoading && activeSites\.length === 0/],
    ['src/app/(app)/labor/weekly.tsx', 'WeeklySalarySkeleton', /loading && !refreshing/],
    ['src/app/(app)/expenses/index.tsx', 'ExpensesListSkeleton', /loading && !refreshing && expenses\.length === 0/],
    ['src/app/(app)/cash-book/index.tsx', 'CashBookSkeleton', /loading && transactions\.length === 0/],
    ['src/app/(app)/reports.tsx', 'ReportsSkeleton', /loading && !refreshing/],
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
    ['src/components/sites/details/SiteCostCashTab.tsx', 'SiteCostCashTabSkeleton'],
    ['src/components/sites/details/SiteRatesTab.tsx', 'SiteRatesTabSkeleton'],
    ['src/app/(app)/materials/[id].tsx', 'MaterialDetailsSkeleton'],
    ['src/app/(app)/expenses/[id].tsx', 'ExpenseDetailsSkeleton'],
    ['src/app/(app)/search.tsx', 'SearchResultsSkeleton'],
    ['src/app/(app)/more/notifications.tsx', 'NotificationsSkeleton'],
    ['src/app/(app)/more/profile.tsx', 'ProfileSkeleton'],
    ['src/components/forms/SiteForm.tsx', 'SiteFormSkeleton'],
    ['src/components/forms/MaterialForm.tsx', 'MaterialFormSkeleton'],
    ['src/components/forms/ExpenseForm.tsx', 'ExpenseFormSkeleton'],
    ['src/components/forms/CashTransactionForm.tsx', 'CashBookFormSkeleton'],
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
