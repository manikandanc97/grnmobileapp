'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('SiteFormModal reuses BottomSheetModal and SiteForm for create and edit modes', () => {
  const modalSrc = readSrc('src/components/sites/SiteFormModal.tsx');
  const bottomSheetSrc = readSrc('src/components/ui/BottomSheetModal.tsx');

  assert.ok(bottomSheetSrc.includes('titleIcon?: React.ReactNode'), 'BottomSheetModal must support optional titleIcon');
  assert.ok(modalSrc.includes('<BottomSheetModal'), 'SiteFormModal must reuse BottomSheetModal');
  assert.ok(modalSrc.includes('<SiteForm'), 'SiteFormModal must reuse SiteForm');
  assert.ok(!/<Modal\b/.test(modalSrc), 'SiteFormModal must not duplicate raw <Modal>');

  // Header titles and icons
  assert.ok(modalSrc.includes("isEdit ? 'Edit Site' : 'Create Site'"));
  assert.ok(modalSrc.includes("name={isEdit ? 'edit' : 'create'}"));

  // Scrollable body, keyboard avoidance, swipe/backdrop/unsaved-changes protection, fixed footer
  assert.ok(modalSrc.includes('scrollable'));
  assert.ok(modalSrc.includes('keyboardAware'));
  assert.ok(modalSrc.includes('dismissible={!effectiveFormState.isSubmitting}'));
  assert.ok(modalSrc.includes('dismissOnBackdropPress={!effectiveFormState.isSubmitting}'));
  assert.ok(modalSrc.includes('confirmOnDismiss={effectiveFormState.hasUnsavedChanges}'));
  assert.ok(modalSrc.includes('footer={footer}'));

  // Action buttons and semantic icons
  assert.ok(modalSrc.includes('title="Cancel"'));
  assert.ok(modalSrc.includes('variant="outline"'));
  assert.ok(modalSrc.includes("title={isEdit ? 'Save Changes' : 'Create Site'}"));
  assert.ok(modalSrc.includes('name="close"'));
  assert.ok(modalSrc.includes('name="save"'));

  // Design tokens / no hardcoded styling
  assert.ok(!/StyleSheet\.create\s*\(/.test(modalSrc));
  assert.ok(!modalSrc.includes('Colors.light'));
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(modalSrc));
  assert.ok(!/\[[0-9]+px\]/.test(modalSrc));
});

test('SiteForm uses flat enterprise layout, segmented control, status dots, and Indian budget formatting', () => {
  const siteFormSrc = readSrc('src/components/forms/SiteForm.tsx');

  // No nested section cards or uppercase section headings
  assert.ok(!siteFormSrc.includes('rounded-card p-card'));
  assert.ok(!siteFormSrc.includes('SITE PHOTO (OPTIONAL)'));
  assert.ok(!siteFormSrc.includes('PROJECT DETAILS'));

  // Uses shared SegmentedControl, AppIcon, and centralized status dots
  assert.ok(siteFormSrc.includes('<SegmentedControl'));
  assert.ok(siteFormSrc.includes('variant="subtle"'));
  assert.ok(siteFormSrc.includes('statusStyle.dotClass'));
  assert.ok(siteFormSrc.includes('<AppIcon'));
  assert.ok(siteFormSrc.includes('formatIndianNumberInput'));
  assert.ok(siteFormSrc.includes('stripIndianNumberFormatting'));
  assert.ok(siteFormSrc.includes('bg-brand-bg'));
  assert.ok(siteFormSrc.includes('name="currency"'));

  // No hardcoded styling or arbitrary px
  assert.ok(!/StyleSheet\.create\s*\(/.test(siteFormSrc));
  assert.ok(!siteFormSrc.includes('Colors.light'));
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(siteFormSrc));
  assert.ok(!/\[[0-9]+px\]/.test(siteFormSrc));
});

test('Indian number input formatting helper formats and strips INR numbers cleanly', () => {
  const ts = require('typescript');
  const financeSrc = readSrc('src/lib/finance.ts');
  const output = ts.transpileModule(financeSrc, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', output)(require, mod, mod.exports);

  assert.equal(mod.exports.formatIndianNumberInput('5000000'), '50,00,000');
  assert.equal(mod.exports.formatIndianNumberInput('125000.5'), '1,25,000.5');
  assert.equal(mod.exports.formatIndianNumberInput('500'), '500');
  assert.equal(mod.exports.stripIndianNumberFormatting('50,00,000'), '5000000');
});

test('SiteForm preserves validation, image upload, duplicate-submit guard, and unsaved changes guard', () => {
  const siteFormSrc = readSrc('src/components/forms/SiteForm.tsx');

  assert.ok(!siteFormSrc.includes('<FormScreen'), 'SiteForm must not wrap in full-screen FormScreen');
  assert.ok(siteFormSrc.includes('useUnsavedChangesGuard'));
  assert.ok(siteFormSrc.includes('confirmDiscard'));
  assert.ok(siteFormSrc.includes('submittingRef.current'));
  assert.ok(siteFormSrc.includes('pendingCreateIdRef'));
  assert.ok(siteFormSrc.includes('submittedCreateRef'));
  assert.ok(siteFormSrc.includes('SiteFormSkeleton'));
  assert.ok(siteFormSrc.includes('SiteImageActionSheet'));
  assert.ok(siteFormSrc.includes('ConfirmDeleteDialog'));
  assert.ok(siteFormSrc.includes('SuccessDialog'));
  assert.ok(siteFormSrc.includes('ErrorDialog'));
});

test('Add/Edit Site actions open SiteFormModal directly, preserve deep links, and remove redundant routes', () => {
  const sitesTabSrc = readSrc('src/app/(app)/(tabs)/sites.tsx');
  const materialFormSrc = readSrc('src/components/forms/MaterialForm.tsx');
  const nativeIntentSrc = readSrc('src/app/+native-intent.tsx');
  const appLayoutSrc = readSrc('src/app/(app)/_layout.tsx');

  assert.ok(sitesTabSrc.includes('<SiteFormModal'));
  assert.ok(sitesTabSrc.includes('rawSites'));
  assert.ok(sitesTabSrc.includes('buildInitialData'));
  assert.ok(!sitesTabSrc.includes('/(app)/sites/add'));
  assert.ok(!sitesTabSrc.includes('/(app)/sites/edit'));

  assert.ok(materialFormSrc.includes('<SiteFormModal'));
  assert.ok(!materialFormSrc.includes('/(app)/sites/add'));

  assert.ok(nativeIntentSrc.includes("basePath === '/sites/add'"));
  assert.ok(nativeIntentSrc.includes("basePath === '/sites/edit'"));
  assert.ok(nativeIntentSrc.includes('openSiteModal=create'));
  assert.ok(nativeIntentSrc.includes('openSiteModal=edit&siteId='));

  assert.ok(!appLayoutSrc.includes('name="sites/add"'));
  assert.ok(!appLayoutSrc.includes('name="sites/edit"'));
  assert.equal(fs.existsSync(path.join(ROOT, 'src/app/(app)/sites/add.tsx')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'src/app/(app)/sites/edit.tsx')), false);
});
