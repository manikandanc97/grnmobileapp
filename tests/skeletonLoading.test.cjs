const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('Skeleton system exports all shared primitives and respects reduced motion + unmount cleanup', () => {
  const src = read('src/components/ui/LoadingSkeleton.tsx');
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
    ['src/app/(app)/materials/index.tsx', 'MaterialsListSkeleton', /loading && !refreshing && materials\.length === 0/],
    ['src/app/(app)/labor/index.tsx', 'DailyLabourSkeleton', /sitesLoading && activeSites\.length === 0/],
    ['src/app/(app)/labor/weekly.tsx', 'WeeklySalarySkeleton', /loading && !refreshing/],
    ['src/app/(app)/expenses/index.tsx', 'ExpensesListSkeleton', /loading && !refreshing && expenses\.length === 0/],
    ['src/app/(app)/cash-book/index.tsx', 'CashBookSkeleton', /loading && transactions\.length === 0/],
    ['src/app/(app)/reports.tsx', 'ReportsSkeleton', /loading && !refreshing/],
  ];

  for (const [file, skeletonName, guardRegex] of checks) {
    const src = read(file);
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
    ['src/components/sites/details/SiteMaterialsTab.tsx', 'SiteMaterialsTabSkeleton'],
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
    ['src/app/(app)/cash-book/edit.tsx', 'CashBookFormSkeleton'],
    ['src/app/(app)/expenses/add.tsx', 'ExpenseFormSkeleton'],
    ['src/app/(app)/materials/add.tsx', 'MaterialFormSkeleton'],
  ];

  for (const [file, skeletonName] of checks) {
    const src = read(file);
    assert.ok(src.includes(skeletonName), `${file} should render ${skeletonName}`);
    assert.doesNotMatch(src, /<LoadingSkeleton\s+type="card"/, `${file} should not use generic card skeletons`);
  }

  // Notifications & Edit forms must no longer show full-screen ActivityIndicator
  assert.doesNotMatch(read('src/app/(app)/more/notifications.tsx'), /<ActivityIndicator/);
  assert.doesNotMatch(read('src/components/forms/MaterialForm.tsx'), /<ActivityIndicator/);
  assert.doesNotMatch(read('src/components/forms/ExpenseForm.tsx'), /<ActivityIndicator/);
  assert.doesNotMatch(read('src/components/forms/SiteForm.tsx'), /Loading site details\.\.\./);
});
