'use strict';

/**
 * Fail-closed E2E environment, dummy data isolation, and safe cleanup guard.
 * - Requires explicit E2E_TEST_OPT_IN=true (NODE_ENV is never sufficient).
 * - Requires an independent branded approval from createIndependentApproval()
 *   with mandatory approvedProjectRefs AND mandatory designatedTestAccountIds.
 * - Prevents project and account self-approval from target config.
 * - Verifies live authenticated session user ID matches configured test account.
 * - Tracks every created record & storage path, blocks pre-existing record upserts/mutations,
 *   prevents duplicate run IDs, and executes FK-ordered cleanup respecting CRUD permissions.
 */

const RUN_ID_PATTERN = /^GRN-E2E-[A-Za-z0-9_-]{3,64}$/;
const PROJECT_REF_PATTERN = /^[a-z0-9]{10,32}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const INDEPENDENT_APPROVAL_BRAND = Symbol('GRN_E2E_INDEPENDENT_APPROVAL');

// Derived from schema FKs (001, 003, 008, 009, 011, 014, 015).
// Never includes auth.users or profiles.
const CLEANUP_DEPENDENCY_ORDER = [
  'storage:site-images',
  'notifications',
  'payroll_records',
  'attendance',
  'workers',
  'material_movements',
  'site_cash_transactions',
  'expenses',
  'materials',
  'site_labor_daily',
  'sites',
];

// Matches the hardened Phase 2.1.1C minimum CRUD permission matrix.
const TABLE_CLEANUP_MODE = {
  'storage:site-images': 'storage_remove',
  notifications: 'hard_delete',
  site_cash_transactions: 'hard_delete',
  sites: 'soft_delete',
  materials: 'soft_delete',
  expenses: 'soft_delete',
  workers: 'soft_delete',
  material_movements: 'retain',
  site_labor_daily: 'retain',
  attendance: 'retain',
  payroll_records: 'retain',
};

const usedRunIds = new Set();

function extractProjectRefFromUrl(supabaseUrl) {
  if (typeof supabaseUrl !== 'string' || !supabaseUrl.trim()) {
    return null;
  }
  let parsed;
  try {
    parsed = new URL(supabaseUrl.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') {
    return null;
  }
  const match = parsed.hostname.match(/^([a-z0-9-]+)\.supabase\.co$/i);
  return match ? match[1].toLowerCase() : null;
}

function isPrivilegedKey(apiKey) {
  if (typeof apiKey !== 'string') return false;
  const trimmed = apiKey.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('sb_secret_')) return true;
  if (/service_role/i.test(trimmed)) return true;

  const parts = trimmed.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (payload && payload.role === 'service_role') {
        return true;
      }
    } catch {
      // Non-JWT publishable key
    }
  }
  return false;
}

function isValidUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim());
}

/**
 * Creates an independent, frozen, branded approval registry.
 * Must NOT be constructed from the untrusted target runtime config.
 */
function createIndependentApproval({ approvedProjectRefs, designatedTestAccountIds, source = 'independent_registry' }) {
  if (source === 'target_env' || source === 'runtime_config') {
    throw new Error('SELF_APPROVAL_BLOCKED: Approval allowlist cannot originate from target runtime config.');
  }
  if (!Array.isArray(approvedProjectRefs) || approvedProjectRefs.length === 0) {
    throw new Error('E2E_BLOCKED: Independent approvedProjectRefs must be a non-empty array.');
  }
  if (!Array.isArray(designatedTestAccountIds) || designatedTestAccountIds.length < 2) {
    throw new Error('E2E_BLOCKED: Independent designatedTestAccountIds must contain at least 2 valid UUIDs.');
  }

  const cleanRefs = approvedProjectRefs.map((r) => String(r || '').trim().toLowerCase()).filter(Boolean);
  for (const r of cleanRefs) {
    if (!PROJECT_REF_PATTERN.test(r)) {
      throw new Error(`E2E_BLOCKED: Invalid approved project ref "${r}".`);
    }
  }

  const cleanAccounts = designatedTestAccountIds.map((id) => String(id || '').trim().toLowerCase()).filter(Boolean);
  for (const id of cleanAccounts) {
    if (!isValidUuid(id)) {
      throw new Error(`E2E_BLOCKED: Invalid designated test account UUID "${id}".`);
    }
  }

  const approval = {
    approvedProjectRefs: Object.freeze([...new Set(cleanRefs)]),
    designatedTestAccountIds: Object.freeze([...new Set(cleanAccounts)]),
    source,
  };

  Object.defineProperty(approval, INDEPENDENT_APPROVAL_BRAND, {
    value: true,
    enumerable: false,
  });

  return Object.freeze(approval);
}

function validateE2EEnvironment(config, approval, options = {}) {
  const cfg = config || {};

  // 1. Explicit opt-in required (NODE_ENV alone is rejected)
  if (String(cfg.E2E_TEST_OPT_IN).trim().toLowerCase() !== 'true') {
    throw new Error('E2E_BLOCKED: Explicit E2E_TEST_OPT_IN=true is required.');
  }

  // 2. Require independent branded approval (blocks inline self-approval)
  if (!approval || approval[INDEPENDENT_APPROVAL_BRAND] !== true || approval === cfg) {
    throw new Error('SELF_APPROVAL_BLOCKED: Approval must be created via createIndependentApproval() independently of target config.');
  }

  const approvedRefs = approval.approvedProjectRefs;
  const designatedAccounts = new Set(approval.designatedTestAccountIds);

  // 3. Explicit E2E_ALLOWED_SUPABASE_REF required and must be allowlisted
  const declaredRef = String(cfg.E2E_ALLOWED_SUPABASE_REF || '').trim().toLowerCase();
  if (!declaredRef || !PROJECT_REF_PATTERN.test(declaredRef)) {
    throw new Error('E2E_BLOCKED: Missing or invalid E2E_ALLOWED_SUPABASE_REF.');
  }
  if (!approvedRefs.includes(declaredRef)) {
    throw new Error('E2E_BLOCKED: Project reference is not in the approved test allowlist.');
  }

  // 4. Actual Supabase URL must match declaredRef
  const urlRef = extractProjectRefFromUrl(cfg.E2E_SUPABASE_URL);
  if (!urlRef) {
    throw new Error('E2E_BLOCKED: Missing or invalid E2E_SUPABASE_URL.');
  }
  if (urlRef !== declaredRef) {
    throw new Error('E2E_BLOCKED: E2E_SUPABASE_URL project reference does not match E2E_ALLOWED_SUPABASE_REF.');
  }

  // 5. Publishable key required; reject service-role / secret keys
  const apiKey = String(cfg.E2E_SUPABASE_PUBLISHABLE_KEY || '').trim();
  if (!apiKey) {
    throw new Error('E2E_BLOCKED: Missing E2E_SUPABASE_PUBLISHABLE_KEY.');
  }
  if (isPrivilegedKey(apiKey)) {
    throw new Error('E2E_BLOCKED: Service-role or secret keys are forbidden for user-level E2E tests.');
  }

  // 6. Two valid, distinct UUID test accounts required & both must be designated
  const accountA = String(cfg.E2E_TEST_ACCOUNT_A_ID || '').trim().toLowerCase();
  const accountB = String(cfg.E2E_TEST_ACCOUNT_B_ID || '').trim().toLowerCase();
  if (!accountA || !accountB) {
    throw new Error('E2E_BLOCKED: Both E2E_TEST_ACCOUNT_A_ID and E2E_TEST_ACCOUNT_B_ID are required.');
  }
  if (!isValidUuid(accountA) || !isValidUuid(accountB)) {
    throw new Error('E2E_BLOCKED: E2E_TEST_ACCOUNT_A_ID and E2E_TEST_ACCOUNT_B_ID must be valid UUIDs.');
  }
  if (accountA === accountB) {
    throw new Error('E2E_BLOCKED: Test Account A and Test Account B must be distinct UUIDs.');
  }
  if (!designatedAccounts.has(accountA) || !designatedAccounts.has(accountB)) {
    throw new Error('E2E_BLOCKED: Account A and Account B must both be in designatedTestAccountIds.');
  }

  // 7. Unique E2E run identifier required (reject duplicates in-process unless explicitly released)
  const runId = String(cfg.E2E_RUN_ID || '').trim();
  if (!RUN_ID_PATTERN.test(runId)) {
    throw new Error('E2E_BLOCKED: E2E_RUN_ID must match GRN-E2E-<RUN_ID>.');
  }
  if (!options.allowReuseRunId && usedRunIds.has(runId)) {
    throw new Error(`E2E_BLOCKED: Duplicate E2E_RUN_ID "${runId}" is not allowed.`);
  }
  usedRunIds.add(runId);

  return Object.freeze({
    projectRef: urlRef,
    supabaseUrl: cfg.E2E_SUPABASE_URL.trim(),
    accountA,
    accountB,
    runId,
    validated: true,
  });
}

function releaseRunId(runId) {
  usedRunIds.delete(String(runId || '').trim());
}

function assertAuthenticatedTestSession(sessionUserId, validatedEnv, expectedAccountKey) {
  if (!validatedEnv || validatedEnv.validated !== true) {
    throw new Error('BYPASS_BLOCKED: Validated E2E environment is required.');
  }
  const actual = String(sessionUserId || '').trim().toLowerCase();
  if (!isValidUuid(actual)) {
    throw new Error('AUTH_BLOCKED: Authenticated session user ID is missing or invalid.');
  }
  if (expectedAccountKey === 'A' && actual !== validatedEnv.accountA) {
    throw new Error('AUTH_BLOCKED: Authenticated user does not match E2E_TEST_ACCOUNT_A_ID.');
  }
  if (expectedAccountKey === 'B' && actual !== validatedEnv.accountB) {
    throw new Error('AUTH_BLOCKED: Authenticated user does not match E2E_TEST_ACCOUNT_B_ID.');
  }
  if (actual !== validatedEnv.accountA && actual !== validatedEnv.accountB) {
    throw new Error('AUTH_BLOCKED: Authenticated user is not a configured E2E test account.');
  }
  return actual;
}

function assertSafeCleanup(params) {
  const {
    runId,
    trackedIds,
    requestedIds,
    expectedOwnerId,
    recordOwnerId,
    operation = 'DELETE',
  } = params || {};

  if (!RUN_ID_PATTERN.test(String(runId || '').trim())) {
    throw new Error('CLEANUP_BLOCKED: Valid runId is required for cleanup.');
  }

  const normalizedOp = String(operation).trim().toUpperCase();
  if (normalizedOp === 'TRUNCATE' || normalizedOp === 'RESET' || normalizedOp === 'DROP') {
    throw new Error(`CLEANUP_BLOCKED: Destructive bulk operation "${normalizedOp}" is forbidden.`);
  }

  if (!expectedOwnerId || !recordOwnerId || String(expectedOwnerId).toLowerCase() !== String(recordOwnerId).toLowerCase()) {
    throw new Error('CLEANUP_BLOCKED: Ownership verification failed for cleanup target.');
  }

  if (!Array.isArray(requestedIds) || requestedIds.length === 0) {
    throw new Error('CLEANUP_BLOCKED: Cleanup requires an explicit non-empty list of tracked IDs.');
  }

  const trackedSet = new Set(Array.isArray(trackedIds) ? trackedIds.map(String) : []);
  for (const id of requestedIds) {
    const key = String(id || '').trim();
    if (!key || key === '*' || !trackedSet.has(key)) {
      throw new Error(`CLEANUP_BLOCKED: Target "${key}" was not created in the current E2E run.`);
    }
  }

  return true;
}

function assertSafeStorageCleanup(params) {
  const { runId, trackedPaths, requestedPaths, expectedOwnerId } = params || {};

  if (!RUN_ID_PATTERN.test(String(runId || '').trim())) {
    throw new Error('CLEANUP_BLOCKED: Valid runId is required for storage cleanup.');
  }
  if (!isValidUuid(expectedOwnerId)) {
    throw new Error('CLEANUP_BLOCKED: Valid owner UUID is required for storage cleanup.');
  }
  if (!Array.isArray(requestedPaths) || requestedPaths.length === 0) {
    throw new Error('CLEANUP_BLOCKED: Storage cleanup requires an explicit list of tracked paths.');
  }

  const prefix = `${String(expectedOwnerId).toLowerCase()}/`;
  const trackedSet = new Set(Array.isArray(trackedPaths) ? trackedPaths.map(String) : []);
  for (const p of requestedPaths) {
    const pathStr = String(p || '').trim();
    if (!pathStr || pathStr.includes('*') || pathStr.includes('..') || !trackedSet.has(pathStr)) {
      throw new Error(`CLEANUP_BLOCKED: Storage path "${pathStr}" was not created in the current E2E run.`);
    }
    if (!pathStr.toLowerCase().startsWith(prefix)) {
      throw new Error(`CLEANUP_BLOCKED: Storage path "${pathStr}" does not belong to owner ${expectedOwnerId}.`);
    }
  }

  return true;
}

function createE2ERunContext(validatedEnv) {
  if (!validatedEnv || validatedEnv.validated !== true) {
    throw new Error('BYPASS_BLOCKED: createE2ERunContext requires a validated environment from validateE2EEnvironment().');
  }

  const records = [];
  const storageObjects = [];

  function trackRecord(table, id, ownerId) {
    const cleanTable = String(table || '').trim();
    const cleanId = String(id || '').trim();
    const cleanOwner = String(ownerId || '').trim().toLowerCase();
    if (cleanTable === 'auth.users' || cleanTable === 'profiles') {
      throw new Error(`ISOLATION_BLOCKED: Routine E2E tracking/cleanup of "${cleanTable}" is forbidden.`);
    }
    if (!cleanTable || !cleanId || !isValidUuid(cleanOwner)) {
      throw new Error('TRACKING_ERROR: table, id, and valid ownerId UUID are required.');
    }
    records.push({ table: cleanTable, id: cleanId, ownerId: cleanOwner });
  }

  function trackStoragePath(bucket, objectPath, ownerId) {
    const cleanBucket = String(bucket || '').trim();
    const cleanPath = String(objectPath || '').trim();
    const cleanOwner = String(ownerId || '').trim().toLowerCase();
    if (!cleanBucket || !cleanPath || !isValidUuid(cleanOwner)) {
      throw new Error('TRACKING_ERROR: bucket, objectPath, and valid ownerId UUID are required.');
    }
    if (!cleanPath.toLowerCase().startsWith(`${cleanOwner}/`)) {
      throw new Error('TRACKING_ERROR: Storage path must be scoped under ownerId prefix.');
    }
    storageObjects.push({ bucket: cleanBucket, path: cleanPath, ownerId: cleanOwner });
  }

  function assertCanMutateRecord(table, id, actorUserId) {
    const cleanOwner = String(actorUserId || '').trim().toLowerCase();
    const match = records.find((r) => r.table === table && r.id === String(id));
    if (!match) {
      throw new Error(`ISOLATION_BLOCKED: Record ${table}:${id} was not created in run ${validatedEnv.runId}.`);
    }
    if (match.ownerId !== cleanOwner) {
      throw new Error(`ISOLATION_BLOCKED: Record ${table}:${id} is not owned by ${actorUserId}.`);
    }
    return true;
  }

  function assertCanUpsertRecord(table, idOrNull, existingRecordExists, actorUserId) {
    if (idOrNull) {
      const match = records.find((r) => r.table === table && r.id === String(idOrNull));
      if (match) {
        if (match.ownerId !== String(actorUserId || '').trim().toLowerCase()) {
          throw new Error(`ISOLATION_BLOCKED: Upsert target ${table}:${idOrNull} is not owned by ${actorUserId}.`);
        }
        return true;
      }
      if (existingRecordExists) {
        throw new Error(`ISOLATION_BLOCKED: Cannot upsert pre-existing record ${table}:${idOrNull} not created in run ${validatedEnv.runId}.`);
      }
    } else if (existingRecordExists) {
      throw new Error(`ISOLATION_BLOCKED: Cannot upsert pre-existing record in ${table} not created in run ${validatedEnv.runId}.`);
    }
    return true;
  }

  function syntheticLabel(baseLabel) {
    return `[${validatedEnv.runId}] ${String(baseLabel || 'Test Item').trim()}`;
  }

  async function runSafeCleanup(handlers) {
    const deleted = [];
    const softDeleted = [];
    const retained = [];
    const errors = [];

    for (const target of CLEANUP_DEPENDENCY_ORDER) {
      const mode = TABLE_CLEANUP_MODE[target] || 'retain';

      if (target.startsWith('storage:')) {
        const bucket = target.slice('storage:'.length);
        const items = storageObjects.filter((s) => s.bucket === bucket);
        for (const item of [...items].reverse()) {
          try {
            assertSafeStorageCleanup({
              runId: validatedEnv.runId,
              trackedPaths: storageObjects.map((s) => s.path),
              requestedPaths: [item.path],
              expectedOwnerId: item.ownerId,
            });
            if (typeof handlers?.deleteStorage === 'function') {
              await handlers.deleteStorage(bucket, item.path, item.ownerId);
            }
            deleted.push({ target, id: item.path, ownerId: item.ownerId });
          } catch (err) {
            errors.push({ target, id: item.path, error: err instanceof Error ? err.message : String(err) });
          }
        }
        continue;
      }

      const tableItems = records.filter((r) => r.table === target);
      for (const item of [...tableItems].reverse()) {
        if (mode === 'retain') {
          retained.push({
            target,
            id: item.id,
            ownerId: item.ownerId,
            reason: 'DELETE prohibited by minimum CRUD matrix; retained with synthetic run identifier.',
          });
          continue;
        }

        try {
          assertSafeCleanup({
            runId: validatedEnv.runId,
            trackedIds: tableItems.map((r) => r.id),
            requestedIds: [item.id],
            expectedOwnerId: item.ownerId,
            recordOwnerId: item.ownerId,
            operation: mode === 'soft_delete' ? 'UPDATE' : 'DELETE',
          });

          if (mode === 'soft_delete') {
            if (typeof handlers?.softDeleteRecord === 'function') {
              await handlers.softDeleteRecord(target, item.id, item.ownerId);
            }
            softDeleted.push({ target, id: item.id, ownerId: item.ownerId });
          } else {
            if (typeof handlers?.deleteRecord === 'function') {
              await handlers.deleteRecord(target, item.id, item.ownerId);
            }
            deleted.push({ target, id: item.id, ownerId: item.ownerId });
          }
        } catch (err) {
          errors.push({ target, id: item.id, error: err instanceof Error ? err.message : String(err) });
        }
      }
    }

    return { deleted, softDeleted, retained, errors };
  }

  return {
    runId: validatedEnv.runId,
    isValidated: () => validatedEnv.validated === true,
    trackRecord,
    trackStoragePath,
    assertCanMutateRecord,
    assertCanUpsertRecord,
    syntheticLabel,
    runSafeCleanup,
    getTrackedRecords: () => [...records],
    getTrackedStoragePaths: () => [...storageObjects],
  };
}

/**
 * Guarded mutation wrapper so E2E tests cannot bypass validation, session checks,
 * or run-scoped tracking.
 */
function createGuardedMutationClient(runCtx, sessionUserId, validatedEnv, expectedAccountKey, adapter) {
  if (!runCtx || typeof runCtx.isValidated !== 'function' || !runCtx.isValidated()) {
    throw new Error('BYPASS_BLOCKED: Guarded client requires a validated E2E run context.');
  }
  const verifiedUserId = assertAuthenticatedTestSession(sessionUserId, validatedEnv, expectedAccountKey);

  return {
    async insert(table, payload) {
      const created = await adapter.insert(table, payload, verifiedUserId);
      if (created && created.id) {
        runCtx.trackRecord(table, created.id, verifiedUserId);
      }
      return created;
    },
    async update(table, id, patch) {
      runCtx.assertCanMutateRecord(table, id, verifiedUserId);
      return adapter.update(table, id, patch, verifiedUserId);
    },
    async upsert(table, payload, existingRecordExists = false) {
      runCtx.assertCanUpsertRecord(table, payload?.id || null, existingRecordExists, verifiedUserId);
      const saved = await adapter.upsert(table, payload, verifiedUserId);
      if (saved && saved.id && !runCtx.getTrackedRecords().some((r) => r.table === table && r.id === String(saved.id))) {
        runCtx.trackRecord(table, saved.id, verifiedUserId);
      }
      return saved;
    },
    async remove(table, id) {
      runCtx.assertCanMutateRecord(table, id, verifiedUserId);
      return adapter.remove(table, id, verifiedUserId);
    },
  };
}

module.exports = {
  CLEANUP_DEPENDENCY_ORDER,
  TABLE_CLEANUP_MODE,
  createIndependentApproval,
  extractProjectRefFromUrl,
  isPrivilegedKey,
  isValidUuid,
  validateE2EEnvironment,
  releaseRunId,
  assertAuthenticatedTestSession,
  assertSafeCleanup,
  assertSafeStorageCleanup,
  createE2ERunContext,
  createGuardedMutationClient,
};
