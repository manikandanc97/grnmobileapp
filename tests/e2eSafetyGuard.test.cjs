'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createIndependentApproval,
  validateE2EEnvironment,
  releaseRunId,
  assertAuthenticatedTestSession,
  assertSafeCleanup,
  assertSafeStorageCleanup,
  createE2ERunContext,
  createGuardedMutationClient,
} = require('./helpers/e2eSafetyGuard.cjs');

const APPROVED_REF = 'testprojref1234567890';
const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';
const UNAPPROVED_ACCOUNT = '99999999-9999-4999-8999-999999999999';

function makeApproval() {
  return createIndependentApproval({
    approvedProjectRefs: [APPROVED_REF],
    designatedTestAccountIds: [ACCOUNT_A, ACCOUNT_B],
  });
}

let runCounter = 0;
function makeValidConfig(overrides = {}) {
  runCounter += 1;
  return {
    NODE_ENV: 'test',
    E2E_TEST_OPT_IN: 'true',
    E2E_ALLOWED_SUPABASE_REF: APPROVED_REF,
    E2E_SUPABASE_URL: `https://${APPROVED_REF}.supabase.co`,
    E2E_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_dummy_key_for_unit_test',
    E2E_TEST_ACCOUNT_A_ID: ACCOUNT_A,
    E2E_TEST_ACCOUNT_B_ID: ACCOUNT_B,
    E2E_RUN_ID: `GRN-E2E-20261202-${String(runCounter).padStart(3, '0')}`,
    ...overrides,
  };
}

test('rejects missing E2E_TEST_OPT_IN even when NODE_ENV=test', () => {
  const cfg = makeValidConfig();
  delete cfg.E2E_TEST_OPT_IN;
  assert.throws(() => validateE2EEnvironment(cfg, makeApproval()), /E2E_TEST_OPT_IN=true/);
});

test('rejects disabled E2E_TEST_OPT_IN=false', () => {
  assert.throws(
    () => validateE2EEnvironment(makeValidConfig({ E2E_TEST_OPT_IN: 'false' }), makeApproval()),
    /E2E_TEST_OPT_IN=true/
  );
});

test('rejects missing or empty designated account allowlist', () => {
  assert.throws(
    () => createIndependentApproval({ approvedProjectRefs: [APPROVED_REF] }),
    /designatedTestAccountIds must contain at least 2/
  );
  assert.throws(
    () => createIndependentApproval({ approvedProjectRefs: [APPROVED_REF], designatedTestAccountIds: [] }),
    /designatedTestAccountIds must contain at least 2/
  );
});

test('rejects missing or empty approved project reference', () => {
  assert.throws(
    () => createIndependentApproval({ approvedProjectRefs: [], designatedTestAccountIds: [ACCOUNT_A, ACCOUNT_B] }),
    /approvedProjectRefs must be a non-empty array/
  );
  assert.throws(
    () => validateE2EEnvironment(makeValidConfig({ E2E_ALLOWED_SUPABASE_REF: '' }), makeApproval()),
    /E2E_ALLOWED_SUPABASE_REF/
  );
});

test('rejects project self-approval and account self-approval attempts', () => {
  const cfg = makeValidConfig();
  assert.throws(
    () =>
      validateE2EEnvironment(cfg, {
        approvedProjectRefs: [cfg.E2E_ALLOWED_SUPABASE_REF],
        designatedTestAccountIds: [cfg.E2E_TEST_ACCOUNT_A_ID, cfg.E2E_TEST_ACCOUNT_B_ID],
      }),
    /SELF_APPROVAL_BLOCKED/
  );
  assert.throws(
    () =>
      createIndependentApproval({
        approvedProjectRefs: [APPROVED_REF],
        designatedTestAccountIds: [ACCOUNT_A, ACCOUNT_B],
        source: 'target_env',
      }),
    /SELF_APPROVAL_BLOCKED/
  );
});

test('rejects incorrect project reference and unapproved account UUID', () => {
  assert.throws(
    () =>
      validateE2EEnvironment(makeValidConfig({ E2E_ALLOWED_SUPABASE_REF: 'wrongprojref123456' }), makeApproval()),
    /not in the approved test allowlist/
  );
  assert.throws(
    () =>
      validateE2EEnvironment(makeValidConfig({ E2E_TEST_ACCOUNT_B_ID: UNAPPROVED_ACCOUNT }), makeApproval()),
    /must both be in designatedTestAccountIds/
  );
});

test('rejects missing, invalid UUID, and duplicate account IDs', () => {
  assert.throws(
    () => validateE2EEnvironment(makeValidConfig({ E2E_TEST_ACCOUNT_A_ID: '' }), makeApproval()),
    /E2E_TEST_ACCOUNT_A_ID and E2E_TEST_ACCOUNT_B_ID/
  );
  assert.throws(
    () => validateE2EEnvironment(makeValidConfig({ E2E_TEST_ACCOUNT_A_ID: 'not-a-uuid' }), makeApproval()),
    /valid UUIDs/
  );
  assert.throws(
    () => validateE2EEnvironment(makeValidConfig({ E2E_TEST_ACCOUNT_B_ID: ACCOUNT_A }), makeApproval()),
    /must be distinct UUIDs/
  );
});

test('rejects authentication identity mismatch and safety guard bypass attempts', () => {
  const env = validateE2EEnvironment(makeValidConfig(), makeApproval());

  assert.throws(
    () => assertAuthenticatedTestSession(UNAPPROVED_ACCOUNT, env, 'A'),
    /does not match E2E_TEST_ACCOUNT_A_ID/
  );
  assert.throws(
    () => createE2ERunContext({ ...env, validated: false }),
    /BYPASS_BLOCKED/
  );
  assert.throws(
    () => createGuardedMutationClient({ isValidated: () => false }, ACCOUNT_A, env, 'A', {}),
    /BYPASS_BLOCKED/
  );
});

test('rejects pre-existing record upsert and unauthorized mutation', () => {
  const env = validateE2EEnvironment(makeValidConfig(), makeApproval());
  const ctx = createE2ERunContext(env);
  const client = createGuardedMutationClient(ctx, ACCOUNT_A, env, 'A', {
    insert: async () => ({ id: 'new-1' }),
    update: async () => ({}),
    upsert: async () => ({}),
    remove: async () => ({}),
  });

  assert.throws(
    () => ctx.assertCanUpsertRecord('site_labor_daily', 'pre-existing-labor-1', true, ACCOUNT_A),
    /Cannot upsert pre-existing record/
  );
  assert.throws(
    () => ctx.assertCanMutateRecord('sites', 'pre-existing-site', ACCOUNT_A),
    /was not created in run/
  );
  assert.ok(client);
});

test('rejects duplicate run identifier', () => {
  const cfg = makeValidConfig({ E2E_RUN_ID: 'GRN-E2E-DUP-CHECK-01' });
  validateE2EEnvironment(cfg, makeApproval());
  assert.throws(() => validateE2EEnvironment(cfg, makeApproval()), /Duplicate E2E_RUN_ID/);
  releaseRunId('GRN-E2E-DUP-CHECK-01');
});

test('rejects unsafe cleanup attempts (TRUNCATE, untracked ID, cross-owner storage)', () => {
  assert.throws(
    () =>
      assertSafeCleanup({
        runId: 'GRN-E2E-20261202-01',
        trackedIds: ['site-1'],
        requestedIds: ['site-1'],
        expectedOwnerId: ACCOUNT_A,
        recordOwnerId: ACCOUNT_A,
        operation: 'TRUNCATE',
      }),
    /forbidden/
  );
  assert.throws(
    () =>
      assertSafeStorageCleanup({
        runId: 'GRN-E2E-20261202-01',
        trackedPaths: [`${ACCOUNT_B}/site-1/img.jpg`],
        requestedPaths: [`${ACCOUNT_B}/site-1/img.jpg`],
        expectedOwnerId: ACCOUNT_A,
      }),
    /does not belong to owner/
  );
});

test('covers workers, attendance, payroll, retained records, and partial failure FK cleanup order', async () => {
  const env = validateE2EEnvironment(makeValidConfig(), makeApproval());
  const ctx = createE2ERunContext(env);

  ctx.trackStoragePath('site-images', `${ACCOUNT_A}/site-1/cover.jpg`, ACCOUNT_A);
  ctx.trackRecord('notifications', 'notif-1', ACCOUNT_A);
  ctx.trackRecord('payroll_records', 'pay-1', ACCOUNT_A);
  ctx.trackRecord('attendance', 'att-1', ACCOUNT_A);
  ctx.trackRecord('workers', 'wrk-1', ACCOUNT_A);
  ctx.trackRecord('material_movements', 'mov-1', ACCOUNT_A);
  ctx.trackRecord('site_cash_transactions', 'cash-1', ACCOUNT_A);
  ctx.trackRecord('expenses', 'exp-1', ACCOUNT_A);
  ctx.trackRecord('materials', 'mat-1', ACCOUNT_A);
  ctx.trackRecord('site_labor_daily', 'lab-1', ACCOUNT_A);
  ctx.trackRecord('sites', 'site-1', ACCOUNT_A);

  const calls = [];
  const result = await ctx.runSafeCleanup({
    deleteStorage: async (bucket, path) => {
      calls.push(`storage:${bucket}:${path}`);
    },
    deleteRecord: async (table, id) => {
      calls.push(`delete:${table}:${id}`);
    },
    softDeleteRecord: async (table, id) => {
      calls.push(`soft:${table}:${id}`);
      if (table === 'expenses') {
        throw new Error('simulated partial soft-delete failure');
      }
    },
  });

  assert.deepEqual(calls, [
    `storage:site-images:${ACCOUNT_A}/site-1/cover.jpg`,
    'delete:notifications:notif-1',
    'soft:workers:wrk-1',
    'delete:site_cash_transactions:cash-1',
    'soft:expenses:exp-1',
    'soft:materials:mat-1',
    'soft:sites:site-1',
  ]);
  assert.equal(result.deleted.length, 3);
  assert.equal(result.softDeleted.length, 3);
  assert.deepEqual(
    result.retained.map((r) => r.target),
    ['payroll_records', 'attendance', 'material_movements', 'site_labor_daily']
  );
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].target, 'expenses');
});
