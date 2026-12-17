'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

const MIGRATED_FILES = [
  'src/components/ui/BottomSheetModal.tsx',
  'src/components/ui/DialogModal.tsx',
  'src/components/ui/ErrorDialog.tsx',
  'src/components/ui/SuccessDialog.tsx',
  'src/components/ui/AppDialogHost.tsx',
  'src/components/ui/TextPromptModal.tsx',
  'src/components/ui/SelectField.tsx',
  'src/components/ui/DateField.tsx',
  'src/components/ui/AutocompleteField.tsx',
  'src/components/ui/BottomActionBar.tsx',
  'src/components/ui/FormScreen.tsx',
  'src/components/ui/OptionalDetails.tsx',
  'src/components/actions/ConfirmDeleteDialog.tsx',
  'src/components/actions/EntityActionMenu.tsx',
  'src/components/auth/SignOutConfirmDialog.tsx',
  'src/components/auth/GoogleButton.tsx',
  'src/components/auth/OtpInput.tsx',
  'src/app/(auth)/index.tsx',
  'src/app/(auth)/verify-otp.tsx',
  'src/components/forms/SiteForm.tsx',
  'src/components/forms/SitePaymentForm.tsx',
  'src/components/forms/MaterialForm.tsx',
  'src/components/forms/ExpenseForm.tsx',
  'src/components/sites/details/SiteQuickExpenseModal.tsx',
  'src/components/sites/details/SiteLabourModal.tsx',
  'src/components/sites/details/SiteRatesModal.tsx',
  'src/components/sites/details/SiteDetailsDialogs.tsx',
  'src/components/sites/details/SiteAccountsFilterSheet.tsx',
  'src/components/sites/details/SiteAccountsExportSheet.tsx',
  'src/components/reports/SupplierAccountsExportSheet.tsx',
  'src/components/sites/SiteImageActionSheet.tsx',
  'src/components/account/AccountBottomSheet.tsx',
  'src/components/materials/StockMovementModal.tsx',
  'src/components/expenses/ExpenseFilter.tsx',
  'src/components/labor/LabourDatePickerModal.tsx',
];

test('Phase 8 [Styling]: Migrated forms, modals, sheets, and auth files have zero StyleSheet.create, Colors.light, hex colors, or arbitrary px', () => {
  for (const rel of MIGRATED_FILES) {
    const src = readSrc(rel);
    assert.ok(!/StyleSheet\.create\s*\(/.test(src), `${rel} must not use StyleSheet.create`);
    assert.ok(!src.includes('Colors.light'), `${rel} must not reference Colors.light`);
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(src), `${rel} must not contain hardcoded hex colors`);
    assert.ok(!/\[[0-9]+px\]/.test(src), `${rel} must not use arbitrary [px] utilities`);
  }
});

test('Phase 8 [Foundations]: Centered dialogs reuse DialogModal and bottom sheets reuse BottomSheetModal', () => {
  const dialogConsumers = [
    'src/components/ui/ErrorDialog.tsx',
    'src/components/ui/SuccessDialog.tsx',
    'src/components/ui/AppDialogHost.tsx',
    'src/components/ui/TextPromptModal.tsx',
    'src/components/actions/ConfirmDeleteDialog.tsx',
    'src/components/auth/SignOutConfirmDialog.tsx',
  ];

  for (const rel of dialogConsumers) {
    const src = readSrc(rel);
    assert.ok(src.includes('<DialogModal'), `${rel} must reuse DialogModal`);
    assert.ok(!/<Modal\b/.test(src), `${rel} must not duplicate raw <Modal>`);
  }

  const sheetConsumers = [
    'src/components/ui/SelectField.tsx',
    'src/components/ui/DateField.tsx',
    'src/components/actions/EntityActionMenu.tsx',
    'src/components/sites/details/SiteQuickExpenseModal.tsx',
    'src/components/sites/details/SiteLabourModal.tsx',
    'src/components/sites/details/SiteRatesModal.tsx',
    'src/components/sites/details/SiteAccountsFilterSheet.tsx',
    'src/components/sites/details/SiteAccountsExportSheet.tsx',
    'src/components/reports/SupplierAccountsExportSheet.tsx',
    'src/components/sites/SiteImageActionSheet.tsx',
    'src/components/account/AccountBottomSheet.tsx',
    'src/components/materials/StockMovementModal.tsx',
    'src/components/labor/LabourDatePickerModal.tsx',
  ];

  for (const rel of sheetConsumers) {
    const src = readSrc(rel);
    assert.ok(src.includes('<BottomSheetModal'), `${rel} must reuse BottomSheetModal`);
    assert.ok(!/<Modal\b/.test(src), `${rel} must not duplicate raw <Modal>`);
  }
});

test('Phase 8 [Behavior]: Modal back dismissal, keyboard awareness, unsaved-changes guard, and duplicate-submit protection remain intact', () => {
  const bottomSheetSrc = readSrc('src/components/ui/BottomSheetModal.tsx');
  assert.ok(bottomSheetSrc.includes('onRequestClose={onClose}'), 'BottomSheetModal must wire Android back via onRequestClose');
  assert.ok(bottomSheetSrc.includes('KeyboardAvoidingView'), 'BottomSheetModal must preserve KeyboardAvoidingView');
  assert.ok(bottomSheetSrc.includes('useSafeAreaInsets'), 'BottomSheetModal must preserve safe-area bottom inset');

  const dialogModalSrc = readSrc('src/components/ui/DialogModal.tsx');
  assert.ok(dialogModalSrc.includes('onRequestClose={handleRequestClose}'), 'DialogModal must wire Android back via onRequestClose');
  assert.ok(dialogModalSrc.includes('Keyboard.dismiss()'), 'DialogModal must dismiss keyboard on open');
  assert.ok(dialogModalSrc.includes('accessibilityViewIsModal'), 'DialogModal must preserve accessibilityViewIsModal');

  for (const formRel of [
    'src/components/forms/SiteForm.tsx',
    'src/components/forms/SitePaymentForm.tsx',
    'src/components/forms/MaterialForm.tsx',
    'src/components/forms/ExpenseForm.tsx',
  ]) {
    const src = readSrc(formRel);
    assert.ok(src.includes('useUnsavedChangesGuard'), `${formRel} must preserve useUnsavedChangesGuard`);
    assert.ok(src.includes('Ref.current'), `${formRel} must preserve synchronous duplicate-submit ref guard`);
  }
});

test('Phase 8 [Navigation]: Targeted checks verify active route targets exist and no legacy deleted routes were introduced', () => {
  const requiredRoutes = [
    'src/app/(app)/(tabs)/sites.tsx',
    'src/app/(app)/sites/add.tsx',
    'src/app/(app)/sites/[id].tsx',
    'src/app/(app)/labor/weekly.tsx',
    'src/app/(app)/expenses/index.tsx',
    'src/app/(app)/materials/index.tsx',
  ];
  for (const routeFile of requiredRoutes) {
    assert.ok(fs.existsSync(path.join(ROOT, routeFile)), `Expected route file to exist: ${routeFile}`);
  }

  for (const rel of MIGRATED_FILES) {
    const src = readSrc(rel);
    assert.ok(!src.includes('/(app)/sites/index'), `${rel} must not link to deleted /(app)/sites/index`);
    assert.ok(!src.includes('/(app)/more/index'), `${rel} must not link to deleted /(app)/more/index`);
  }
});
