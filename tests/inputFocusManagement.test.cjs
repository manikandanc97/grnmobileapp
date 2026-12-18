'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = process.cwd();

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function loadTs(relPath, dependencies = {}) {
  const source = readSrc(relPath);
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

function createMockReactNative() {
  const listeners = new Map();
  let dismissCount = 0;
  let currentlyFocused = null;

  return {
    Platform: { OS: 'android' },
    Keyboard: {
      addListener(event, cb) {
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event).add(cb);
        return {
          remove() {
            listeners.get(event)?.delete(cb);
          },
        };
      },
      dismiss() {
        dismissCount += 1;
      },
    },
    TextInput: {
      State: {
        currentlyFocusedInput: () => currentlyFocused,
      },
    },
    __emitKeyboardEvent(event) {
      for (const cb of listeners.get(event) ?? []) {
        cb();
      }
    },
    __getDismissCount: () => dismissCount,
    __setCurrentlyFocused: (node) => {
      currentlyFocused = node;
    },
  };
}

test('1. Outside tap blur and keyboard dismissal: dismissActiveInput blurs active input and dismisses keyboard', () => {
  const rnMock = createMockReactNative();
  const { createInputFocusManager } = loadTs('src/lib/inputFocusManager.ts', {
    react: require('react'),
    'react-native': rnMock,
  });

  const manager = createInputFocusManager({
    platformOS: 'android',
    keyboard: rnMock.Keyboard,
    textInputState: rnMock.TextInput.State,
  });

  let blurred = 0;
  manager.registerActiveInput('field-1', {
    blur() {
      blurred += 1;
    },
  });

  assert.equal(manager.isAnyInputFocused(), true);
  assert.equal(manager.getActiveInputId(), 'field-1');

  const dismissed = manager.dismissActiveInput();
  assert.equal(dismissed, true);
  assert.equal(blurred, 1);
  assert.equal(rnMock.__getDismissCount(), 1);
  assert.equal(manager.isAnyInputFocused(), false);
  assert.equal(manager.getActiveInputId(), null);

  manager.destroy();
});

test('1b. Android keyboardDidHide syncs focus by blurring active input without re-dismissing keyboard', () => {
  const rnMock = createMockReactNative();
  const { createInputFocusManager } = loadTs('src/lib/inputFocusManager.ts', {
    react: require('react'),
    'react-native': rnMock,
  });

  const manager = createInputFocusManager({
    platformOS: 'android',
    keyboard: rnMock.Keyboard,
    textInputState: rnMock.TextInput.State,
  });

  let blurred = 0;
  manager.registerActiveInput('field-1', {
    blur() {
      blurred += 1;
    },
  });

  rnMock.__emitKeyboardEvent('keyboardDidHide');

  assert.equal(blurred, 1);
  assert.equal(rnMock.__getDismissCount(), 0);
  assert.equal(manager.isAnyInputFocused(), false);

  manager.destroy();
});

test('2. Focus switching between inputs: late unregister of previous input does not clear newly focused input', () => {
  const rnMock = createMockReactNative();
  const { createInputFocusManager } = loadTs('src/lib/inputFocusManager.ts', {
    react: require('react'),
    'react-native': rnMock,
  });

  const manager = createInputFocusManager({
    platformOS: 'ios',
    keyboard: rnMock.Keyboard,
    textInputState: rnMock.TextInput.State,
  });

  let blurredA = 0;
  let blurredB = 0;

  manager.registerActiveInput('input-a', { blur: () => { blurredA += 1; } });
  manager.registerActiveInput('input-b', { blur: () => { blurredB += 1; } });

  // Late onBlur from input-a arrives after input-b already focused
  manager.unregisterActiveInput('input-a');

  assert.equal(manager.getActiveInputId(), 'input-b');
  assert.equal(manager.isAnyInputFocused(), true);

  manager.dismissActiveInput();
  assert.equal(blurredA, 0);
  assert.equal(blurredB, 1);
  assert.equal(manager.isAnyInputFocused(), false);

  manager.destroy();
});

test('3 & 4. AutocompleteField removes arbitrary blur timeout, requires active focus/scope, and handles first-tap selection', () => {
  const acSrc = readSrc('src/components/ui/AutocompleteField.tsx');

  // No arbitrary 220ms blur timeout
  assert.doesNotMatch(acSrc, /blurTimerRef|setTimeout/);

  // Dropdown visibility requires isOpen && isFocused && editable && isScopeActive
  assert.match(acSrc, /const canDisplayDropdown = isOpen && isFocused && editable && isScopeActive/);

  // First-tap selection ordering: onPressIn marks selectingRef before onBlur can close, onPress completes selection
  assert.match(acSrc, /onPressIn=\{\(\) => \{\s*selectingRef\.current = true;/);
  assert.match(acSrc, /onPress=\{\(\) => handleSelect\(item\.value\)\}/);
  assert.match(acSrc, /if \(!selectingRef\.current\)\s*\{\s*setIsOpen\(false\)/);

  // Typing only opens if focused & editable & scope active
  assert.match(acSrc, /if \(editable && isFocusedRef\.current && isScopeActive && !isOpen\)/);

  // Typed value is never cleared on dismiss/blur
  assert.doesNotMatch(acSrc, /onChangeText\(['"]['"]\)/);
});

test('5. Stale asynchronous suggestion responses: cancelPendingSearch invalidates pending debounce & in-flight token', async () => {
  const hookSrc = readSrc('src/hooks/useExpenseSuggestions.ts');
  assert.match(hookSrc, /const cancelPendingSearch = useCallback\(/);
  assert.match(hookSrc, /activeSearchTokenRef\.current \+= 1/);
  assert.match(hookSrc, /setSearchingField\(null\)/);

  // Verify all AutocompleteField consumers wire onDismissSuggestions={cancelPendingSearch}
  for (const consumer of [
    'src/components/forms/SitePaymentForm.tsx',
    'src/components/sites/details/SiteQuickExpenseModal.tsx',
    'src/components/sites/details/SiteReceiptModal.tsx',
  ]) {
    const src = readSrc(consumer);
    assert.match(src, /onDismissSuggestions=\{cancelPendingSearch\}/, `${consumer} should pass cancelPendingSearch`);
  }
});

test('6. Modal close and reopen: BottomSheetModal and DialogModal dismiss active input and provide ModalFocusScopeContext', () => {
  const sheetSrc = readSrc('src/components/ui/BottomSheetModal.tsx');
  const dialogSrc = readSrc('src/components/ui/DialogModal.tsx');

  assert.match(sheetSrc, /ModalFocusScopeContext\.Provider value=\{visible\}/);
  assert.match(sheetSrc, /inputFocusManager\.dismissActiveInput\(\)/);
  assert.match(sheetSrc, /useOutsideTapDismiss\(visible\)/);

  assert.match(dialogSrc, /ModalFocusScopeContext\.Provider value=\{visible\}/);
  assert.match(dialogSrc, /inputFocusManager\.dismissActiveInput\(\)/);
  assert.match(dialogSrc, /useOutsideTapDismiss\(visible\)/);

  // SelectField & DateField blur active input (not bare Keyboard.dismiss) before opening picker
  const selectSrc = readSrc('src/components/ui/SelectField.tsx');
  const dateSrc = readSrc('src/components/ui/DateField.tsx');
  assert.match(selectSrc, /inputFocusManager\.dismissActiveInput\(\)/);
  assert.match(dateSrc, /inputFocusManager\.dismissActiveInput\(\)/);
});

test('7. Form value preservation: Input, TextField, and SearchBar do not reset controlled value on blur or scope close', () => {
  const textFieldSrc = readSrc('src/components/ui/TextField.tsx');
  const searchBarSrc = readSrc('src/components/ui/SearchBar.tsx');

  assert.match(textFieldSrc, /useModalFocusScopeActive/);
  assert.doesNotMatch(textFieldSrc, /onChangeText\?\.\(['"]['"]\)/);
  assert.match(searchBarSrc, /useModalFocusScopeActive/);
  assert.doesNotMatch(searchBarSrc, /if \(!isScopeActive[^}]*onChangeText/);
});

test('8. Button and dropdown interaction without double tapping: bubble-phase responder and handled taps on scrollables', () => {
  const focusMgrSrc = readSrc('src/lib/inputFocusManager.ts');

  // Must use bubble-phase onStartShouldSetResponder (not Capture) and yield to scroll/gestures
  assert.match(focusMgrSrc, /onStartShouldSetResponder,/);
  assert.doesNotMatch(focusMgrSrc, /onStartShouldSetResponderCapture/);
  assert.match(focusMgrSrc, /onResponderTerminationRequest/);

  // ScreenWrapper & KeyboardAwareForm apply outsideTapResponder
  assert.match(readSrc('src/components/ui/ScreenWrapper.tsx'), /useOutsideTapDismiss/);
  assert.match(readSrc('src/components/ui/KeyboardAwareForm.tsx'), /useOutsideTapDismiss/);

  // Key list & form scrollables use keyboardShouldPersistTaps="handled" (never "always")
  for (const file of [
    'src/components/ui/KeyboardAwareForm.tsx',
    'src/components/ui/BottomSheetModal.tsx',
    'src/components/sites/details/SiteQuickExpenseModal.tsx',
    'src/app/(app)/(tabs)/sites.tsx',
    'src/app/(app)/expenses/index.tsx',
    'src/components/materials/MaterialsModuleContent.tsx',
    'src/components/search/SmartSearchView.tsx',
    'src/components/labor/WeeklySalarySettingsSheet.tsx',
  ]) {
    const src = readSrc(file);
    assert.match(src, /keyboardShouldPersistTaps="handled"/, `${file} should use keyboardShouldPersistTaps="handled"`);
    assert.doesNotMatch(src, /keyboardShouldPersistTaps="always"/, `${file} should not use keyboardShouldPersistTaps="always"`);
  }

  // Direct TextInput usages outside primitives/input.tsx are migrated
  for (const file of [
    'src/app/(app)/labor/index.tsx',
    'src/components/labor/LabourAttendanceCard.tsx',
    'src/components/labor/LabourLumpSumCard.tsx',
    'src/components/sites/details/SiteLabourModal.tsx',
    'src/components/auth/OtpInput.tsx',
  ]) {
    const src = readSrc(file);
    assert.doesNotMatch(src, /<TextInput\b/, `${file} should use shared Input instead of raw <TextInput>`);
  }
});
