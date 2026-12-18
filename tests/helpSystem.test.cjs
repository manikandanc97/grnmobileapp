'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function loadTs(relPath) {
  const source = readSrc(relPath);
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', output)(require, mod, mod.exports);
  return mod.exports;
}

test('Centralized help registry defines all 9 selective HelpIds with valid content', () => {
  const { HELP_CONTENT_REGISTRY, getHelpEntry } = loadTs('src/lib/helpContent.ts');
  const expectedIds = [
    'home.financial_overview',
    'site.overview_budget',
    'site.accounts_summary',
    'site.accounts_entries_vs_salary',
    'expense.add_entry',
    'site.labour_attendance',
    'salary.weekly_overview',
    'reports.filters_and_export',
    'sync.offline_and_queue',
  ];

  assert.deepEqual(Object.keys(HELP_CONTENT_REGISTRY).sort(), expectedIds.slice().sort());

  for (const id of expectedIds) {
    const entry = getHelpEntry(id);
    assert.equal(entry.id, id);
    assert.ok(entry.title.length > 0, `Missing title for ${id}`);
    assert.ok(entry.tooltipSummary.length > 0, `Missing tooltipSummary for ${id}`);
    assert.ok(Array.isArray(entry.details) && entry.details.length > 0, `Missing details for ${id}`);
    assert.ok(Array.isArray(entry.types) && entry.types.length > 0, `Missing types for ${id}`);
  }
});

test('App Guide covers all 14 core topics offline with valid linked helpIds', () => {
  const { APP_GUIDE_TOPICS, HELP_CONTENT_REGISTRY } = loadTs('src/lib/helpContent.ts');
  assert.equal(APP_GUIDE_TOPICS.length, 14);

  const seenIds = new Set();
  for (const topic of APP_GUIDE_TOPICS) {
    assert.ok(!seenIds.has(topic.id), `Duplicate topic id: ${topic.id}`);
    seenIds.add(topic.id);
    assert.ok(topic.title.length > 0);
    assert.ok(topic.summary.length > 0);
    assert.ok(topic.keywords.length > 0);
    if (topic.helpId) {
      assert.ok(HELP_CONTENT_REGISTRY[topic.helpId], `Missing linked helpId ${topic.helpId}`);
    }
  }
});

test('AppTooltip positioning logic prefers above, flips below near top, and respects safe bounds', () => {
  // Extract computeTooltipPosition without requiring React Native runtime
  const source = readSrc('src/components/help/AppTooltip.tsx');
  const startIdx = source.indexOf('const TOOLTIP_MAX_WIDTH');
  const endIdx = source.indexOf('function TooltipPointer');
  assert.ok(startIdx !== -1 && endIdx !== -1 && endIdx > startIdx, 'computeTooltipPosition block should exist');

  const snippet = source
    .slice(startIdx, endIdx)
    .replace('export function computeTooltipPosition', 'function computeTooltipPosition');

  const tokens = loadTs('src/constants/tokens.ts');
  const transpiled = ts.transpileModule(`${snippet}\nmodule.exports = { computeTooltipPosition };`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  const mod = { exports: {} };
  new Function('Radius', 'module', 'exports', transpiled)(tokens.Radius, mod, mod.exports);
  const { computeTooltipPosition } = mod.exports;

  // 1. Plenty of space above -> places above trigger
  const above = computeTooltipPosition({
    anchor: { x: 180, y: 360, width: 24, height: 24 },
    tooltipWidth: 300,
    tooltipHeight: 140,
    windowWidth: 390,
    windowHeight: 844,
    safeTop: 44,
    safeBottom: 34,
    safeLeft: 0,
    safeRight: 0,
    keyboardHeight: 0,
  });
  assert.equal(above.placement, 'top');
  assert.ok(above.top < 360);
  assert.ok(above.left >= 12);
  assert.ok(above.left + above.width <= 390 - 12);
  assert.equal(above.showArrow, true);

  // 2. Near top edge -> flips below trigger
  const below = computeTooltipPosition({
    anchor: { x: 180, y: 70, width: 24, height: 24 },
    tooltipWidth: 300,
    tooltipHeight: 140,
    windowWidth: 390,
    windowHeight: 844,
    safeTop: 44,
    safeBottom: 34,
    safeLeft: 0,
    safeRight: 0,
    keyboardHeight: 0,
  });
  assert.equal(below.placement, 'bottom');
  assert.ok(below.top > 94);
  assert.equal(below.showArrow, true);

  // 3. Keyboard visible -> stays above keyboard
  const withKeyboard = computeTooltipPosition({
    anchor: { x: 180, y: 500, width: 24, height: 24 },
    tooltipWidth: 300,
    tooltipHeight: 140,
    windowWidth: 390,
    windowHeight: 844,
    safeTop: 44,
    safeBottom: 34,
    safeLeft: 0,
    safeRight: 0,
    keyboardHeight: 320,
  });
  assert.ok(withKeyboard.top + 140 <= 844 - 320 - 12);
});

test('All selective help locations, App Guide route, and HelpProvider are wired', () => {
  const checks = [
    ['src/app/_layout.tsx', 'HelpProvider'],
    ['src/app/(app)/_layout.tsx', 'more/app-guide'],
    ['src/app/(app)/(tabs)/profile.tsx', '/(app)/more/app-guide'],
    ['src/app/(app)/(tabs)/profile.tsx', 'sync.offline_and_queue'],
    ['src/components/dashboard/OverviewSection.tsx', 'home.financial_overview'],
    ['src/components/sites/details/SiteOverviewTab.tsx', 'site.overview_budget'],
    ['src/components/sites/details/SiteAccountsTab.tsx', 'site.accounts_summary'],
    ['src/components/sites/details/SiteAccountsTab.tsx', 'site.accounts_entries_vs_salary'],
    ['src/components/sites/details/SiteQuickExpenseModal.tsx', 'expense.add_entry'],
    ['src/components/sites/details/SiteLabourTab.tsx', 'site.labour_attendance'],
    ['src/components/sites/details/SiteWeeklySalaryView.tsx', 'salary.weekly_overview'],
    ['src/components/search/SmartSearchView.tsx', 'reports.filters_and_export'],
    ['src/components/sites/details/SiteDetailsDialogs.tsx', 'labour_settlement'],
  ];

  for (const [file, token] of checks) {
    const content = readSrc(file);
    assert.ok(content.includes(token), `Expected ${file} to include "${token}"`);
  }
});
