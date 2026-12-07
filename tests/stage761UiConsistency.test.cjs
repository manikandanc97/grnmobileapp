'use strict';

/**
 * Stage 7.6.1 – UI Consistency, Global Sync State, Shared Tabs & Button System Regression Tests
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('Stage 7.6.1 [Sync]: OfflineSyncProvider is mounted at root and guards hydration, account switch & stale async responses', () => {
  const rootLayout = readSrc('src/app/_layout.tsx');
  assert.ok(rootLayout.includes('OfflineSyncProvider'), 'RootLayout must mount OfflineSyncProvider');

  const provider = readSrc('src/providers/OfflineSyncProvider.tsx');
  assert.ok(provider.includes('refreshSeqRef'), 'OfflineSyncProvider must guard against stale async responses');
  assert.ok(provider.includes('activeUserIdRef'), 'OfflineSyncProvider must track active userId across async calls');
  assert.ok(provider.includes('hydratedUserId === userId'), 'OfflineSyncProvider must bind hydration to current userId');
  assert.ok(provider.includes('authRequiredUserId === userId'), 'OfflineSyncProvider must scope authRequired to current userId');

  const hook = readSrc('src/hooks/useOfflineSync.ts');
  assert.ok(hook.includes('OfflineSyncContext'), 'useOfflineSync must consume global OfflineSyncContext');
});

test('Stage 7.6.1 [Sync]: OfflineIndicator does not flash failed-sync banner before hydration or while syncing', () => {
  const indicator = readSrc('src/components/ui/OfflineIndicator.tsx');
  assert.ok(indicator.includes('hydrated &&'), 'OfflineIndicator must gate sync alerts on hydrated');
  assert.ok(indicator.includes('else if (isSyncing)'), 'OfflineIndicator must prioritize isSyncing over stale failedCount');
  assert.ok(indicator.includes('Typography.buttonCompact'), 'OfflineIndicator action button must use Typography.buttonCompact');
});

test('Stage 7.6.1 [Sync]: Screens render OfflineIndicator without isCached-only gating', () => {
  const screens = [
    'src/app/(app)/index.tsx',
    'src/app/(app)/sites/index.tsx',
    'src/app/(app)/sites/[id].tsx',
    'src/app/(app)/materials/index.tsx',
    'src/app/(app)/labor/index.tsx',
    'src/app/(app)/expenses/index.tsx',
    'src/app/(app)/cash-book/index.tsx',
  ];
  for (const rel of screens) {
    const src = readSrc(rel);
    assert.ok(src.includes('<OfflineIndicator'), `${rel} must render OfflineIndicator`);
    assert.ok(!/\{(?:form\.)?isCached\s*&&\s*<OfflineIndicator/.test(src), `${rel} must not hide genuine sync alerts behind isCached`);
  }
});

test('Stage 7.6.1 [Tabs]: Shared AppTabs component is used across all horizontal tab screens', () => {
  const appTabs = readSrc('src/components/ui/AppTabs.tsx');
  assert.ok(appTabs.includes('accessibilityRole="tablist"'), 'AppTabs must expose tablist role');
  assert.ok(appTabs.includes('accessibilityRole="tab"'), 'AppTabs must expose tab role');
  assert.ok(appTabs.includes('TabTokens.minHeight'), 'AppTabs must enforce TabTokens.minHeight');
  assert.ok(appTabs.includes("variant === 'scrollable'"), 'AppTabs must support scrollable variant');

  const tabConsumers = [
    'src/app/(app)/sites/[id].tsx',
    'src/components/sites/details/SiteMaterialsTab.tsx',
    'src/app/(app)/materials/index.tsx',
    'src/components/labor/LabourTopControls.tsx',
    'src/app/(app)/cash-book/index.tsx',
    'src/app/(app)/reports.tsx',
    'src/app/(app)/search.tsx',
    'src/app/(app)/more/notifications.tsx',
  ];
  for (const rel of tabConsumers) {
    const src = readSrc(rel);
    assert.ok(src.includes('<AppTabs'), `${rel} must use shared AppTabs component`);
  }
});

test('Stage 7.6.1 [Buttons]: Design tokens, AppButton, Auth buttons, and Dialogs use unified button typography and 48dp touch targets', () => {
  const theme = readSrc('src/constants/theme.ts');
  assert.ok(theme.includes('min: 48'), 'TouchTargets.min must be 48dp');
  assert.ok(theme.includes("button: { fontSize: 14, lineHeight: 20, fontWeight: '600'"), 'Typography.button must be 14sp / 600');
  assert.ok(theme.includes("buttonCompact: { fontSize: 13, lineHeight: 18, fontWeight: '600'"), 'Typography.buttonCompact must be 13sp / 600');

  const btn = readSrc('src/components/ui/Button.tsx');
  assert.ok(btn.includes('export function AppButton'), 'Button.tsx must export AppButton');
  assert.ok(btn.includes('export const Button = AppButton'), 'Button.tsx must preserve Button alias');
  assert.ok(btn.includes('ButtonTokens.standardHeight'), 'AppButton must use ButtonTokens.standardHeight');
  assert.ok(btn.includes('COMPACT_HIT_SLOP'), 'Compact AppButton must preserve >=48dp touch target via hitSlop');

  for (const rel of [
    'src/components/auth/PrimaryButton.tsx',
    'src/components/auth/GoogleButton.tsx',
    'src/components/actions/ConfirmDeleteDialog.tsx',
    'src/components/auth/SignOutConfirmDialog.tsx',
  ]) {
    const src = readSrc(rel);
    assert.ok(src.includes('Typography.button'), `${rel} must use Typography.button`);
  }
});

test('Stage 7.6.1 [Loading]: SiteOverviewTab does not show misleading remaining budget while budgetLoading is true', () => {
  const overview = readSrc('src/components/sites/details/SiteOverviewTab.tsx');
  assert.ok(
    overview.includes("budgetLoading || !budgetSummary ? (\n                  <Text style={styles.financeMainValueHighlight}>—</Text>"),
    'SiteOverviewTab must show placeholder instead of remainingBudget while budgetLoading is true',
  );
});
