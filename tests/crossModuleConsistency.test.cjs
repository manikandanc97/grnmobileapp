'use strict';

/**
 * Cross-Module UI Consistency & Shared Component Refactoring Regression Tests
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = process.cwd();

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function exists(relPath) {
  return fs.existsSync(path.join(ROOT, relPath));
}

test('Cross-Module [Materials]: Standalone Materials shares MaterialsModuleContent with Stock, Purchases, and Movements tabs', () => {
  const standalone = readSrc('src/app/(app)/materials/index.tsx');
  const shared = readSrc('src/components/materials/MaterialsModuleContent.tsx');
  const movementModal = readSrc('src/components/materials/StockMovementModal.tsx');

  assert.ok(standalone.includes('<MaterialsModuleContent'), 'Standalone Materials must use MaterialsModuleContent');
  assert.ok(shared.includes("key: 'stock'"), 'MaterialsModuleContent must include stock tab');
  assert.ok(shared.includes("key: 'history'"), 'MaterialsModuleContent must include purchases history tab');
  assert.ok(shared.includes("key: 'movements'"), 'MaterialsModuleContent must include movements tab');
  assert.ok(shared.includes('<SearchBar'), 'MaterialsModuleContent must use shared SearchBar');
  assert.ok(shared.includes('<CategoryFilterBar'), 'MaterialsModuleContent must use shared CategoryFilterBar');
  assert.ok(shared.includes('<StockMovementModal'), 'MaterialsModuleContent must use shared StockMovementModal');
  assert.ok(shared.includes('variant="adaptive"'), 'MaterialsModuleContent must use adaptive AppTabs to prevent truncation');
  assert.ok(movementModal.includes("'USAGE', 'RETURN', 'ADJUSTMENT'"), 'StockMovementModal must support USAGE, RETURN, ADJUSTMENT');
});

test('Cross-Module [Labour]: Standalone and Site Details share DateSelectorBar, AppTabs, and EmptyState', () => {
  const topControls = readSrc('src/components/labor/LabourTopControls.tsx');
  const siteLabourTab = readSrc('src/components/sites/details/SiteLabourTab.tsx');
  const siteLabourModal = readSrc('src/components/sites/details/SiteLabourModal.tsx');
  const dateBar = readSrc('src/components/ui/DateSelectorBar.tsx');

  assert.ok(topControls.includes('<DateSelectorBar'), 'LabourTopControls must use shared DateSelectorBar');
  assert.ok(siteLabourTab.includes('<DateSelectorBar'), 'SiteLabourTab must use shared DateSelectorBar');
  assert.ok(siteLabourTab.includes('<EmptyState'), 'SiteLabourTab must use shared EmptyState');
  assert.ok(siteLabourTab.includes('<LabourIllustration'), 'SiteLabourTab must render worker role illustrations');
  assert.ok(siteLabourModal.includes('<AppTabs'), 'SiteLabourModal must use shared AppTabs for trade selection');
  assert.ok(dateBar.includes('TouchTargets.min'), 'DateSelectorBar must enforce >=48dp touch targets');
});

test('Cross-Module [Accounts]: SiteAccountsTab reuses shared ledger, empty/error states, and SiteQuickExpenseModal', () => {
  const siteAccountsTab = readSrc('src/components/sites/details/SiteAccountsTab.tsx');
  const ledgerRow = readSrc('src/components/sites/details/SiteAccountLedgerRow.tsx');
  const siteDetails = readSrc('src/app/(app)/sites/[id].tsx');
  const sitesTab = readSrc('src/app/(app)/(tabs)/sites.tsx');

  assert.ok(siteAccountsTab.includes('<SiteAccountLedgerRow'), 'SiteAccountsTab must use shared SiteAccountLedgerRow');
  assert.ok(siteAccountsTab.includes('<EmptyState'), 'SiteAccountsTab must use shared EmptyState');
  assert.ok(siteAccountsTab.includes('<ErrorState'), 'SiteAccountsTab must use shared ErrorState');
  assert.ok(siteAccountsTab.includes('<SearchBar'), 'SiteAccountsTab must use shared SearchBar');
  assert.ok(siteAccountsTab.includes('isSiteReadOnly'), 'SiteAccountsTab must respect completed-site read-only restrictions');

  assert.ok(ledgerRow.includes('getLedgerEntryPresentation'), 'SiteAccountLedgerRow must use getLedgerEntryPresentation for legacy/read-only compatibility');
  assert.ok(ledgerRow.includes('isSiteReadOnly'), 'SiteAccountLedgerRow must respect completed-site read-only restrictions');

  assert.ok(siteDetails.includes('<SiteAccountsTab'), 'Site Details must render unified SiteAccountsTab');
  assert.ok(siteDetails.includes('<SiteQuickExpenseModal'), 'Site Details must render SiteQuickExpenseModal for expense creation/editing');
  assert.ok(siteDetails.includes("pathname: '/(app)/sites/site-payment'"), 'Site Details must route site payments to site-payment');
  assert.ok(siteDetails.includes("pathname: '/(app)/labor/weekly'"), 'Site Details must route weekly salary to /(app)/labor/weekly');
  assert.ok(!siteDetails.includes("pathname: '/(app)/sites/quick-expense'"), 'Site Details must not route to obsolete quick-expense route');
  assert.ok(!siteDetails.includes('SiteCostCashTab'), 'Site Details must not reference obsolete SiteCostCashTab');

  assert.ok(sitesTab.includes("pathname: '/(app)/sites/[id]'"), 'Sites tab must navigate to /(app)/sites/[id]');
  assert.ok(sitesTab.includes("pathname: '/(app)/sites/edit'"), 'Sites tab must navigate to /(app)/sites/edit');
});

test('Cross-Module [Forms & Context Locking]: MaterialForm and ExpenseForm support lockSite from Site Details', () => {
  const matForm = readSrc('src/components/forms/MaterialForm.tsx');
  const expForm = readSrc('src/components/forms/ExpenseForm.tsx');
  const matEdit = readSrc('src/app/(app)/materials/edit.tsx');
  const expEdit = readSrc('src/app/(app)/expenses/edit.tsx');

  assert.ok(matForm.includes('lockSite'), 'MaterialForm must support lockSite');
  assert.ok(expForm.includes('lockSite'), 'ExpenseForm must support lockSite');
  assert.ok(matEdit.includes('lockSite'), 'materials/edit.tsx must forward lockSite param');
  assert.ok(expEdit.includes('lockSite'), 'expenses/edit.tsx must forward lockSite param');
});

test('Cross-Module [Primary Actions & Cleanup]: Consistent BottomActionBar, completed-site guards, and obsolete files removed', () => {
  for (const rel of [
    'src/app/(app)/materials/index.tsx',
    'src/app/(app)/expenses/index.tsx',
    'src/app/(app)/(tabs)/sites.tsx',
    'src/app/(app)/sites/[id].tsx',
  ]) {
    const src = readSrc(rel);
    assert.ok(src.includes('<BottomActionBar'), `${rel} must use BottomActionBar`);
    assert.ok(!src.includes('<FloatingActionButton'), `${rel} must not use FloatingActionButton`);
  }

  for (const rel of [
    'src/app/(app)/materials/index.tsx',
    'src/app/(app)/expenses/index.tsx',
  ]) {
    const src = readSrc(rel);
    assert.ok(src.includes('isSiteReadOnly'), `${rel} must restrict primary add actions on Completed sites`);
  }

  for (const obsolete of [
    'src/components/sites/details/SiteMaterialModal.tsx',
    'src/components/sites/details/SiteExpenseModal.tsx',
    'src/components/sites/details/SiteCashModal.tsx',
    'src/components/ui/FloatingActionButton.tsx',
  ]) {
    assert.equal(exists(obsolete), false, `Obsolete file ${obsolete} should be removed`);
  }
});

test('Cross-Module [Shared UI]: SearchBar supports automatic clear fallback and AppTabs supports adaptive variant', () => {
  const searchBar = readSrc('src/components/ui/SearchBar.tsx');
  const appTabs = readSrc('src/components/ui/AppTabs.tsx');

  assert.ok(searchBar.includes("onClear ?? (() => onChangeText(''))"), 'SearchBar must provide clear fallback when onClear is omitted');
  assert.ok(appTabs.includes("'adaptive'"), 'AppTabs must support adaptive variant');
  assert.ok(appTabs.includes('adaptiveScrollContent'), 'AppTabs must stretch adaptive tabs across container width when space allows');
});
