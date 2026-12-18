'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = process.cwd();

function loadTs(relPath, dependencies = {}) {
  const source = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', output)(
    (name) => {
      if (name in dependencies) return dependencies[name];
      if (!name.startsWith('@/') && !name.startsWith('.')) {
        return require(name);
      }
      throw new Error(`Unexpected dependency in ${relPath}: ${name}`);
    },
    mod,
    mod.exports,
  );
  return mod.exports;
}

function loadQuickExpenseHelpers() {
  const dateUtils = loadTs('src/lib/dateUtils.ts');
  const finance = loadTs('src/lib/finance.ts', {
    '@/lib/dateUtils': dateUtils,
  });
  const laborShifts = loadTs('src/lib/laborShifts.ts');
  const siteAccounts = loadTs('src/lib/siteAccounts.ts', {
    '@/lib/finance': finance,
    '@/lib/laborShifts': laborShifts,
    '@/lib/dateUtils': dateUtils,
  });
  const workGroupNotes = loadTs('src/lib/workGroupNotes.ts');
  const quickExpenseForm = loadTs('src/lib/quickExpenseForm.ts', {
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/finance': finance,
    '@/lib/workGroupNotes': workGroupNotes,
  });
  const sitePaymentForm = loadTs('src/lib/sitePaymentForm.ts', {
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/quickExpenseForm': quickExpenseForm,
    '@/lib/finance': finance,
    '@/lib/workGroupNotes': workGroupNotes,
  });
  return { quickExpenseForm, siteAccounts };
}

const SITE_ID = '22222222-2222-4222-8222-222222222222';

test('Phase 4: supports all 4 client examples in Direct Amount and Quantity x Rate modes', () => {
  const { quickExpenseForm } = loadQuickExpenseHelpers();

  // 1. Earth Work JCB: ₹5,000 (Direct Amount)
  const jcbState = {
    siteId: SITE_ID,
    date: '2026-12-10',
    description: 'Earth Work JCB',
    entryMode: 'lump_sum',
    directAmount: '5000',
    quantity: '',
    unit: '',
    rate: '',
    supplierName: '',
    notes: '',
  };
  const jcbVal = quickExpenseForm.validateQuickExpenseForm(jcbState);
  assert.equal(jcbVal.valid, true);
  assert.equal(jcbVal.computedAmount, 5000);
  const jcbPayload = quickExpenseForm.buildQuickExpenseInput(jcbState, jcbVal.computedAmount);
  assert.equal(jcbPayload.entryMode, 'lump_sum');
  assert.equal(jcbPayload.quantity, null);
  assert.equal(jcbPayload.unit, null);
  assert.equal(jcbPayload.rate, null);
  assert.equal(jcbPayload.amount, 5000);
  assert.equal(jcbPayload.category, null);

  // 2. Cement: 80 Bags × ₹320 = ₹25,600
  const cementState = {
    siteId: SITE_ID,
    date: '2026-12-11',
    description: 'Cement',
    entryMode: 'quantity_rate',
    directAmount: '',
    quantity: '80',
    unit: 'Bags',
    rate: '320',
    supplierName: 'Sri Lakshmi Traders',
    notes: 'OPC 53 grade',
  };
  const cementVal = quickExpenseForm.validateQuickExpenseForm(cementState);
  assert.equal(cementVal.valid, true);
  assert.equal(cementVal.computedAmount, 25600);
  assert.match(
    quickExpenseForm.getQuickExpenseFormulaPreview(cementState),
    /^80 Bags × ₹320/,
  );
  const cementPayload = quickExpenseForm.buildQuickExpenseInput(cementState, cementVal.computedAmount);
  assert.equal(cementPayload.entryMode, 'quantity_rate');
  assert.equal(cementPayload.quantity, 80);
  assert.equal(cementPayload.unit, 'Bags');
  assert.equal(cementPayload.rate, 320);
  assert.equal(cementPayload.amount, 25600);
  assert.equal(cementPayload.supplierName, 'Sri Lakshmi Traders');
  assert.equal(cementPayload.notes, 'OPC 53 grade');

  // 3. Brick: 5,000 Nos × ₹10.70 = ₹53,500 (decimal rate)
  const brickState = {
    siteId: SITE_ID,
    date: '2026-12-12',
    description: 'Brick',
    entryMode: 'quantity_rate',
    directAmount: '',
    quantity: '5000',
    unit: 'Nos',
    rate: '10.70',
    supplierName: '',
    notes: '',
  };
  const brickVal = quickExpenseForm.validateQuickExpenseForm(brickState);
  assert.equal(brickVal.valid, true);
  assert.equal(brickVal.computedAmount, 53500);
  const brickPayload = quickExpenseForm.buildQuickExpenseInput(brickState, brickVal.computedAmount);
  assert.equal(brickPayload.rate, 10.7);
  assert.equal(brickPayload.amount, 53500);

  // 4. PCC Concrete Labour: ₹10,000 (Direct Amount)
  const pccState = {
    siteId: SITE_ID,
    date: '2026-12-13',
    description: 'PCC Concrete Labour',
    entryMode: 'lump_sum',
    directAmount: '10000',
    quantity: '',
    unit: '',
    rate: '',
    supplierName: '',
    notes: '',
  };
  const pccVal = quickExpenseForm.validateQuickExpenseForm(pccState);
  assert.equal(pccVal.valid, true);
  assert.equal(pccVal.computedAmount, 10000);
});

test('Phase 4: decimal quantities/rates, custom units, historical dates, and validation', () => {
  const { quickExpenseForm } = loadQuickExpenseHelpers();

  // Decimal quantity + decimal rate + custom unit + historical date
  const decimalState = {
    siteId: SITE_ID,
    date: '2024-03-15',
    description: 'River Sand',
    entryMode: 'quantity_rate',
    directAmount: '',
    quantity: '12.5',
    unit: 'Brass',
    rate: '4200.50',
    supplierName: '',
    notes: '',
  };
  const decVal = quickExpenseForm.validateQuickExpenseForm(decimalState);
  assert.equal(decVal.valid, true);
  assert.equal(decVal.computedAmount, 52506.25);

  // Validation rejects missing description, invalid amounts, negative/zero qty/rate, long unit
  const invalidDirect = quickExpenseForm.validateQuickExpenseForm({
    siteId: SITE_ID,
    date: '2026-12-17',
    description: '   ',
    entryMode: 'lump_sum',
    directAmount: '-100',
    quantity: '',
    unit: '',
    rate: '',
    supplierName: '',
    notes: '',
  });
  assert.equal(invalidDirect.valid, false);
  assert.ok(invalidDirect.errors.description);
  assert.ok(invalidDirect.errors.directAmount);

  const invalidQtyRate = quickExpenseForm.validateQuickExpenseForm({
    siteId: SITE_ID,
    date: '2026-12-17',
    description: 'Steel',
    entryMode: 'quantity_rate',
    directAmount: '',
    quantity: '0',
    unit: 'x'.repeat(35),
    rate: 'abc',
    supplierName: '',
    notes: '',
  });
  assert.equal(invalidQtyRate.valid, false);
  assert.ok(invalidQtyRate.errors.quantity);
  assert.ok(invalidQtyRate.errors.rate);
  assert.ok(invalidQtyRate.errors.unit);
});

test('Phase 6B: SiteQuickExpenseModal removes payment status UI and wires keyboard-aware autocomplete', () => {
  const formSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/details/SiteQuickExpenseModal.tsx'),
    'utf8',
  );
  assert.match(formSrc, /createSiteAccountEntry/);
  assert.match(formSrc, /updateSiteAccountEntry/);
  assert.match(formSrc, /assertEditableSiteAccountTarget/);
  assert.match(formSrc, /entryMode.*useState.*'lump_sum'/);
  assert.match(formSrc, /OptionalDetails/);
  assert.match(formSrc, /offlineQueue\.consumeEnqueuedOffline/);
  assert.match(formSrc, /savingRef\.current/);
  assert.doesNotMatch(formSrc, /PAYMENT_STATUS_OPTIONS|Payment Status/);

  const kbSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/ui/KeyboardAwareForm.tsx'),
    'utf8',
  );
  assert.match(kbSrc, /scrollViewRef\.current/);
  assert.match(kbSrc, /scrollToField/);

  const acSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/ui/AutocompleteField.tsx'),
    'utf8',
  );
  assert.match(acSrc, /useFormContext/);
  assert.match(acSrc, /scrollToField/);
});
