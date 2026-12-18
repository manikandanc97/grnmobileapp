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

function loadBottomSheetModule() {
  const tokens = loadTs('src/constants/tokens.ts');
  const theme = loadTs('src/constants/theme.ts', {
    'react-native': { Platform: { select: (obj) => obj.default } },
    '@/constants/tokens': tokens,
  });

  const noop = () => {};
  const rnStub = {
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: 'Modal',
    PanResponder: { create: () => ({ panHandlers: {} }) },
    Platform: { OS: 'android' },
    Pressable: 'Pressable',
    ScrollView: 'ScrollView',
    FlatList: 'FlatList',
    View: 'View',
    useWindowDimensions: () => ({ width: 390, height: 844 }),
  };

  const reanimatedStub = {
    __esModule: true,
    default: { View: 'Animated.View' },
    interpolate: (v) => v,
    runOnJS: (fn) => fn,
    useAnimatedStyle: (fn) => fn(),
    useReducedMotion: () => false,
    useSharedValue: (init) => ({ value: init }),
    withSpring: (v) => v,
    withTiming: (v) => v,
  };

  const reactStub = {
    __esModule: true,
    default: {
      createContext: () => ({ Provider: 'Provider' }),
      forwardRef: (fn) => fn,
    },
    createContext: () => ({ Provider: 'Provider' }),
    forwardRef: (fn) => fn,
    useCallback: (fn) => fn,
    useContext: () => null,
    useEffect: noop,
    useMemo: (fn) => fn(),
    useRef: (init) => ({ current: init }),
  };

  return loadTs('src/components/ui/BottomSheetModal.tsx', {
    react: reactStub,
    'react-native': rnStub,
    'react-native-reanimated': reanimatedStub,
    'react-native-safe-area-context': {
      useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }),
    },
    '@/components/ui/AppIcon': { AppIcon: 'AppIcon' },
    '@/components/primitives/text': { Text: 'Text' },
    '@/constants/theme': theme,
    '@/lib/doubleBackExit': { resetExitAttempt: noop },
    '@/lib/inputFocusManager': {
      inputFocusManager: {
        isAnyInputFocused: () => false,
        dismissActiveInput: noop,
      },
      ModalFocusScopeContext: { Provider: 'Provider' },
      useOutsideTapDismiss: () => ({}),
    },
    '@/lib/utils': { cn: (...args) => args.filter(Boolean).join(' ') },
  });
}

test('BottomSheetModal dismiss threshold scales with height and clamps safely', () => {
  const { computeSheetDismissThreshold } = loadBottomSheetModule();

  assert.equal(computeSheetDismissThreshold(0), 88);
  assert.equal(computeSheetDismissThreshold(-100), 88);
  assert.equal(computeSheetDismissThreshold(200), 64);
  assert.equal(computeSheetDismissThreshold(400), 88);
  assert.equal(computeSheetDismissThreshold(700), 120);
});

test('BottomSheetModal dismisses on distance or intentional downward velocity only', () => {
  const { shouldDismissSheet } = loadBottomSheetModule();

  // Sub-threshold drag with low velocity snaps back
  assert.equal(shouldDismissSheet(60, 0.2, 400), false);
  // Distance above threshold (88px for 400px sheet) dismisses
  assert.equal(shouldDismissSheet(95, 0.1, 400), true);
  // High velocity with sufficient drag (>20px) dismisses
  assert.equal(shouldDismissSheet(32, 0.9, 400), true);
  // Micro-flick (<=20px) does not accidentally dismiss even at high velocity
  assert.equal(shouldDismissSheet(12, 1.5, 400), false);
});

test('BottomSheetModal backdrop progress animates proportionally to sheet position', () => {
  const { computeBackdropProgressFromDrag } = loadBottomSheetModule();

  assert.equal(computeBackdropProgressFromDrag(0, 400), 1);
  assert.equal(computeBackdropProgressFromDrag(-30, 400), 1);
  assert.equal(computeBackdropProgressFromDrag(200, 400), 0.5);
  assert.equal(computeBackdropProgressFromDrag(400, 400), 0);
  assert.equal(computeBackdropProgressFromDrag(600, 400), 0);
});

test('BottomSheetModal header gesture captures downward drags and blocks horizontal/non-dismissible drags', () => {
  const { shouldCaptureHeaderDrag } = loadBottomSheetModule();

  assert.equal(shouldCaptureHeaderDrag(2, 14, 1, true, false), true);
  // Upward drag ignored
  assert.equal(shouldCaptureHeaderDrag(0, -15, 1, true, false), false);
  // Horizontal gesture ignored
  assert.equal(shouldCaptureHeaderDrag(24, 10, 1, true, false), false);
  // Multi-touch ignored
  assert.equal(shouldCaptureHeaderDrag(0, 20, 2, true, false), false);
  // Non-dismissible or already closing ignored
  assert.equal(shouldCaptureHeaderDrag(0, 20, 1, false, false), false);
  assert.equal(shouldCaptureHeaderDrag(0, 20, 1, true, true), false);
});

test('BottomSheetModal body gesture only captures at top of scroll and when no input is focused', () => {
  const { shouldCaptureBodyDrag } = loadBottomSheetModule();

  // At top of scroll, no input focused, clear downward drag -> captures
  assert.equal(
    shouldCaptureBodyDrag({
      dx: 1,
      dy: 18,
      activeTouches: 1,
      dismissible: true,
      isClosing: false,
      scrollOffsetY: 0,
      isInputFocused: false,
    }),
    true,
  );

  // Scrolled down -> does NOT hijack downward swipe (lets user scroll back up)
  assert.equal(
    shouldCaptureBodyDrag({
      dx: 0,
      dy: 25,
      activeTouches: 1,
      dismissible: true,
      isClosing: false,
      scrollOffsetY: 24,
      isInputFocused: false,
    }),
    false,
  );

  // Input focused -> protects input interaction
  assert.equal(
    shouldCaptureBodyDrag({
      dx: 0,
      dy: 25,
      activeTouches: 1,
      dismissible: true,
      isClosing: false,
      scrollOffsetY: 0,
      isInputFocused: true,
    }),
    false,
  );

  // Horizontal gesture -> ignored
  assert.equal(
    shouldCaptureBodyDrag({
      dx: 22,
      dy: 14,
      activeTouches: 1,
      dismissible: true,
      isClosing: false,
      scrollOffsetY: 0,
      isInputFocused: false,
    }),
    false,
  );
});

test('BottomSheetModal implementation uses unified dismissal, reduced motion, and design tokens', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/ui/BottomSheetModal.tsx'), 'utf8');

  assert.match(src, /useReducedMotion/);
  assert.match(src, /SheetMotionTokens/);
  assert.match(src, /onRequestClose=\{requestDismiss\}/);
  assert.match(src, /onPress=\{requestDismiss\}/);
  assert.match(src, /dismissible && dismissOnBackdropPress \? requestDismiss : undefined/);
  assert.match(src, /confirmOnDismissRef\.current/);
  assert.match(src, /BottomSheetScrollView/);
  assert.match(src, /BottomSheetFlatList/);
  assert.match(src, /collapsable=\{false\}/);
});

test('BottomSheetModal PanResponder handles interactive drag, snap-back, dismiss, and origin offset', () => {
  const tokens = loadTs('src/constants/tokens.ts');
  const theme = loadTs('src/constants/theme.ts', {
    'react-native': { Platform: { select: (obj) => obj.default } },
    '@/constants/tokens': tokens,
  });

  const panConfigs = [];
  const sharedValues = [];
  const effects = [];
  let inputFocused = false;
  let closeCalls = 0;

  const mod = loadTs('src/components/ui/BottomSheetModal.tsx', {
    react: {
      __esModule: true,
      default: {
        createContext: () => ({ Provider: 'Provider' }),
        createElement: () => null,
        forwardRef: (fn) => fn,
      },
      createContext: () => ({ Provider: 'Provider' }),
      forwardRef: (fn) => fn,
      useCallback: (fn) => fn,
      useContext: () => null,
      useEffect: (fn) => {
        effects.push(fn);
      },
      useMemo: (fn) => fn(),
      useRef: (init) => ({ current: init }),
    },
    'react-native': {
      KeyboardAvoidingView: 'KeyboardAvoidingView',
      Modal: 'Modal',
      PanResponder: {
        create: (cfg) => {
          panConfigs.push(cfg);
          return { panHandlers: { __cfg: cfg } };
        },
      },
      Platform: { OS: 'android' },
      Pressable: 'Pressable',
      ScrollView: 'ScrollView',
      FlatList: 'FlatList',
      View: 'View',
      useWindowDimensions: () => ({ width: 390, height: 844 }),
    },
    'react-native-reanimated': {
      __esModule: true,
      default: { View: 'Animated.View' },
      interpolate: (v) => v,
      runOnJS: (fn) => fn,
      useAnimatedStyle: (fn) => fn(),
      useReducedMotion: () => false,
      useSharedValue: (init) => {
        const sv = { value: init };
        sharedValues.push(sv);
        return sv;
      },
      withSpring: (v) => v,
      withTiming: (v, _cfg, cb) => {
        if (cb) cb(true);
        return v;
      },
    },
    'react-native-safe-area-context': {
      useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }),
    },
    '@/components/ui/AppIcon': { AppIcon: 'AppIcon' },
    '@/components/primitives/text': { Text: 'Text' },
    '@/constants/theme': theme,
    '@/lib/doubleBackExit': { resetExitAttempt: () => {} },
    '@/lib/inputFocusManager': {
      inputFocusManager: {
        isAnyInputFocused: () => inputFocused,
        dismissActiveInput: () => {},
      },
      ModalFocusScopeContext: { Provider: 'Provider' },
      useOutsideTapDismiss: () => ({}),
    },
    '@/lib/utils': { cn: (...args) => args.filter(Boolean).join(' ') },
  });

  mod.BottomSheetModal({
    visible: true,
    title: 'Test Sheet',
    onClose: () => {
      closeCalls += 1;
    },
    children: null,
  });

  // Run mount effects (sync refs & open animation)
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (cb) => {
    cb(0);
    return 0;
  };
  try {
    for (const eff of effects) eff();
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
  }

  assert.equal(panConfigs.length, 2);
  const [headerPan, bodyPan] = panConfigs;
  const [translateYSV, backdropSV] = sharedValues;

  // Header & body claim non-button/non-interactive touch starts
  assert.equal(headerPan.onStartShouldSetPanResponder(), true);
  assert.equal(bodyPan.onStartShouldSetPanResponder(), true);

  // Body protects focused input from touch-start claiming
  inputFocused = true;
  assert.equal(bodyPan.onStartShouldSetPanResponder(), false);
  inputFocused = false;

  // Interactive header drag updates translateY and backdrop proportionally, then snaps back
  headerPan.onPanResponderGrant({}, { dy: 0 });
  headerPan.onPanResponderMove({}, { dy: 48 });
  assert.equal(translateYSV.value, 48);
  assert.ok(backdropSV.value < 1 && backdropSV.value > 0);

  headerPan.onPanResponderRelease({}, { dy: 48, vy: 0.1 });
  assert.equal(translateYSV.value, 0);
  assert.equal(backdropSV.value, 1);
  assert.equal(closeCalls, 0);

  // Body capture subtracts drag origin so captured move starts smoothly from 0
  bodyPan.onPanResponderGrant({}, { dy: 8 });
  bodyPan.onPanResponderMove({}, { dy: 28 });
  assert.equal(translateYSV.value, 20);

  // Dragging past dismiss threshold triggers unified dismissal once
  bodyPan.onPanResponderRelease({}, { dy: 160, vy: 0.8 });
  assert.equal(closeCalls, 1);

  // Duplicate release while closing does not fire onClose again
  bodyPan.onPanResponderRelease({}, { dy: 160, vy: 0.8 });
  assert.equal(closeCalls, 1);
});

test('All scrollable and loading/exporting bottom sheet consumers align with shared BottomSheetModal behavior', () => {
  const scrollableConsumers = [
    ['src/components/sites/details/SiteQuickExpenseModal.tsx', 'BottomSheetScrollView'],
    ['src/components/sites/details/SiteLabourModal.tsx', 'BottomSheetScrollView'],
    ['src/components/sites/details/SiteRatesModal.tsx', 'BottomSheetScrollView'],
    ['src/components/sites/details/SiteAccountsFilterSheet.tsx', 'BottomSheetScrollView'],
    ['src/components/ui/SiteSelectorBar.tsx', 'BottomSheetFlatList'],
    ['src/components/ui/SelectField.tsx', 'BottomSheetFlatList'],
  ];

  for (const [relPath, expectedComponent] of scrollableConsumers) {
    const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    assert.ok(
      content.includes(expectedComponent),
      `${relPath} should use ${expectedComponent} for scroll-top swipe-to-dismiss coordination`,
    );
  }

  const dismissibleGuardedConsumers = [
    ['src/components/sites/details/SiteRatesModal.tsx', 'dismissible={!isSaving}'],
    ['src/components/materials/StockMovementModal.tsx', 'dismissible={!savingMovement}'],
    ['src/components/labor/WeeklySalaryExportSheet.tsx', 'dismissible={!exporting}'],
    ['src/components/labor/WeeklySalarySettingsSheet.tsx', 'dismissible={!saving}'],
    ['src/components/sites/details/SiteAccountsExportSheet.tsx', 'dismissible={!exporting}'],
    ['src/components/search/SmartSearchView.tsx', 'dismissible={!exporting}'],
    ['src/components/ui/OfflineIndicator.tsx', 'dismissible={!isSyncing && !isDiscarding}'],
  ];

  for (const [relPath, expectedProp] of dismissibleGuardedConsumers) {
    const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    assert.ok(
      content.includes(expectedProp),
      `${relPath} should pass ${expectedProp} to BottomSheetModal`,
    );
  }
});

test('Scrollable BottomSheetModal yields touch-start to ScrollView and constrains scroll viewport', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/ui/BottomSheetModal.tsx'), 'utf8');
  assert.match(src, /className="shrink-0"/);
  assert.match(src, /className="shrink min-h-0"/);
  assert.match(src, /!scrollableRef\.current/);
  assert.match(src, /onPanResponderTerminationRequest: \(\) => scrollableRef\.current/);
});
