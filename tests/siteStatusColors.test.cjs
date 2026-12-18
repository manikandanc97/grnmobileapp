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

test('BrandColors defines standardized project status tokens and neutral slate gray (#84939D)', () => {
  const tokens = loadTs('src/constants/tokens.ts');
  assert.equal(tokens.BrandColors.brand, '#0F5D71');
  assert.equal(tokens.BrandColors.accent, '#CB863F');
  assert.equal(tokens.BrandColors.neutral, '#84939D');

  // Financial success/error colors remain unchanged
  assert.equal(tokens.BrandColors.success, '#247252');
  assert.equal(tokens.BrandColors.error, '#B8413D');
});

test('Centralized siteStatus mapping maps In Progress, Completed, and On Hold to standardized tokens', () => {
  const siteStatus = loadTs('src/lib/siteStatus.ts');
  const tokens = loadTs('src/constants/tokens.ts');

  assert.equal(siteStatus.getSiteStatusColor('In Progress', tokens.Colors.light), '#0F5D71');
  assert.equal(siteStatus.getSiteStatusColor('On Track', tokens.Colors.light), '#0F5D71');
  assert.equal(siteStatus.getSiteStatusColor('Delayed', tokens.Colors.light), '#0F5D71');
  assert.equal(siteStatus.getSiteStatusColor('Completed', tokens.Colors.light), '#CB863F');
  assert.equal(siteStatus.getSiteStatusColor('On Hold', tokens.Colors.light), '#84939D');

  assert.equal(siteStatus.getSiteStatusStyle('In Progress').badgeTone, 'info');
  assert.equal(siteStatus.getSiteStatusStyle('Completed').badgeTone, 'accent');
  assert.equal(siteStatus.getSiteStatusStyle('On Hold').badgeTone, 'neutral');
});

test('OverviewSection, StatusBadge, SiteForm, and Sites filter reuse centralized status colors', () => {
  const overviewSrc = readSrc('src/components/dashboard/OverviewSection.tsx');
  const badgeSrc = readSrc('src/components/ui/StatusBadge.tsx');
  const siteFormSrc = readSrc('src/components/forms/SiteForm.tsx');
  const sitesTabSrc = readSrc('src/app/(app)/(tabs)/sites.tsx');

  assert.ok(overviewSrc.includes('getSiteStatusColor('));
  assert.ok(!overviewSrc.includes('function getStatusColor('));

  assert.ok(badgeSrc.includes("if (statusLower === 'completed') {\n    return 'accent';"));
  assert.ok(badgeSrc.includes("if (statusLower === 'on hold') {\n    return 'neutral';"));
  assert.ok(badgeSrc.includes("statusLower.includes('success')"));

  assert.ok(siteFormSrc.includes('getSiteStatusStyle('));
  assert.ok(sitesTabSrc.includes('getSiteStatusStyle('));
});
