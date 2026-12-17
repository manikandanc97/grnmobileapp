const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

const MIGRATED_FILES = [
  'src/app/(app)/sites/[id].tsx',
  'src/components/sites/SiteCoverImage.tsx',
  'src/components/sites/SiteSpendingChart.tsx',
  'src/components/sites/details/SiteOverviewTab.tsx',
  'src/components/sites/details/SiteAccountsTab.tsx',
  'src/components/sites/details/SiteAccountLedgerRow.tsx',
  'src/components/sites/details/SiteLabourTab.tsx',
];

test('Phase 6: migrated Site Details files remove static StyleSheet and Colors.light/dark', () => {
  for (const file of MIGRATED_FILES) {
    const src = read(file);
    assert.equal(
      src.includes('StyleSheet.create'),
      false,
      `${file} should not contain static StyleSheet.create`,
    );
    assert.equal(
      /Colors\.(light|dark)/.test(src),
      false,
      `${file} should not reference Colors.light or Colors.dark directly`,
    );
    assert.equal(
      src.includes('UiStyles'),
      false,
      `${file} should not depend on legacy UiStyles`,
    );
  }
});

test('Phase 6: migrated components reuse shared primitives, UI components, and useTheme', () => {
  const screen = read('src/app/(app)/sites/[id].tsx');
  assert.ok(screen.includes('useTheme'));
  assert.ok(screen.includes('<AppTabs'));
  assert.ok(screen.includes('<BottomActionBar'));
  assert.ok(screen.includes("useState<SiteTab>('overview')"));
  assert.ok(screen.includes('pagingEnabled'));

  const overview = read('src/components/sites/details/SiteOverviewTab.tsx');
  assert.ok(overview.includes("from '@/components/primitives/card'"));
  assert.ok(overview.includes("from '@/components/primitives/text'"));
  assert.ok(overview.includes('<SectionHeader'));
  assert.ok(overview.includes('<StatusBadge'));
  assert.ok(overview.includes('<Money'));
  assert.ok(overview.includes('<Button'));

  const accounts = read('src/components/sites/details/SiteAccountsTab.tsx');
  assert.ok(accounts.includes("from '@/components/primitives/card'"));
  assert.ok(accounts.includes("from '@/components/primitives/text'"));
  assert.ok(accounts.includes('<SearchBar'));
  assert.ok(accounts.includes('<EmptyState'));
  assert.ok(accounts.includes('<ErrorState'));
  assert.ok(accounts.includes('<SiteAccountLedgerRow'));

  const ledgerRow = read('src/components/sites/details/SiteAccountLedgerRow.tsx');
  assert.ok(ledgerRow.includes("from '@/components/primitives/text'"));
  assert.ok(ledgerRow.includes('useTheme'));

  const labour = read('src/components/sites/details/SiteLabourTab.tsx');
  assert.ok(labour.includes("from '@/components/primitives/card'"));
  assert.ok(labour.includes("from '@/components/primitives/text'"));
  assert.ok(labour.includes('<DateSelectorBar'));
  assert.ok(labour.includes('<EmptyState'));
  assert.ok(labour.includes('<LabourIllustration'));
});
