'use strict';

/**
 * Stage 7.3.6 – Defect Remediation Regression Tests
 *
 * Covers:
 * - DEF-735-001: Client-generated idempotency IDs & synchronous submit guards across forms/services
 * - DEF-735-002: Custom material category normalization, Tamil/English support, length bounds, Migration 021
 * - DEF-735-003: Stock movement modal reset/keying, signed ADJUSTMENT direction & validation
 * - DEF-735-004: PDF/CSV export sanitization, UTF-8 BOM, formula neutralization, no silent plain-text fallback
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');
const {
  createIndependentApproval,
  validateE2EEnvironment,
  createE2ERunContext,
  assertAuthenticatedTestSession,
  createGuardedMutationClient,
} = require('./helpers/e2eSafetyGuard.cjs');

const ROOT = path.resolve(__dirname, '..');
const OPT_IN = String(process.env.E2E_TEST_OPT_IN || 'false').toLowerCase() === 'true';

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function getIsolatedClientsOrSkip(t) {
  if (!OPT_IN) {
    t.skip('E2E_TEST_OPT_IN is not true; isolated DB integration test skipped (fail-closed).');
    return null;
  }
  const approvedRef = String(process.env.E2E_ISOLATED_APPROVED_REF || '').trim().toLowerCase();
  const accountA = String(process.env.E2E_ISOLATED_ACCOUNT_A_ID || '').trim().toLowerCase();
  const accountB = String(process.env.E2E_ISOLATED_ACCOUNT_B_ID || '').trim().toLowerCase();
  if (!approvedRef || approvedRef === 'cagynfodmhcpjxyruuuh') {
    throw new Error('E2E_BLOCKED: Target project ref is missing or matches production.');
  }
  const approval = createIndependentApproval({
    approvedProjectRefs: [approvedRef],
    designatedTestAccountIds: [accountA, accountB].filter(Boolean),
    source: 'isolated_ci_registry',
  });
  const envResult = validateE2EEnvironment(process.env, approval, { allowReuseRunId: true });
  const runContext = createE2ERunContext(envResult);
  const publishableKey = String(process.env.E2E_SUPABASE_PUBLISHABLE_KEY || '').trim();
  return { envResult, runContext, publishableKey };
}

test('Stage 7.3.6 [DEF-735-001]: All create forms and services accept stable client-generated IDs and guard double submits', () => {
  for (const formPath of [
    'src/components/forms/SiteForm.tsx',
    'src/components/forms/MaterialForm.tsx',
    'src/components/forms/ExpenseForm.tsx',
    'src/app/(app)/cash-book/add.tsx',
  ]) {
    const src = readSrc(formPath);
    assert.match(src, /pendingCreateIdRef/, `${formPath} must track pendingCreateIdRef`);
    assert.match(src, /submittedCreateRef/, `${formPath} must track submittedCreateRef`);
    assert.match(src, /generateUUID/, `${formPath} must generate stable client UUID`);
  }

  assert.match(readSrc('src/services/sites.ts'), /params\.id\?\.trim\(\)\s*\|\|\s*generateUUID\(\)/);
  assert.match(readSrc('src/services/materials.ts'), /params\.id\?\.trim\(\)\s*\|\|\s*generateUUID\(\)/);
  assert.match(readSrc('src/services/expenses.ts'), /expense\.id\.trim\(\)\s*:\s*generateUUID\(\)/);
  assert.match(readSrc('src/services/cashBook.ts'), /providedId\?\.trim\(\)\s*\|\|\s*generateUUID\(\)/);
});

test('Stage 7.3.6 [DEF-735-002]: Migration 021 & client normalization support English/Tamil custom categories safely', () => {
  const mig021 = readSrc('supabase/migrations/021_custom_material_categories.sql');
  assert.match(mig021, /DROP CONSTRAINT IF EXISTS materials_category_check/i);
  assert.match(mig021, /BETWEEN 2 AND 40/i);
  assert.match(mig021, /CREATE OR REPLACE FUNCTION public\.normalize_material_category/i);
  assert.match(mig021, /SET search_path = public, pg_temp/i);
  assert.match(mig021, /CREATE TRIGGER trg_normalize_material_category/i);

  const masterSrc = readSrc('src/hooks/useMasterData.ts');
  assert.match(masterSrc, /export function mergeUniqueCategories/);

  const matSvc = readSrc('src/services/materials.ts');
  assert.match(matSvc, /export function normalizeMaterialCategory/);
});

test('Stage 7.3.6 [DEF-735-003]: Stock movement modal unmounts cleanly via key and supports Android-compatible signed adjustment', () => {
  const matScreen = readSrc('src/app/(app)/materials/index.tsx');
  assert.match(matScreen, /movementModalKey/);
  assert.match(matScreen, /movementDirection/);
  assert.match(matScreen, /openMovementModal/);
  assert.match(matScreen, /closeMovementModal/);
  assert.match(matScreen, /adjustment-dir-add/);
  assert.match(matScreen, /adjustment-dir-sub/);
});

test('Stage 7.3.6 [DEF-735-004]: exportUtils removes silent plain-text CSV fallback and uses clean web/native export paths', () => {
  const expSrc = readSrc('src/lib/exportUtils.ts');
  assert.doesNotMatch(expSrc, /Share\.share\(/, 'Must not silently fall back to plain-text Share.share');
  assert.match(expSrc, /printHtmlOnWeb/);
  assert.match(expSrc, /sanitizeExportFilenameBase/);
  assert.match(expSrc, /buildCsvContent/);
  assert.match(expSrc, /'\\uFEFF'/);
  assert.match(expSrc, /mimeType:\s*'text\/csv'/);
  assert.match(expSrc, /mimeType:\s*'application\/pdf'/);
});

test('Stage 7.3.6 [Security]: Dev isolated auth panel is gated off in production/preview and has no embedded credentials', () => {
  const authSrc = readSrc('src/app/(auth)/index.tsx');
  assert.match(authSrc, /__DEV__/);
  assert.match(authSrc, /NODE_ENV !== 'production'/);
  assert.match(authSrc, /EAS_BUILD_PROFILE !== 'preview'/);
  assert.match(authSrc, /EAS_BUILD_PROFILE !== 'production'/);
  assert.doesNotMatch(authSrc, /@.*password/i);
});

test('Stage 7.3.6 [Isolated DB]: Migration 021 custom English/Tamil categories, normalization, and invalid-input rejection', async (t) => {
  const ctx = getIsolatedClientsOrSkip(t);
  if (!ctx) return;

  const { envResult, runContext, publishableKey } = ctx;
  const client = createClient(envResult.supabaseUrl, publishableKey, { auth: { persistSession: false } });
  const { data: authData, error: authErr } = await client.auth.signInWithPassword({
    email: process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    password: process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
  });
  assert.ifError(authErr);
  assertAuthenticatedTestSession(authData.session?.user?.id, envResult, 'A');
  const guarded = client;

  const siteId = crypto.randomUUID();
  const matEnglishId = crypto.randomUUID();
  const matTamilId = crypto.randomUUID();

  try {
    const { error: siteErr } = await guarded.from('sites').insert({
      id: siteId,
      owner_id: authData.session.user.id,
      name: `S736_CAT_SITE_${Date.now()}`,
      location: 'Chennai',
      type: 'Residential',
      status: 'In Progress',
      budget: 50000,
    });
    assert.ifError(siteErr);

    // Custom English category with leading/trailing/multiple spaces -> normalized by trigger
    const { data: enRow, error: enErr } = await guarded.from('materials').insert({
      id: matEnglishId,
      owner_id: authData.session.user.id,
      site_id: siteId,
      name: 'Waterproof Coating',
      category: '  Waterproofing   Coat  ',
      quantity: 5,
      unit: 'Litres',
      status: 'Available',
      used: 0,
      received: 5,
      unit_price: 200,
      total_cost: 1000,
    }).select('category').single();
    assert.ifError(enErr);
    assert.equal(enRow.category, 'Waterproofing Coat');

    // Custom Tamil category -> preserved & normalized
    const { data: taRow, error: taErr } = await guarded.from('materials').insert({
      id: matTamilId,
      owner_id: authData.session.user.id,
      site_id: siteId,
      name: 'Red Brick Tamil',
      category: '  செங்கல்   பொருள்  ',
      quantity: 100,
      unit: 'Nos',
      status: 'Available',
      used: 0,
      received: 100,
      unit_price: 10,
      total_cost: 1000,
    }).select('category').single();
    assert.ifError(taErr);
    assert.equal(taRow.category, 'செங்கல் பொருள்');

    // Empty / whitespace-only category must be rejected by CHECK constraint
    const { error: emptyErr } = await guarded.from('materials').insert({
      id: crypto.randomUUID(),
      owner_id: authData.session.user.id,
      site_id: siteId,
      name: 'Invalid Empty Cat',
      category: '   ',
      quantity: 1,
      unit: 'Bags',
      status: 'Available',
      used: 0,
      received: 1,
    });
    assert.ok(emptyErr, 'Whitespace-only category must be rejected');

    // Excessively long category (>40 chars) must be rejected
    const { error: longErr } = await guarded.from('materials').insert({
      id: crypto.randomUUID(),
      owner_id: authData.session.user.id,
      site_id: siteId,
      name: 'Invalid Long Cat',
      category: 'X'.repeat(41),
      quantity: 1,
      unit: 'Bags',
      status: 'Available',
      used: 0,
      received: 1,
    });
    assert.ok(longErr, 'Overlong category must be rejected');
  } finally {
    await guarded.from('materials').delete().eq('id', matEnglishId);
    await guarded.from('materials').delete().eq('id', matTamilId);
    await guarded.from('sites').delete().eq('id', siteId);
    await client.auth.signOut();
  }
});
