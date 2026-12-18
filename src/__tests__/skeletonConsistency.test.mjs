import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const SRC_DIR = path.join(ROOT, 'src');

function walkSourceFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkSourceFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

function readSrc(relPath) {
  return fs.readFileSync(path.join(SRC_DIR, relPath), 'utf8');
}

function sliceFunctionBody(source, fnName) {
  const start = source.indexOf(`export function ${fnName}`);
  assert.notEqual(start, -1, `Expected to find export function ${fnName}`);
  const nextExport = source.indexOf('\nexport function ', start + 1);
  const stylesStart = source.indexOf('\nconst styles = StyleSheet.create', start + 1);
  const candidates = [nextExport, stylesStart].filter((idx) => idx !== -1);
  const end = candidates.length > 0 ? Math.min(...candidates) : source.length;
  return source.slice(start, end);
}

test('no ActivityIndicator remains anywhere in src/', () => {
  const files = walkSourceFiles(SRC_DIR);
  const offenders = [];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    if (/\bActivityIndicator\b/.test(content)) {
      offenders.push(path.relative(ROOT, file));
    }
  }
  assert.deepEqual(offenders, [], `Found ActivityIndicator in: ${offenders.join(', ')}`);
});

test('only LoadingSkeleton uses Animated.loop for pulse animation', () => {
  const files = walkSourceFiles(SRC_DIR);
  const loopFiles = [];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    if (/\bAnimated\.loop\b|\bwithRepeat\b/.test(content)) {
      loopFiles.push(path.relative(ROOT, file).replace(/\\/g, '/'));
    }
  }
  assert.deepEqual(loopFiles, ['src/components/ui/LoadingSkeleton.tsx']);
});

test('LoadingSkeleton enforces reduced motion, accessibility hiding, and unmount cleanup', () => {
  const src = readSrc('components/ui/LoadingSkeleton.tsx');
  assert.match(src, /AccessibilityInfo\.isReduceMotionEnabled/);
  assert.match(src, /accessibilityElementsHidden/);
  assert.match(src, /importantForAccessibility="no-hide-descendants"/);
  assert.match(src, /if \(subscriberCount === 0\)[\s\S]*stopSharedPulse\(\)/);
});

test('WeeklySalarySkeleton matches SiteWeeklySalaryView structure without legacy drift', () => {
  const coreSkeletons = readSrc('components/skeletons/CoreScreenSkeletons.tsx');
  const weeklyBody = sliceFunctionBody(coreSkeletons, 'WeeklySalarySkeleton');
  const weeklyView = readSrc('components/sites/details/SiteWeeklySalaryView.tsx');

  // Wrapper uses weeklyWrap (no extra outer padding since SiteWeeklySalaryView already applies px-screen-x pt-md)
  assert.match(weeklyBody, /style=\{styles\.weeklyWrap\}/);
  assert.doesNotMatch(weeklyBody, /styles\.listWrap/);
  assert.match(weeklyView, /<View className="px-screen-x pt-md">/);

  // Required Weekly Salary sections present
  assert.match(weeklyBody, /Month Navigation \+ Settings Icon/);
  assert.match(weeklyBody, /Week Selectors/);
  assert.match(weeklyBody, /\[0, 1, 2, 3\]\.map/);
  assert.match(weeklyBody, /Selected Date Range Bar/);
  assert.match(weeklyBody, /Work-Group Salary Cards/);
  assert.match(weeklyBody, /styles\.weeklyGridBox/);
  assert.match(weeklyBody, /Weekly Salary Summary & Action Card/);
  assert.match(weeklyBody, /\[0, 1, 2\]\.map/);
  assert.match(weeklyBody, /height=\{48\}/);

  // Outdated Weekly Salary placeholders removed
  assert.doesNotMatch(weeklyBody, /Weekly holiday selector/i);
  assert.doesNotMatch(weeklyBody, /Masonry Weekly Attendance/i);
  assert.doesNotMatch(weeklyBody, /Other Trade Summary/i);
});

test('SiteCostCashTabSkeleton matches SiteAccountsTab 2x2 Financial Summary and sticky controls', () => {
  const detailSkeletons = readSrc('components/skeletons/DetailAndFormSkeletons.tsx');
  const accountsBody = sliceFunctionBody(detailSkeletons, 'SiteCostCashTabSkeleton');

  assert.match(accountsBody, /Financial Summary 2x2 Grid Card/);
  assert.match(accountsBody, /Sticky Controls: Segmented Control \+ Search\/Filter/);
  assert.match(accountsBody, /All Entries Heading/);
  assert.match(accountsBody, /Ledger Entry Rows/);
  assert.doesNotMatch(accountsBody, /Petty Cash Book/i);
});

test('SiteOverviewTabSkeleton cover image matches 16:9 SiteCoverPhoto aspect ratio', () => {
  const detailSkeletons = readSrc('components/skeletons/DetailAndFormSkeletons.tsx');
  const overviewBody = sliceFunctionBody(detailSkeletons, 'SiteOverviewTabSkeleton');
  assert.match(overviewBody, /aspectRatio:\s*16\s*\/\s*9/);
});
