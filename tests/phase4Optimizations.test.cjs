const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('Phase 4: Site and Expense form routes avoid React.lazy/Suspense reload risk', () => {
  const formRoutes = [
    'src/app/(app)/sites/add.tsx',
    'src/app/(app)/sites/edit.tsx',
    'src/app/(app)/expenses/add.tsx',
    'src/app/(app)/expenses/edit.tsx',
    'src/app/(app)/materials/add.tsx',
    'src/app/(app)/materials/edit.tsx',
  ];
  for (const route of formRoutes) {
    const src = readSrc(route);
    assert.equal(src.includes('React.lazy'), false, `${route} must not use React.lazy`);
    assert.equal(src.includes('lazy('), false, `${route} must not use lazy()`);
    assert.equal(src.includes('Suspense'), false, `${route} must not use Suspense`);
  }
});

test('Phase 4: formatCurrency reuses module-level Intl.NumberFormat and formats INR', () => {
  const financeSrc = readSrc('src/lib/finance.ts');
  const fnStart = financeSrc.indexOf('export const formatCurrency');
  const fnBody = financeSrc.slice(fnStart);
  assert.equal(
    fnBody.includes('new Intl.NumberFormat'),
    false,
    'formatCurrency should reuse a module-level Intl.NumberFormat instance'
  );
  assert.match(financeSrc, /const inrFormatter = new Intl\.NumberFormat\('en-IN'/);
});

test('Phase 4: dateUtils exports shared local date and display formatters', () => {
  const dateUtilsSrc = readSrc('src/lib/dateUtils.ts');
  for (const symbol of [
    'formatLocalDateStr',
    'getTodayLocalDateStr',
    'getYesterdayLocalDateStr',
    'formatDateHuman',
    'formatDateDisplay',
  ]) {
    assert.equal(
      dateUtilsSrc.includes(`export const ${symbol}`),
      true,
      `dateUtils.ts must export ${symbol}`
    );
  }
});
