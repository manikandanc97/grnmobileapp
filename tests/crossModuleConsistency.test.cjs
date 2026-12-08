'use strict';

/**
 * Cross-Module UI Consistency & Shared Component Refactoring Regression Tests
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function exists(relPath) {
  return fs.existsSync(path.join(ROOT, relPath));
}

test('Cross-Module [Materials]: Standalone and Site Details share MaterialsModuleContent with Stock, Purchases, and Movements tabs', () => {
  const standalone = readSrc('src/app/(app)/materials/index.tsx');
  const siteTab = readSrc('src/components/sites/details/SiteMaterialsTab.tsx');
  const shared = readSrc('src/components/materials/MaterialsModuleContent.tsx');
  const movementModal = readSrc('src/components/materials/StockMovementModal.tsx');

  assert.ok(standalone.includes('<MaterialsModuleContent'), 'Standalone Materials must use MaterialsModuleContent');
  assert.ok(siteTab.includes('<MaterialsModuleContent'), 'SiteMaterialsTab must use MaterialsModuleContent');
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

test('Cross-Module [Expenses & Cash Book]: SiteCostCashTab reuses CashTransactionCard, ExpenseCard, and EmptyState', () => {
  const siteCostTab = readSrc('src/components/sites/details/SiteCostCashTab.tsx');
  const siteDetails = readSrc('src/app/(app)/sites/[id].tsx');
  const cashAdd = readSrc('src/app/(app)/cash-book/add.tsx');
  const cashEdit = readSrc('src/app/(app)/cash-book/edit.tsx');
  const cashForm = readSrc('src/components/forms/CashTransactionForm.tsx');

  assert.ok(siteCostTab.includes('<CashTransactionCard'), 'SiteCostCashTab must use shared CashTransactionCard');
  assert.ok(siteCostTab.includes('<ExpenseCard'), 'SiteCostCashTab must use shared ExpenseCard');
  assert.ok(siteCostTab.includes('<EmptyState'), 'SiteCostCashTab must use shared EmptyState');
  assert.ok(siteCostTab.includes('isSiteReadOnly'), 'SiteCostCashTab must respect completed-site read-only restrictions');

  assert.ok(cashAdd.includes('<CashTransactionForm'), 'cash-book/add.tsx must use shared CashTransactionForm');
  assert.ok(cashEdit.includes('<CashTransactionForm'), 'cash-book/edit.tsx must use shared CashTransactionForm');
  assert.ok(cashForm.includes('<FormScreen'), 'CashTransactionForm must use shared FormScreen');
  assert.ok(cashForm.includes('<BottomActionBar'), 'CashTransactionForm must use shared BottomActionBar');

  assert.ok(siteDetails.includes("pathname: '/(app)/materials/add'"), 'Site Details must route to shared Add Material form');
  assert.ok(siteDetails.includes("pathname: '/(app)/materials/edit'"), 'Site Details must route to shared Edit Material form');
  assert.ok(siteDetails.includes("pathname: '/(app)/expenses/add'"), 'Site Details must route to shared Add Expense form');
  assert.ok(siteDetails.includes("pathname: '/(app)/expenses/edit'"), 'Site Details must route to shared Edit Expense form');
  assert.ok(siteDetails.includes("pathname: '/(app)/cash-book/add'"), 'Site Details must route to shared Add Cash form');
  assert.ok(siteDetails.includes("pathname: '/(app)/cash-book/edit'"), 'Site Details must route to shared Edit Cash form');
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
    'src/app/(app)/cash-book/index.tsx',
    'src/app/(app)/sites/index.tsx',
    'src/app/(app)/sites/[id].tsx',
  ]) {
    const src = readSrc(rel);
    assert.ok(src.includes('<BottomActionBar'), `${rel} must use BottomActionBar`);
    assert.ok(!src.includes('<FloatingActionButton'), `${rel} must not use FloatingActionButton`);
  }

  for (const rel of [
    'src/app/(app)/materials/index.tsx',
    'src/app/(app)/expenses/index.tsx',
    'src/app/(app)/cash-book/index.tsx',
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
