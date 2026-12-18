import {
  buildUnifiedLedgerEntries,
  computeSiteAccountSummary,
  mapExpenseToLedgerItem,
  type SiteAccountEntryInput,
  type SiteAccountSummary,
  type UnifiedLedgerItem,
  type UnifiedLedgerSource,
  validateSiteAccountEntryInput,
} from '@/lib/siteAccounts';
import type { MaterialRow, WeeklyLabourSettlementRow } from '@/types/database';
import type { MaterialItem } from '@/types/dashboard';
import { getSettledAdvanceDeductionsMap } from '@/lib/weeklySalaryCalculations';
import {
  createExpense,
  getExpenseById,
  getExpensesWithCache,
  softDeleteExpense,
  updateExpense,
  type ExpenseInsert,
  type ExpenseUpdate,
  type ExpenseWithSite,
} from './expenses';
import { getMaterialsWithCache } from './materials';
import { getSiteLaborHistory } from './siteLabor';
import { getCashTransactionsWithCache } from './cashBook';
import { getWeeklyLabourSettlements } from './weeklySalary';
import { generateUUID } from './offlineQueue';

const LEGACY_READ_ONLY_PREFIXES = [
  'materials:',
  'site_labor_daily:',
  'site_cash_transactions:',
] as const;

export interface CreateSiteAccountEntryInput extends SiteAccountEntryInput {
  id?: string;
}

export interface UpdateSiteAccountEntryInput extends Partial<SiteAccountEntryInput> {
  siteId?: string;
}

export interface SiteAccountLedgerResult {
  siteId: string;
  entries: UnifiedLedgerItem[];
  summary: SiteAccountSummary;
  settlements: WeeklyLabourSettlementRow[];
  allocatedAdvanceIds: string[];
  isCached: boolean;
  cachedAt: string | null;
}

export interface SiteAccountSummaryResult {
  siteId: string;
  summary: SiteAccountSummary;
  isCached: boolean;
  cachedAt: string | null;
}

function stripExpensePrefix(id: string): string {
  const trimmed = (id ?? '').trim();
  if (!trimmed) return '';
  for (const prefix of LEGACY_READ_ONLY_PREFIXES) {
    if (trimmed.startsWith(prefix)) {
      throw new Error(
        'Legacy material, labour, and cash book records are read-only in Site Accounts and cannot be modified here.',
      );
    }
  }
  return trimmed.startsWith('expenses:') ? trimmed.slice('expenses:'.length) : trimmed;
}

/**
 * Ensures only `expenses`-backed Site Account entries can be mutated through this service.
 */
export function assertEditableSiteAccountTarget(
  target: string | Pick<UnifiedLedgerItem, 'source' | 'sourceId'>,
): string {
  if (typeof target === 'string') {
    const id = stripExpensePrefix(target);
    if (!id) {
      throw new Error('A valid Site Account entry ID is required.');
    }
    return id;
  }

  if (target.source !== 'expenses') {
    throw new Error(
      `Source "${target.source}" is read-only in Site Accounts and cannot be edited or deleted here.`,
    );
  }
  if (!target.sourceId) {
    throw new Error('A valid Site Account entry ID is required.');
  }
  return target.sourceId;
}

async function assertExpenseNotProtected(
  existing: ExpenseWithSite,
  userId?: string,
): Promise<void> {
  if (existing.entry_kind === 'labour_settlement') {
    throw new Error(
      'Weekly salary settlement records are protected and cannot be modified or deleted.',
    );
  }
  if (existing.entry_kind === 'labour_advance') {
    const settlements = await getWeeklyLabourSettlements(existing.site_id, userId).catch(
      () => [] as WeeklyLabourSettlementRow[],
    );
    const deductedMap = getSettledAdvanceDeductionsMap(settlements, existing.site_id);
    if ((deductedMap.get(existing.id) ?? 0) > 0) {
      throw new Error(
        'This labour advance has already been allocated to a weekly salary settlement and cannot be modified or deleted.',
      );
    }
  }
}

async function validateExplicitLinks(params: {
  entryId: string;
  siteId: string;
  entryKind: string;
  linkedMaterialId?: string | null;
  linkedExpenseId?: string | null;
  linkedCashTransactionId?: string | null;
  userId?: string;
}): Promise<void> {
  const {
    entryId,
    siteId,
    entryKind,
    linkedMaterialId,
    linkedExpenseId,
    linkedCashTransactionId,
    userId,
  } = params;

  if (linkedExpenseId && linkedExpenseId === entryId) {
    throw new Error('An account entry cannot link to itself.');
  }

  if (!linkedMaterialId && !linkedExpenseId && !linkedCashTransactionId) {
    return;
  }

  const [existingExpensesRes, materialsRes, cashRes] = await Promise.all([
    getExpensesWithCache(undefined, userId).catch(() => ({ data: [] as ExpenseWithSite[] })),
    linkedMaterialId
      ? getMaterialsWithCache(undefined, userId).catch(() => ({ data: [] as any[] }))
      : Promise.resolve({ data: [] as any[] }),
    linkedCashTransactionId
      ? getCashTransactionsWithCache(siteId, undefined, userId).catch(() => ({ data: [] as any[] }))
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const activeExpenses = existingExpensesRes.data.filter((e) => !e.deleted_at);

  if (linkedCashTransactionId) {
    const cashMatch = cashRes.data.find((c) => c.id === linkedCashTransactionId);
    if (cashRes.data.length > 0 && !cashMatch) {
      throw new Error('Linked cash transaction must belong to the same site.');
    }
    if (cashMatch && cashMatch.site_id !== siteId) {
      throw new Error('Linked cash transaction must belong to the same site.');
    }
    const duplicateCashLink = activeExpenses.find(
      (e) => e.id !== entryId && e.linked_cash_transaction_id === linkedCashTransactionId,
    );
    if (duplicateCashLink) {
      throw new Error('This cash transaction is already linked to another active account entry.');
    }
  }

  const isCostEntry = entryKind === 'expense' || entryKind === 'material_purchase';

  if (linkedMaterialId) {
    const matMatch = materialsRes.data.find((m) => m.id === linkedMaterialId);
    const matSiteId = matMatch?.siteId ?? matMatch?.site_id;
    if (materialsRes.data.length > 0 && matMatch && matSiteId !== siteId) {
      throw new Error('Linked material must belong to the same site.');
    }
    if (isCostEntry) {
      const duplicateMatLink = activeExpenses.find(
        (e) =>
          e.id !== entryId &&
          e.linked_material_id === linkedMaterialId &&
          (e.entry_kind === 'expense' || e.entry_kind === 'material_purchase'),
      );
      if (duplicateMatLink) {
        throw new Error('This material is already linked to another active cost entry.');
      }
    }
  }

  if (linkedExpenseId) {
    const expMatch = activeExpenses.find((e) => e.id === linkedExpenseId);
    if (expMatch) {
      if (expMatch.site_id !== siteId) {
        throw new Error('Linked expense must belong to the same site.');
      }
      // Prevent circular link chains (A -> B -> ... -> A)
      let cursor: string | null | undefined = expMatch.linked_expense_id;
      let hops = 0;
      while (cursor && hops < 50) {
        if (cursor === entryId) {
          throw new Error('Circular expense links are not allowed.');
        }
        const next = activeExpenses.find((e) => e.id === cursor);
        cursor = next?.linked_expense_id;
        hops += 1;
      }
    }
    if (isCostEntry) {
      const duplicateExpLink = activeExpenses.find(
        (e) =>
          e.id !== entryId &&
          e.linked_expense_id === linkedExpenseId &&
          (e.entry_kind === 'expense' || e.entry_kind === 'material_purchase'),
      );
      if (duplicateExpLink) {
        throw new Error('This expense is already linked to another active cost entry.');
      }
    }
  }
}

/**
 * Creates a new Site Account entry (Expense, Material Purchase, Payment In, Payment Out,
 * Supplier Payment, Labour Advance, or Labour Settlement) with offline queue & retry idempotency.
 */
export async function createSiteAccountEntry(
  input: CreateSiteAccountEntryInput,
  userId?: string,
): Promise<UnifiedLedgerItem> {
  const validation = validateSiteAccountEntryInput(input);
  if (!validation.valid || !validation.normalized) {
    throw new Error(validation.errors[0] || 'Invalid site account entry.');
  }

  const normalized = validation.normalized;
  if (normalized.amount <= 0) {
    throw new Error('Amount must be greater than 0.');
  }
  if (normalized.entryMode === 'quantity_rate' && (normalized.quantity ?? 0) <= 0) {
    throw new Error('Quantity must be greater than 0 for quantity_rate entries.');
  }

  const entryId = input.id?.trim() || generateUUID();

  await validateExplicitLinks({
    entryId,
    siteId: normalized.siteId,
    entryKind: normalized.entryKind,
    linkedMaterialId: input.linkedMaterialId ?? null,
    linkedExpenseId: input.linkedExpenseId ?? null,
    linkedCashTransactionId: input.linkedCashTransactionId ?? null,
    userId,
  });

  const payload: ExpenseInsert = {
    id: entryId,
    site_id: normalized.siteId,
    title: normalized.description,
    amount: normalized.amount,
    category: normalized.category,
    expense_date: normalized.date,
    vendor: normalized.supplierName,
    payment_method: input.paymentMethod?.trim() || 'Cash',
    // Deprecated DB field retained internally for backward compatibility with expenses_payment_movement_status_check
    payment_status: 'Paid',
    notes: input.notes?.trim() || null,
    entry_kind: normalized.entryKind,
    entry_mode: normalized.entryMode,
    quantity: normalized.quantity,
    unit: normalized.unit,
    rate: normalized.rate,
    linked_material_id: input.linkedMaterialId ?? null,
    linked_expense_id: input.linkedExpenseId ?? null,
    linked_cash_transaction_id: input.linkedCashTransactionId ?? null,
  };

  const created = await createExpense(payload, userId);
  return mapExpenseToLedgerItem(created);
}

/**
 * Updates an existing `expenses`-backed Site Account entry.
 * Rejects legacy materials, labour, and cash book records.
 */
export async function updateSiteAccountEntry(
  target: string | Pick<UnifiedLedgerItem, 'source' | 'sourceId'>,
  input: UpdateSiteAccountEntryInput,
  userId?: string,
): Promise<UnifiedLedgerItem> {
  const id = assertEditableSiteAccountTarget(target);
  const existing = await getExpenseById(id, userId);
  if (!existing) {
    throw new Error('Site account entry not found.');
  }
  await assertExpenseNotProtected(existing, userId);

  if (input.siteId && input.siteId !== existing.site_id) {
    throw new Error('Cannot move an account entry to a different site.');
  }

  const mergedInput: SiteAccountEntryInput = {
    siteId: existing.site_id,
    date: input.date ?? existing.expense_date,
    description: input.description ?? existing.title,
    entryKind: input.entryKind ?? existing.entry_kind ?? 'expense',
    entryMode: input.entryMode ?? existing.entry_mode ?? 'lump_sum',
    quantity:
      (input.entryMode ?? existing.entry_mode ?? 'lump_sum') === 'lump_sum'
        ? null
        : input.quantity !== undefined
          ? input.quantity
          : existing.quantity,
    unit:
      input.unit !== undefined
        ? input.unit
        : (input.entryMode ?? existing.entry_mode ?? 'lump_sum') === 'lump_sum'
          ? null
          : existing.unit,
    rate:
      (input.entryMode ?? existing.entry_mode ?? 'lump_sum') === 'lump_sum'
        ? null
        : input.rate !== undefined
          ? input.rate
          : existing.rate,
    amount:
      input.amount !== undefined
        ? input.amount
        : (input.entryMode ?? existing.entry_mode ?? 'lump_sum') === 'quantity_rate' &&
            (input.quantity !== undefined || input.rate !== undefined)
          ? undefined
          : existing.amount,
    supplierName: input.supplierName !== undefined ? input.supplierName : existing.vendor,
    category: input.category !== undefined ? input.category : existing.category,
    paymentMethod: input.paymentMethod ?? existing.payment_method,
    notes: input.notes !== undefined ? input.notes : existing.notes,
    linkedMaterialId:
      input.linkedMaterialId !== undefined ? input.linkedMaterialId : existing.linked_material_id,
    linkedExpenseId:
      input.linkedExpenseId !== undefined ? input.linkedExpenseId : existing.linked_expense_id,
    linkedCashTransactionId:
      input.linkedCashTransactionId !== undefined
        ? input.linkedCashTransactionId
        : existing.linked_cash_transaction_id,
  };

  const validation = validateSiteAccountEntryInput(mergedInput);
  if (!validation.valid || !validation.normalized) {
    throw new Error(validation.errors[0] || 'Invalid site account update.');
  }

  const normalized = validation.normalized;
  if (normalized.amount <= 0) {
    throw new Error('Amount must be greater than 0.');
  }
  if (normalized.entryMode === 'quantity_rate' && (normalized.quantity ?? 0) <= 0) {
    throw new Error('Quantity must be greater than 0 for quantity_rate entries.');
  }

  await validateExplicitLinks({
    entryId: id,
    siteId: existing.site_id,
    entryKind: normalized.entryKind,
    linkedMaterialId: mergedInput.linkedMaterialId ?? null,
    linkedExpenseId: mergedInput.linkedExpenseId ?? null,
    linkedCashTransactionId: mergedInput.linkedCashTransactionId ?? null,
    userId,
  });

  const updatePayload: ExpenseUpdate = {
    site_id: existing.site_id,
    title: normalized.description,
    amount: normalized.amount,
    category: normalized.category,
    expense_date: normalized.date,
    vendor: normalized.supplierName,
    payment_method: mergedInput.paymentMethod?.trim() || existing.payment_method || 'Cash',
    // Preserve historical Pending records without silently converting them into paid cash outflows
    payment_status: existing.payment_status === 'Pending' ? 'Pending' : 'Paid',
    notes: mergedInput.notes !== undefined ? (mergedInput.notes?.trim() || null) : existing.notes,
    entry_kind: normalized.entryKind,
    entry_mode: normalized.entryMode,
    quantity: normalized.quantity,
    unit: normalized.unit,
    rate: normalized.rate,
    linked_material_id: mergedInput.linkedMaterialId ?? null,
    linked_expense_id: mergedInput.linkedExpenseId ?? null,
    linked_cash_transaction_id: mergedInput.linkedCashTransactionId ?? null,
  };

  const updated = await updateExpense(id, updatePayload, userId);
  return mapExpenseToLedgerItem(updated);
}

/**
 * Soft-deletes an `expenses`-backed Site Account entry.
 * Rejects legacy materials, labour, and cash book records.
 */
export async function deleteSiteAccountEntry(
  target: string | Pick<UnifiedLedgerItem, 'source' | 'sourceId'>,
  userId?: string,
): Promise<void> {
  const id = assertEditableSiteAccountTarget(target);
  const existing = await getExpenseById(id, userId);
  if (existing) {
    await assertExpenseNotProtected(existing, userId);
  }
  await softDeleteExpense(id, userId);
}

/**
 * Fetches `expenses`-backed Site Account entries for a specific site.
 */
export async function getSiteAccountEntries(
  siteId: string,
  userId?: string,
  forceRefresh = false,
): Promise<ExpenseWithSite[]> {
  if (!siteId?.trim()) {
    throw new Error('siteId is required to fetch site account entries.');
  }
  const result = await getExpensesWithCache(siteId.trim(), userId, forceRefresh);
  return result.data;
}

/**
 * Fetches a single `expenses`-backed Site Account entry as a UnifiedLedgerItem.
 */
export async function getSiteAccountEntryById(
  target: string | Pick<UnifiedLedgerItem, 'source' | 'sourceId'>,
  userId?: string,
): Promise<UnifiedLedgerItem | null> {
  const id = assertEditableSiteAccountTarget(target);
  const row = await getExpenseById(id, userId);
  return row ? mapExpenseToLedgerItem(row) : null;
}

function toMaterialRow(item: MaterialItem, ownerId: string): MaterialRow {
  return {
    id: item.id,
    owner_id: ownerId,
    site_id: item.siteId,
    name: item.name,
    category: item.category,
    quantity: item.quantity,
    unit: item.unit,
    status: item.status,
    used: item.used,
    received: item.received,
    unit_price: item.unitPrice,
    total_cost: item.totalCost,
    supplier: item.supplier ?? null,
    remarks: item.remarks ?? null,
    purchase_date: item.purchaseDate ?? null,
    last_updated: item.createdAt ?? '',
    created_at: item.createdAt ?? '',
    updated_at: item.createdAt ?? '',
    deleted_at: null,
  };
}

/**
 * Fetches the site-scoped chronological unified ledger (expenses + read-only legacy
 * materials, daily labour wages, and cash transactions) and computes financial summaries
 * using Phase 2 shared helpers.
 */
export async function getSiteAccountLedger(params: {
  siteId: string;
  userId?: string;
  forceRefresh?: boolean;
}): Promise<SiteAccountLedgerResult> {
  const siteId = (params.siteId ?? '').trim();
  if (!siteId) {
    throw new Error('siteId is required to fetch site account ledger.');
  }

  const [expensesRes, materialsRes, laborRows, cashRes, settlements] = await Promise.all([
    getExpensesWithCache(siteId, params.userId, params.forceRefresh),
    getMaterialsWithCache(siteId, params.userId, params.forceRefresh),
    getSiteLaborHistory(siteId, undefined, undefined, params.userId),
    getCashTransactionsWithCache(siteId, undefined, params.userId, params.forceRefresh),
    getWeeklyLabourSettlements(siteId, params.userId).catch(
      () => [] as WeeklyLabourSettlementRow[],
    ),
  ]);

  const deductedAdvanceMap = getSettledAdvanceDeductionsMap(settlements, siteId);
  const allocatedAdvanceIds: string[] = [];
  for (const [expenseId, deductedPaise] of deductedAdvanceMap.entries()) {
    if (deductedPaise > 0) {
      allocatedAdvanceIds.push(expenseId);
    }
  }

  const resolvedOwnerId =
    expensesRes.data[0]?.owner_id ??
    laborRows[0]?.owner_id ??
    cashRes.data[0]?.owner_id ??
    params.userId ??
    '';

  const materialRows: MaterialRow[] = materialsRes.data.map((item) =>
    toMaterialRow(item, resolvedOwnerId),
  );

  const entries = buildUnifiedLedgerEntries({
    siteId,
    expenses: expensesRes.data,
    materials: materialRows,
    laborRows,
    cashTransactions: cashRes.data,
  });

  const summary = computeSiteAccountSummary({
    siteId,
    expenses: expensesRes.data,
    materials: materialRows,
    laborRows,
    cashTransactions: cashRes.data,
  });

  const cachedTimestamps = [
    expensesRes.cachedAt,
    materialsRes.cachedAt,
    cashRes.cachedAt,
  ].filter((ts): ts is string => Boolean(ts));

  return {
    siteId,
    entries,
    summary,
    settlements,
    allocatedAdvanceIds,
    isCached: Boolean(expensesRes.isCached || materialsRes.isCached || cashRes.isCached),
    cachedAt: cachedTimestamps[0] ?? null,
  };
}

/**
 * Fetches only the computed financial summary for a site.
 */
export async function getSiteAccountSummary(params: {
  siteId: string;
  userId?: string;
  forceRefresh?: boolean;
}): Promise<SiteAccountSummaryResult> {
  const ledger = await getSiteAccountLedger(params);
  return {
    siteId: ledger.siteId,
    summary: ledger.summary,
    isCached: ledger.isCached,
    cachedAt: ledger.cachedAt,
  };
}

export type { UnifiedLedgerSource, UnifiedLedgerItem, SiteAccountSummary };
