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

test('Centralized AppIcons registry defines all semantic action, financial, and navigation icons without dollar symbols', () => {
  const iconsSrc = fs.readFileSync(path.join(ROOT, 'src/constants/icons.ts'), 'utf8');
  assert.doesNotMatch(iconsSrc, /DollarSign|BadgeDollarSign|CircleDollarSign|Banknote/);

  const lucideProxy = new Proxy(
    {},
    {
      get: (_, prop) => String(prop),
    },
  );
  const { AppIcons } = loadTs('src/constants/icons.ts', {
    'lucide-react-native': lucideProxy,
  });

  assert.equal(AppIcons.close, 'X');
  assert.equal(AppIcons.save, 'Check');
  assert.equal(AppIcons.confirm, 'Check');
  assert.equal(AppIcons.add, 'Plus');
  assert.equal(AppIcons.edit, 'Pencil');
  assert.equal(AppIcons.delete, 'Trash2');
  assert.equal(AppIcons.download, 'Download');
  assert.equal(AppIcons.exportPdf, 'FileDown');
  assert.equal(AppIcons.exportExcel, 'FileSpreadsheet');
  assert.equal(AppIcons.search, 'Search');
  assert.equal(AppIcons.filter, 'SlidersHorizontal');
  assert.equal(AppIcons.reset, 'RotateCcw');
  assert.equal(AppIcons.viewAll, 'ChevronRight');
  assert.equal(AppIcons.received, 'TrendingUp');
  assert.equal(AppIcons.cashIn, 'TrendingUp');
  assert.equal(AppIcons.expenseOutflow, 'TrendingDown');
  assert.equal(AppIcons.cashOut, 'TrendingDown');
  assert.equal(AppIcons.salary, 'BadgeIndianRupee');
  assert.equal(AppIcons.signOut, 'LogOut');
});

test('Report preview, dialogs, sheets, and forms consistently wire AppIcon on action buttons', () => {
  const checks = [
    ['src/app/(app)/reports/preview.tsx', ['name="close"', "isPdf ? 'exportPdf' : 'exportExcel'"]],
    ['src/components/reports/PdfReportPreview.tsx', ['name="refresh"']],
    ['src/components/actions/ConfirmDeleteDialog.tsx', ['name="close"', 'name="delete"']],
    ['src/components/auth/SignOutConfirmDialog.tsx', ['name="close"', 'name="signOut"']],
    ['src/components/ui/ErrorDialog.tsx', ['name="close"', 'name="refresh"']],
    ['src/components/ui/SuccessDialog.tsx', ['name="confirm"']],
    ['src/components/ui/TextPromptModal.tsx', ['name="close"', 'name="confirm"']],
    ['src/components/sites/details/SiteQuickExpenseModal.tsx', ['name="close"', 'name="save"']],
    ['src/components/sites/details/SiteReceiptModal.tsx', ['name="close"', 'name="save"']],
    ['src/components/sites/details/SiteAccountEntryDetailsSheet.tsx', ['name="close"', 'name="delete"', 'name="edit"']],
    ['src/components/sites/details/SiteLabourModal.tsx', ['name="close"', 'name="save"']],
    ['src/components/sites/details/SiteRatesModal.tsx', ['name="close"', 'name="save"']],
    ['src/components/sites/details/SiteAccountsFilterSheet.tsx', ['name="reset"', 'name="confirm"']],
    ['src/components/labor/WeeklySalarySettingsSheet.tsx', ['name="save"']],
    ['src/components/materials/StockMovementModal.tsx', ['name="close"', 'name="save"']],
    ['src/components/labor/LabourDailyFooter.tsx', ['name="reset"', 'name="save"']],
    ['src/components/forms/ExpenseForm.tsx', ['name="close"', 'name="save"']],
    ['src/components/forms/MaterialForm.tsx', ['name="close"', 'name="save"']],
    ['src/components/sites/SiteFormModal.tsx', ['name="close"', 'name="save"', 'name="create"', 'name="edit"']],
    ['src/components/forms/SitePaymentForm.tsx', ['name="close"', 'name="save"']],
  ];

  for (const [relPath, expectedTokens] of checks) {
    const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    for (const token of expectedTokens) {
      assert.ok(content.includes(token), `${relPath} must include ${token}`);
    }
  }
});

test('No dollar-based icon imports exist anywhere in src/', () => {
  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        const content = fs.readFileSync(fullPath, 'utf8');
        assert.doesNotMatch(
          content,
          /\b(DollarSign|BadgeDollarSign|CircleDollarSign)\b/,
          `Found dollar-based icon in ${fullPath}`,
        );
      }
    }
  };
  walk(path.join(ROOT, 'src'));
});
