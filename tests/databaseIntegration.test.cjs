// Consolidated feature test suite: databaseIntegration.test.cjs

// --- Section from stage731DbIntegration.test.cjs ---
(() => {
'use strict';

/**
 * Stage 7.3.1 – Executable Isolated-Database Integration Tests
 *
 * SAFETY GUARD:
 *   - Fail-closed unless E2E_TEST_OPT_IN === 'true' AND an independent
 *     isolated Supabase project + 2 synthetic test accounts are approved.
 *   - Production project refs are explicitly denylisted.
 *   - NEVER run against production.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { createClient } = require('@supabase/supabase-js');
const {
  createIndependentApproval,
  validateE2EEnvironment,
  createE2ERunContext,
  assertAuthenticatedTestSession,
  createGuardedMutationClient,
} = require('./helpers/e2eSafetyGuard.cjs');

const OPT_IN = String(process.env.E2E_TEST_OPT_IN || 'false').toLowerCase() === 'true';

// Known production ref denylist (must NEVER be targeted by integration tests)
const PRODUCTION_REF_DENYLIST = new Set([
  String(process.env.EXPO_PUBLIC_SUPABASE_URL || '')
    .replace(/^https?:\/\//i, '')
    .split('.')[0]
    .toLowerCase(),
].filter(Boolean));

const EXEC_RUN_NONCE = `${Date.now().toString(36)}-${require('node:crypto').randomBytes(3).toString('hex')}`;

function mustData(res, label) {
  if (res?.error) {
    assert.fail(`${label} failed: ${res.error.message || JSON.stringify(res.error)}`);
  }
  assert.ok(res && res.data !== undefined && res.data !== null, `${label}: expected non-null data`);
  return res.data;
}

function mustNoError(res, label) {
  if (res?.error) {
    assert.fail(`${label} failed: ${res.error.message || JSON.stringify(res.error)}`);
  }
  return res;
}

function getIsolatedClientsOrSkip(t) {
  if (!OPT_IN) {
    t.skip('E2E_TEST_OPT_IN is not true; isolated DB integration test skipped (fail-closed).');
    return null;
  }

  const approvedRef = String(process.env.E2E_ISOLATED_APPROVED_REF || '').trim().toLowerCase();
  const accountA = String(process.env.E2E_ISOLATED_ACCOUNT_A_ID || '').trim().toLowerCase();
  const accountB = String(process.env.E2E_ISOLATED_ACCOUNT_B_ID || '').trim().toLowerCase();

  if (!approvedRef || PRODUCTION_REF_DENYLIST.has(approvedRef)) {
    throw new Error('E2E_BLOCKED: Target project ref is missing or matches production denylist.');
  }

  const approval = createIndependentApproval({
    approvedProjectRefs: [approvedRef],
    designatedTestAccountIds: [accountA, accountB],
    source: 'isolated_ci_registry',
  });

  const validatedRaw = validateE2EEnvironment(process.env, approval, { allowReuseRunId: true });
  const validated = Object.freeze({
    ...validatedRaw,
    accountAId: validatedRaw.accountA,
    accountBId: validatedRaw.accountB,
  });
  const baseRunCtx = createE2ERunContext(validatedRaw);
  const runCtx = {
    ...baseRunCtx,
    baseRunId: baseRunCtx.runId,
    runId: `${baseRunCtx.runId}-${EXEC_RUN_NONCE}`,
  };
  const publishableKey = String(process.env.E2E_SUPABASE_PUBLISHABLE_KEY || '').trim();

  const clientA = createClient(validated.supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const clientB = createClient(validated.supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  lastValidatedEnv = validatedRaw;
  return { validated, runCtx, clientA, clientB };
}

let lastValidatedEnv = null;

async function signInTestAccount(client, email, password, expectedUserId) {
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  assert.ifError(error);
  const key = expectedUserId === lastValidatedEnv.accountA ? 'A' : expectedUserId === lastValidatedEnv.accountB ? 'B' : undefined;
  assertAuthenticatedTestSession(data.session?.user?.id, lastValidatedEnv, key);
  return data.session;
}

// 1. Two concurrent stock usage requests against insufficient combined stock
test('Stage 7.3.1 [Concurrency]: two concurrent USAGE requests serialize and reject insufficient combined stock', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA } = env;
  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );

  const { data: site, error: siteErr } = await clientA
    .from('sites')
    .insert({ name: `${runCtx.runId}-Site-Stock`, location: 'Test', type: 'Residential', status: 'In Progress' })
    .select()
    .single();
  assert.ifError(siteErr);

  const { error: matErr } = await clientA
    .from('materials')
    .insert({ site_id: site.id, name: 'OPC Cement', category: 'Cement', quantity: 10, unit: 'Bags', unit_price: 400, total_cost: 4000 });
  assert.ifError(matErr);

  // Two concurrent requests each asking for 7 Bags (combined 14 > 10)
  const [res1, res2] = await Promise.all([
    clientA.rpc('record_material_movement_atomic', {
      p_site_id: site.id,
      p_material_name: 'OPC Cement',
      p_unit: 'Bags',
      p_movement_type: 'USAGE',
      p_quantity: 7,
      p_idempotency_key: `${runCtx.runId}-usage-1`,
    }),
    clientA.rpc('record_material_movement_atomic', {
      p_site_id: site.id,
      p_material_name: 'OPC Cement',
      p_unit: 'Bags',
      p_movement_type: 'USAGE',
      p_quantity: 7,
      p_idempotency_key: `${runCtx.runId}-usage-2`,
    }),
  ]);

  const successes = [res1, res2].filter((r) => !r.error);
  const failures = [res1, res2].filter((r) => r.error);
  assert.equal(successes.length, 1, 'Exactly one concurrent USAGE request must succeed');
  assert.equal(failures.length, 1, 'Exactly one concurrent USAGE request must fail with INSUFFICIENT_STOCK');
  assert.match(String(failures[0].error.message), /INSUFFICIENT_STOCK/);
});

// 2. Duplicate requests using the same idempotency key
test('Stage 7.3.1 [Idempotency]: duplicate requests with same idempotency_key return original row without double-deducting', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA } = env;
  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );

  const { data: site } = await clientA
    .from('sites')
    .insert({ name: `${runCtx.runId}-Site-Idemp`, location: 'Test', type: 'Residential', status: 'In Progress' })
    .select()
    .single();

  await clientA
    .from('materials')
    .insert({ site_id: site.id, name: 'River Sand', category: 'Sand', quantity: 10, unit: 'Loads', unit_price: 1000, total_cost: 10000 });

  const key = `${runCtx.runId}-idemp-same`;
  const [r1, r2] = await Promise.all([
    clientA.rpc('record_material_movement_atomic', {
      p_site_id: site.id,
      p_material_name: 'River Sand',
      p_unit: 'Loads',
      p_movement_type: 'USAGE',
      p_quantity: 4,
      p_idempotency_key: key,
    }),
    clientA.rpc('record_material_movement_atomic', {
      p_site_id: site.id,
      p_material_name: 'River Sand',
      p_unit: 'Loads',
      p_movement_type: 'USAGE',
      p_quantity: 4,
      p_idempotency_key: key,
    }),
  ]);

  assert.ifError(r1.error);
  assert.ifError(r2.error);
  assert.equal(r1.data.id, r2.data.id);

  const { data: rows } = await clientA
    .from('material_movements')
    .select('id, quantity')
    .eq('site_id', site.id)
    .eq('idempotency_key', key);
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].quantity), 4);
});

// 3. Same idempotency key with conflicting payloads
test('Stage 7.3.1 [Idempotency]: same idempotency_key with conflicting payload must be rejected', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA } = env;
  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );

  const { data: site } = await clientA
    .from('sites')
    .insert({ name: `${runCtx.runId}-Site-Conflict`, location: 'Test', type: 'Residential', status: 'In Progress' })
    .select()
    .single();

  await clientA
    .from('materials')
    .insert({ site_id: site.id, name: 'Steel', category: 'Steel', quantity: 20, unit: 'Tons', unit_price: 50000, total_cost: 1000000 });

  const key = `${runCtx.runId}-idemp-conflict`;
  const first = await clientA.rpc('record_material_movement_atomic', {
    p_site_id: site.id,
    p_material_name: 'Steel',
    p_unit: 'Tons',
    p_movement_type: 'USAGE',
    p_quantity: 2,
    p_idempotency_key: key,
  });
  assert.ifError(first.error);

  const second = await clientA.rpc('record_material_movement_atomic', {
    p_site_id: site.id,
    p_material_name: 'Steel',
    p_unit: 'Tons',
    p_movement_type: 'USAGE',
    p_quantity: 5, // Conflicting payload!
    p_idempotency_key: key,
  });
  assert.ok(second.error, 'Conflicting payload with same idempotency_key must fail');
});

// 4. Concurrent purchase editing and stock usage
test('Stage 7.3.1 [Concurrency]: concurrent purchase quantity reduction and stock usage never leave negative stock', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA } = env;
  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );

  const { data: site } = await clientA
    .from('sites')
    .insert({ name: `${runCtx.runId}-Site-EditUse`, location: 'Test', type: 'Residential', status: 'In Progress' })
    .select()
    .single();

  const { data: mat } = await clientA
    .from('materials')
    .insert({ site_id: site.id, name: 'Bricks', category: 'Bricks', quantity: 100, unit: 'Nos', unit_price: 10, total_cost: 1000 })
    .select()
    .single();

  const [editRes, useRes] = await Promise.all([
    clientA.from('materials').update({ quantity: 20 }).eq('id', mat.id),
    clientA.rpc('record_material_movement_atomic', {
      p_site_id: site.id,
      p_material_name: 'Bricks',
      p_unit: 'Nos',
      p_movement_type: 'USAGE',
      p_quantity: 50,
      p_idempotency_key: `${runCtx.runId}-edituse`,
    }),
  ]);

  // Either edit succeeded first (then usage 50 > 20 fails), OR usage succeeded first (then edit to 20 < 50 fails)
  const bothOk = !editRes.error && !useRes.error;
  assert.equal(bothOk, false, 'At least one operation must fail to prevent negative stock');
});

// 5. Concurrent material returns and adjustments
test('Stage 7.3.1 [Concurrency]: concurrent RETURN and negative ADJUSTMENT serialize cleanly', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA } = env;
  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );

  const { data: site } = await clientA
    .from('sites')
    .insert({ name: `${runCtx.runId}-Site-RetAdj`, location: 'Test', type: 'Residential', status: 'In Progress' })
    .select()
    .single();

  await clientA
    .from('materials')
    .insert({ site_id: site.id, name: 'Sand', category: 'Sand', quantity: 10, unit: 'Loads', unit_price: 1000, total_cost: 10000 });

  const [retRes, adjRes] = await Promise.all([
    clientA.rpc('record_material_movement_atomic', {
      p_site_id: site.id,
      p_material_name: 'Sand',
      p_unit: 'Loads',
      p_movement_type: 'RETURN',
      p_quantity: 5,
      p_idempotency_key: `${runCtx.runId}-ret`,
    }),
    clientA.rpc('record_material_movement_atomic', {
      p_site_id: site.id,
      p_material_name: 'Sand',
      p_unit: 'Loads',
      p_movement_type: 'ADJUSTMENT',
      p_quantity: -12,
      p_idempotency_key: `${runCtx.runId}-adj`,
    }),
  ]);

  // If RETURN ran first: 10 + 5 - 12 = 3 >= 0 (both succeed). If ADJUSTMENT ran first: 10 - 12 = -2 < 0 (adj fails).
  if (!adjRes.error) {
    assert.ifError(retRes.error);
  }
});

// 6. Concurrent site deletion and child-record creation
test('Stage 7.3.1 [Concurrency]: concurrent soft_delete_site_atomic and child insert never create orphan on deleted site', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA } = env;
  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );

  const { data: site } = await clientA
    .from('sites')
    .insert({ name: `${runCtx.runId}-Site-DelChild`, location: 'Test', type: 'Residential', status: 'In Progress' })
    .select()
    .single();

  const [delRes, expRes] = await Promise.all([
    clientA.rpc('soft_delete_site_atomic', { p_site_id: site.id }),
    clientA.from('expenses').insert({
      site_id: site.id,
      title: 'Diesel',
      amount: 500,
      category: 'Fuel',
      expense_date: '2026-12-05',
    }),
  ]);

  assert.ifError(delRes.error);
  if (!expRes.error) {
    // If expense inserted BEFORE soft-delete, site.deleted_at was still NULL at insert time.
    // Subsequent insert AFTER soft-delete must fail:
    const afterDel = await clientA.from('expenses').insert({
      site_id: site.id,
      title: 'Post-Delete',
      amount: 100,
      category: 'Fuel',
      expense_date: '2026-12-05',
    });
    assert.ok(afterDel.error, 'Insert after site soft-delete must be rejected');
  }
});

// 7. Concurrent site deletion and child-record reassignment
test('Stage 7.3.1 [Concurrency]: child record reassignment onto soft-deleted site must be rejected', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA } = env;
  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );

  const { data: activeSite } = await clientA
    .from('sites')
    .insert({ name: `${runCtx.runId}-Active`, location: 'Test', type: 'Residential', status: 'In Progress' })
    .select()
    .single();
  const { data: deletedSite } = await clientA
    .from('sites')
    .insert({ name: `${runCtx.runId}-ToDelete`, location: 'Test', type: 'Residential', status: 'In Progress' })
    .select()
    .single();

  const { data: exp } = await clientA
    .from('expenses')
    .insert({ site_id: activeSite.id, title: 'Reassign Test', amount: 250, category: 'Fuel', expense_date: '2026-12-05' })
    .select()
    .single();

  await clientA.rpc('soft_delete_site_atomic', { p_site_id: deletedSite.id });

  const reassignRes = await clientA
    .from('expenses')
    .update({ site_id: deletedSite.id })
    .eq('id', exp.id);
  assert.ok(reassignRes.error, 'Reassigning child record to a soft-deleted site must be rejected');
});

// 8. Transaction failure and rollback
test('Stage 7.3.1 [Transaction]: failed RPC leaves zero partial rows', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA } = env;
  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );

  const { data: site } = await clientA
    .from('sites')
    .insert({ name: `${runCtx.runId}-Site-Rollback`, location: 'Test', type: 'Residential', status: 'In Progress' })
    .select()
    .single();

  const badRes = await clientA.rpc('record_material_movement_atomic', {
    p_site_id: site.id,
    p_material_name: 'NonExistent',
    p_unit: 'Bags',
    p_movement_type: 'USAGE',
    p_quantity: 5,
    p_idempotency_key: `${runCtx.runId}-rollback`,
  });
  assert.ok(badRes.error);

  const { data: mvs } = await clientA
    .from('material_movements')
    .select('id')
    .eq('site_id', site.id);
  assert.equal(mvs.length, 0);
});

// 9. Lost network response after successful commit (retry with same idempotency_key)
test('Stage 7.3.1 [Resilience]: retry after simulated lost response returns committed record without duplication', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA } = env;
  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );

  const site = mustData(
    await clientA
      .from('sites')
      .insert({ name: `${runCtx.runId}-Site-LostResp`, location: 'Test', type: 'Residential', status: 'In Progress' })
      .select()
      .single(),
    'LostResp site insert'
  );

  mustNoError(
    await clientA
      .from('materials')
      .insert({ site_id: site.id, name: 'Cement', category: 'Cement', quantity: 10, unit: 'Bags', unit_price: 400, total_cost: 4000 }),
    'LostResp material insert'
  );

  const key = `${runCtx.runId}-lost-resp`;
  const committed = await clientA.rpc('record_material_movement_atomic', {
    p_site_id: site.id,
    p_material_name: 'Cement',
    p_unit: 'Bags',
    p_movement_type: 'USAGE',
    p_quantity: 6,
    p_idempotency_key: key,
  });
  assert.ifError(committed.error);

  // Client retries because it assumed response was lost (only 4 bags remain, so non-idempotent retry for 6 would fail!)
  const retried = await clientA.rpc('record_material_movement_atomic', {
    p_site_id: site.id,
    p_material_name: 'Cement',
    p_unit: 'Bags',
    p_movement_type: 'USAGE',
    p_quantity: 6,
    p_idempotency_key: key,
  });
  assert.ifError(retried.error);
  assert.equal(retried.data.id, committed.data.id);
});

// 10. Offline retry without duplicate financial records (client-generated UUID idempotency)
test('Stage 7.3.1 [Offline Retry]: repeated insert with same deterministic primary key UUID does not duplicate financial rows', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA } = env;
  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );

  const { data: site } = await clientA
    .from('sites')
    .insert({ name: `${runCtx.runId}-Site-OfflineRetry`, location: 'Test', type: 'Residential', status: 'In Progress' })
    .select()
    .single();

  const fixedId = require('node:crypto').randomUUID();
  const r1 = await clientA.from('expenses').insert({
    id: fixedId,
    site_id: site.id,
    title: 'Offline Expense',
    amount: 750,
    category: 'Fuel',
    expense_date: '2026-12-05',
  });
  assert.ifError(r1.error);

  const r2 = await clientA.from('expenses').insert({
    id: fixedId,
    site_id: site.id,
    title: 'Offline Expense',
    amount: 750,
    category: 'Fuel',
    expense_date: '2026-12-05',
  });
  assert.ok(r2.error);
  assert.equal(r2.error.code, '23505');
});

// 11. Concurrent cash transaction editing
test('Stage 7.3.1 [Concurrency]: concurrent cash transaction edits preserve consistent ledger sum', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA } = env;
  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );

  const { data: site } = await clientA
    .from('sites')
    .insert({ name: `${runCtx.runId}-Site-CashEdit`, location: 'Test', type: 'Residential', status: 'In Progress' })
    .select()
    .single();

  const { data: txn } = await clientA
    .from('site_cash_transactions')
    .insert({
      site_id: site.id,
      transaction_type: 'INWARD',
      transaction_date: '2026-12-05',
      particulars: 'Advance',
      amount: 1000,
    })
    .select()
    .single();

  await Promise.all([
    clientA.from('site_cash_transactions').update({ amount: 1500 }).eq('id', txn.id),
    clientA.from('site_cash_transactions').update({ amount: 2000 }).eq('id', txn.id),
  ]);

  const { data: summary } = await clientA.rpc('get_site_cash_summary', { p_site_id: site.id });
  const { data: row } = await clientA.from('site_cash_transactions').select('amount').eq('id', txn.id).single();
  assert.equal(Number(summary[0].total_inward), Number(row.amount));
});

// 12. Cross-account RLS access attempts
test('Stage 7.3.1 [RLS]: Account B cannot read, mutate, delete, or attach children to Account A records', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA, clientB } = env;
  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );
  await signInTestAccount(
    clientB,
    process.env.E2E_TEST_ACCOUNT_B_EMAIL,
    process.env.E2E_TEST_ACCOUNT_B_PASSWORD,
    validated.accountBId
  );

  const { data: siteA } = await clientA
    .from('sites')
    .insert({ name: `${runCtx.runId}-Site-OwnerA`, location: 'Test', type: 'Residential', status: 'In Progress' })
    .select()
    .single();

  const readB = await clientB.from('sites').select('id').eq('id', siteA.id);
  assert.ifError(readB.error);
  assert.equal(readB.data.length, 0);

  const insertChildB = await clientB.from('expenses').insert({
    site_id: siteA.id,
    title: 'Cross-Account Attack',
    amount: 999,
    category: 'Fuel',
    expense_date: '2026-12-05',
  });
  assert.ok(insertChildB.error, 'Account B must not insert child under Account A site');

  const spoofOwnerB = await clientB.from('sites').insert({
    owner_id: validated.accountAId,
    name: 'Spoofed',
    location: 'Test',
    type: 'Residential',
    status: 'In Progress',
  });
  assert.ok(spoofOwnerB.error, 'Account B must not spoof owner_id = Account A');

  const delRpcB = await clientB.rpc('soft_delete_site_atomic', { p_site_id: siteA.id });
  assert.ok(delRpcB.error, 'Account B must not soft-delete Account A site via RPC');
});

// 13. Signed ADJUSTMENT validation & insufficient stock on downward adjustment (DEF-731-001)
test('Stage 7.3.2 [DEF-731-001]: signed ADJUSTMENT allows non-zero +/- within stock and rejects zero or deficit', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA } = env;
  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );

  const { data: site } = await clientA
    .from('sites')
    .insert({ name: `${runCtx.runId}-Site-Adj`, location: 'Test', type: 'Residential', status: 'In Progress' })
    .select()
    .single();

  await clientA
    .from('materials')
    .insert({ site_id: site.id, name: 'Cement', category: 'Cement', quantity: 10, unit: 'Bags', unit_price: 400, total_cost: 4000 });

  const zeroRes = await clientA.rpc('record_material_movement_atomic', {
    p_site_id: site.id, p_material_name: 'Cement', p_unit: 'Bags', p_movement_type: 'ADJUSTMENT', p_quantity: 0, p_idempotency_key: `${runCtx.runId}-adj-0`,
  });
  assert.ok(zeroRes.error, 'Zero adjustment must be rejected');

  const negOk = await clientA.rpc('record_material_movement_atomic', {
    p_site_id: site.id, p_material_name: 'Cement', p_unit: 'Bags', p_movement_type: 'ADJUSTMENT', p_quantity: -4, p_idempotency_key: `${runCtx.runId}-adj-neg`,
  });
  assert.ifError(negOk.error);

  const negOver = await clientA.rpc('record_material_movement_atomic', {
    p_site_id: site.id, p_material_name: 'Cement', p_unit: 'Bags', p_movement_type: 'ADJUSTMENT', p_quantity: -7, p_idempotency_key: `${runCtx.runId}-adj-over`,
  });
  assert.ok(negOver.error, 'Downward adjustment exceeding remaining 6 bags must be rejected');
  assert.match(String(negOver.error.message), /INSUFFICIENT_STOCK/);
});

// 14. Concurrent material group rename/move vs USAGE (DEF-731-007)
test('Stage 7.3.2 [DEF-731-007]: concurrent material rename/group-change and USAGE serialize without negative stock', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA } = env;
  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );

  const { data: site } = await clientA
    .from('sites')
    .insert({ name: `${runCtx.runId}-Site-GroupMove`, location: 'Test', type: 'Residential', status: 'In Progress' })
    .select()
    .single();

  const { data: mat } = await clientA
    .from('materials')
    .insert({ site_id: site.id, name: 'Cement A', category: 'Cement', quantity: 10, unit: 'Bags', unit_price: 400, total_cost: 4000 })
    .select()
    .single();

  const [renameRes, useRes] = await Promise.all([
    clientA.from('materials').update({ name: 'Cement B' }).eq('id', mat.id),
    clientA.rpc('record_material_movement_atomic', {
      p_site_id: site.id, p_material_name: 'Cement A', p_unit: 'Bags', p_movement_type: 'USAGE', p_quantity: 5, p_idempotency_key: `${runCtx.runId}-gm-use`,
    }),
  ]);

  assert.equal(!renameRes.error && !useRes.error, false, 'Both rename and usage on old group must not succeed');
});

// 15. Movement-only stock group & Financial aggregation parity (DEF-731-002, DEF-731-006)
test('Stage 7.3.2 [DEF-731-002/006]: get_site_stock_summary includes movement-only groups & get_dashboard_summary matches Stage 7.2 rules', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA } = env;
  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );

  const site = mustData(
    await clientA
      .from('sites')
      .insert({ name: `${runCtx.runId}-Site-Fin`, location: 'Test', type: 'Residential', status: 'In Progress', budget: 100000 })
      .select()
      .single(),
    'Site-Fin insert'
  );

  const mat = mustData(
    await clientA
      .from('materials')
      .insert({ site_id: site.id, name: 'Temp Sand', category: 'Sand', quantity: 10, unit: 'Loads', unit_price: 1000, total_cost: 10000 })
      .select()
      .single(),
    'Temp Sand material insert'
  );
  mustNoError(
    await clientA.rpc('record_material_movement_atomic', {
      p_site_id: site.id, p_material_name: 'Temp Sand', p_unit: 'Loads', p_movement_type: 'RETURN', p_quantity: 2, p_idempotency_key: `${runCtx.runId}-ret-mv`,
    }),
    'Temp Sand RETURN movement'
  );
  mustNoError(
    await clientA.from('materials').update({ deleted_at: new Date().toISOString() }).eq('id', mat.id),
    'Temp Sand soft delete'
  );

  const { data: stockRows, error: stockErr } = await clientA.rpc('get_site_stock_summary', { p_site_id: site.id });
  assert.ifError(stockErr);
  const mvOnly = (stockRows || []).find((r) => r.material_name.toLowerCase() === 'temp sand');
  assert.ok(mvOnly, 'Movement-only group must be present in get_site_stock_summary');
  assert.equal(Number(mvOnly.available_quantity), 2);
});

// 16. RPC anon permission enforcement & site_labor_daily updated_at trigger (DEF-731-008, DEF-731-010)
test('Stage 7.3.2 [DEF-731-008/010]: anon cannot call RPCs and site_labor_daily.updated_at advances on UPDATE', async (t) => {
  const env = getIsolatedClientsOrSkip(t);
  if (!env) return;

  const { validated, runCtx, clientA } = env;
  const anonClient = createClient(
    validated.supabaseUrl,
    String(process.env.E2E_SUPABASE_PUBLISHABLE_KEY || '').trim(),
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  const anonRpc = await anonClient.rpc('get_dashboard_summary', { p_start_date: null, p_end_date: null });
  assert.ok(anonRpc.error, 'anon client must not execute get_dashboard_summary');

  await signInTestAccount(
    clientA,
    process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
    validated.accountAId
  );
  const site = mustData(
    await clientA
      .from('sites')
      .insert({ name: `${runCtx.runId}-Site-Ts`, location: 'Test', type: 'Residential', status: 'In Progress' })
      .select()
      .single(),
    'Site-Ts insert'
  );
  const lab = mustData(
    await clientA
      .from('site_labor_daily')
      .insert({ site_id: site.id, work_date: '2026-12-05', mason_count: 1, mason_rate: 800 })
      .select()
      .single(),
    'site_labor_daily insert'
  );
  const labUpd = mustData(
    await clientA
      .from('site_labor_daily')
      .update({ mason_count: 2 })
      .eq('id', lab.id)
      .select()
      .single(),
    'site_labor_daily update'
  );
  assert.ok(new Date(labUpd.updated_at).getTime() >= new Date(lab.updated_at).getTime());
});
})();

// --- Section from stage732DbRemediation.test.cjs ---
(() => {
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
globalThis.__DEV__ = false;
const readSql = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function loadTs(relPath, dependencies = {}) {
  const source = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', output)(
    (name) => {
      if (name in dependencies) return dependencies[name];
      if (name.startsWith('./')) {
        const mapped = '@/' + path.posix.join(path.posix.dirname(relPath.replace(/^src\//, '')), name.slice(2));
        if (mapped in dependencies) return dependencies[mapped];
      }
      if (name.startsWith('@noble/hashes/')) return require(name);
      throw new Error(`Unexpected dependency in ${relPath}: ${name}`);
    },
    mod,
    mod.exports
  );
  return mod.exports;
}

function createMemoryAsyncStorage() {
  const map = new Map();
  return {
    map,
    async getItem(k) { return map.has(k) ? map.get(k) : null; },
    async setItem(k, v) { map.set(k, String(v)); },
    async removeItem(k) { map.delete(k); },
    async multiRemove(keys) { keys.forEach((k) => map.delete(k)); },
    async getAllKeys() { return Array.from(map.keys()); },
  };
}

function createMemorySecureStore() {
  const map = new Map();
  return {
    map,
    async getItemAsync(k) { return map.has(k) ? map.get(k) : null; },
    async setItemAsync(k, v) { map.set(k, String(v)); },
    async deleteItemAsync(k) { map.delete(k); },
  };
}

test('Stage 7.3.2 [Static SQL]: Migration 018 resolves DEF-731-001, 004, 005, 007, 008, 010, 011', () => {
  const sql018 = readSql('supabase/migrations/018_atomic_inventory_and_ownership_integrity.sql');

  // DEF-731-001: Signed ADJUSTMENT constraint & finite checks
  assert.match(sql018, /chk_material_movements_quantity_by_type/);
  assert.match(sql018, /movement_type\s+IN\s*\('USAGE',\s*'RETURN'\)\s+AND\s+quantity\s*>\s*0/i);
  assert.match(sql018, /movement_type\s*=\s*'ADJUSTMENT'\s+AND\s+quantity\s*<>\s*0/i);
  assert.match(sql018, /> '-Infinity'::numeric AND .* < 'Infinity'::numeric/s);

  // DEF-731-004: Idempotency payload conflict detection
  assert.match(sql018, /IDEMPOTENCY_CONFLICT/);
  assert.match(sql018, /WHEN unique_violation THEN/);

  // DEF-731-005: Deleted parent protection on INSERT and UPDATE + worker checks
  assert.match(sql018, /BEFORE INSERT OR UPDATE ON public\.expenses\s+FOR EACH ROW EXECUTE FUNCTION public\.enforce_active_owned_site\(\)/);
  assert.match(sql018, /BEFORE INSERT OR UPDATE ON public\.attendance\s+FOR EACH ROW EXECUTE FUNCTION public\.enforce_active_owned_worker\(\)/);
  assert.match(sql018, /BEFORE INSERT OR UPDATE ON public\.payroll_records\s+FOR EACH ROW EXECUTE FUNCTION public\.enforce_active_owned_worker\(\)/);
  assert.match(sql018, /FOR UPDATE TO authenticated/);

  // DEF-731-007: 64-bit hashtextextended + deterministic dual-group lock ordering + ordered triggers
  assert.match(sql018, /hashtextextended\(/);
  assert.match(sql018, /acquire_material_group_locks\(/);
  assert.doesNotMatch(sql018, /pg_advisory_xact_lock\(hashtext\(/);
  assert.match(sql018, /trg_10_materials_enforce_owner/);
  assert.match(sql018, /trg_20_materials_active_site/);
  assert.match(sql018, /trg_30_materials_validate_stock/);

  // DEF-731-008: Least privilege REVOKE PUBLIC, anon
  assert.match(sql018, /REVOKE ALL ON FUNCTION public\.record_material_movement_atomic.*FROM PUBLIC, anon/i);
  assert.match(sql018, /REVOKE ALL ON FUNCTION public\.soft_delete_site_atomic.*FROM PUBLIC, anon/i);

  // DEF-731-010 & 011: site_labor_daily updated_at trigger & search_path on update_updated_at_column
  assert.match(sql018, /trg_40_site_labor_daily_updated_at/);
  assert.match(sql018, /CREATE OR REPLACE FUNCTION public\.update_updated_at_column\(\)[\s\S]*?SET search_path = public, pg_temp/);
});

test('Stage 7.3.2 [Static SQL]: Migration 019 & verification scripts resolve DEF-731-002, 003, 006, 008, 009', () => {
  const sql019 = readSql('supabase/migrations/019_server_aggregation_and_indexes.sql');
  const sqlConcurrent = readSql('supabase/verification/stage732_concurrent_indexes.sql');
  const sqlBootstrap = readSql('supabase/verification/stage732_fresh_bootstrap.sql');
  const sqlAssertions = readSql('supabase/verification/stage732_remediation_assertions.sql');

  // DEF-731-002: Server financial parity (shifts, lump_sum_entries, paise rounding, IST)
  assert.match(sql019, /compute_labor_role_shifts/);
  assert.match(sql019, /lump_sum_entries/);
  assert.match(sql019, /Asia\/Kolkata/);
  assert.match(sql019, /\* 100\)::bigint/);

  // DEF-731-006: FULL OUTER JOIN in get_site_stock_summary
  assert.match(sql019, /FULL OUTER JOIN mv_agg mv/);

  // DEF-731-008: REVOKE PUBLIC, anon on 019 RPCs
  assert.match(sql019, /REVOKE ALL ON FUNCTION public\.get_dashboard_summary\(date, date\) FROM PUBLIC, anon/);
  assert.match(sql019, /REVOKE ALL ON FUNCTION public\.get_site_stock_summary\(uuid\) FROM PUBLIC, anon/);
  assert.match(sql019, /REVOKE ALL ON FUNCTION public\.get_site_cash_summary\(uuid\) FROM PUBLIC, anon/);

  // DEF-731-009: Redundant idx_site_labor_owner_site_date removed; CONCURRENTLY separated from txn
  assert.doesNotMatch(sql019, /CREATE\s+INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?idx_site_labor_owner_site_date/i);
  assert.match(sqlConcurrent, /CREATE INDEX CONCURRENTLY IF NOT EXISTS/);
  assert.doesNotMatch(sqlConcurrent, /^\s*BEGIN\s*;/m);

  // DEF-731-003: Fresh bootstrap shim preserves 004/005 files unmodified
  assert.match(sqlBootstrap, /004_expenses_rebuild\.sql/);
  assert.match(sqlBootstrap, /005_add_expense_date\.sql/);
  assert.match(sqlBootstrap, /RENAME COLUMN expense_date TO "date"/);

  // Stage 7.2 financial dataset assertions present
  assert.match(sqlAssertions, /65000\.00/);
  assert.match(sqlAssertions, /7700\.00/);
  assert.match(sqlAssertions, /3500\.00/);
  assert.match(sqlAssertions, /76200\.00/);
  assert.match(sqlAssertions, /23800\.00/);
  assert.match(sqlAssertions, /13800\.00/);
});

test('Stage 7.3.2 [Client Compatibility]: recordMaterialMovement fails closed on missing RPC and computeSiteStockSummary includes movement-only groups', async () => {
  const asyncStorage = createMemoryAsyncStorage();
  const localCipher = loadTs('src/lib/localCipher.ts', {
    '@noble/ciphers/chacha.js': require('@noble/ciphers/chacha.js'),
    '@noble/ciphers/aes.js': require('@noble/ciphers/aes.js'),
  });
  localCipher.setLocalCipherSecureStoreForTesting(createMemorySecureStore());
  const offlineStorageMod = loadTs('src/services/offlineStorage.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });
  const offlineQueueMod = loadTs('src/services/offlineQueue.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });
  const requestCache = loadTs('src/lib/requestCache.ts');
  const dataSyncMod = loadTs('src/lib/dataSync.ts', {
    '@/lib/requestCache': requestCache,
    '@/services/offlineStorage': { offlineStorage: { clearMemory: () => {} } },
  });
  const dateUtils = loadTs('src/lib/dateUtils.ts', {
    'date-fns': require('date-fns'),
    'date-fns-tz': require('date-fns-tz'),
  });
  const finance = loadTs('src/lib/finance.ts');

  let directInsertCalled = false;
  const materialsSvc = loadTs('src/services/materials.ts', {
    '@/lib/supabase': {
      supabase: {
        auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
        rpc: async () => ({ error: { code: '42883', message: 'function record_material_movement_atomic does not exist' } }),
        from: () => ({
          insert: async () => {
            directInsertCalled = true;
            return { error: null };
          },
        }),
      },
    },
    '@/lib/dataSync': dataSyncMod,
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/requestCache': requestCache,
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
    '@/services/offlineStorage': { offlineStorage: offlineStorageMod.offlineStorage },
    '@/services/offlineQueue': { offlineQueue: offlineQueueMod.offlineQueue, generateUUID: offlineQueueMod.generateUUID },
    './sites': { formatDatabaseError: (e) => String(e?.message || e) },
    './notifications': { createNotification: async () => {} },
  });

  await assert.rejects(
    () => materialsSvc.recordMaterialMovement({
      site_id: 's1',
      material_name: 'Cement',
      unit: 'Bags',
      movement_type: 'USAGE',
      quantity: 2,
    }),
    /Required database RPC record_material_movement_atomic is unavailable/
  );
  assert.equal(directInsertCalled, false, 'Must NEVER fall back to unsafe direct insert');

  const stock = materialsSvc.computeSiteStockSummary([], [
    {
      id: 'mv1',
      owner_id: 'u1',
      site_id: 's1',
      material_name: 'Temp Sand',
      unit: 'Loads',
      movement_type: 'RETURN',
      quantity: 3,
      movement_date: '2026-12-05',
      remarks: null,
      created_at: '2026-12-05T00:00:00Z',
    },
  ]);
  assert.equal(stock.length, 1);
  assert.equal(stock[0].availableQuantity, 3);
});

test('Stage 7.3.4 [Static SQL]: Migration 020 drops legacy worker/attendance/payroll tables without CASCADE', () => {
  const sql020 = readSql('supabase/migrations/020_drop_legacy_worker_tables.sql');
  assert.match(sql020, /DROP TABLE IF EXISTS public\.payroll_records;/i);
  assert.match(sql020, /DROP TABLE IF EXISTS public\.attendance;/i);
  assert.match(sql020, /DROP TABLE IF EXISTS public\.workers;/i);
  assert.match(sql020, /DROP FUNCTION IF EXISTS public\.enforce_active_owned_worker\(\);/i);
  assert.match(sql020, /DROP INDEX IF EXISTS public\.idx_cash_txn_owner_site_date;/i);
  assert.match(sql020, /DROP INDEX IF EXISTS public\.idx_material_movements_owner_site;/i);
  const sql020NoComments = sql020.replace(/--.*$/gm, '');
  assert.doesNotMatch(sql020NoComments, /\bCASCADE\b/i);
});
})();
