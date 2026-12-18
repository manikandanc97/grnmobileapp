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
import { supabase } from '@/lib/supabase';
import { networkStatus } from './networkStatus';
import { generateUUID, offlineQueue } from './offlineQueue';
import { offlineStorage } from './offlineStorage';
import {
  computeFilteredLedgerSummary,
  filterAccountsLedgerEntries,
  filterSiteAccountLedgerEntries,
  resolveLedgerDateRangeBounds,
  type FilteredLedgerSummary,
  type LedgerDateRangeFilter,
  type LedgerTransactionTypeFilter,
} from '@/lib/siteAccountsLedger';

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

  const isCostEntry = entryKind === 'expense' || entryKind === 'material_purchase';
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected && typeof supabase?.from === 'function') {
    if (linkedCashTransactionId) {
      const [{ data: cashRow, error: cashErr }, { data: dupCashRows, error: dupCashErr }] =
        await Promise.all([
          supabase
            .from('site_cash_transactions')
            .select('id, site_id')
            .eq('id', linkedCashTransactionId)
            .maybeSingle(),
          supabase
            .from('expenses')
            .select('id')
            .eq('linked_cash_transaction_id', linkedCashTransactionId)
            .neq('id', entryId)
            .is('deleted_at', null)
            .limit(1),
        ]);

      if (!cashErr && cashRow && cashRow.site_id !== siteId) {
        throw new Error('Linked cash transaction must belong to the same site.');
      }
      if (!dupCashErr && Array.isArray(dupCashRows) && dupCashRows.length > 0) {
        throw new Error('This cash transaction is already linked to another active account entry.');
      }
    }

    if (linkedMaterialId) {
      const [{ data: matRow, error: matErr }, dupMatRes] = await Promise.all([
        supabase
          .from('materials')
          .select('id, site_id')
          .eq('id', linkedMaterialId)
          .is('deleted_at', null)
          .maybeSingle(),
        isCostEntry
          ? supabase
              .from('expenses')
              .select('id')
              .eq('linked_material_id', linkedMaterialId)
              .in('entry_kind', ['expense', 'material_purchase'])
              .neq('id', entryId)
              .is('deleted_at', null)
              .limit(1)
          : Promise.resolve({ data: [] as { id: string }[], error: null }),
      ]);

      if (!matErr && matRow && matRow.site_id !== siteId) {
        throw new Error('Linked material must belong to the same site.');
      }
      if (!dupMatRes.error && Array.isArray(dupMatRes.data) && dupMatRes.data.length > 0) {
        throw new Error('This material is already linked to another active cost entry.');
      }
    }

    if (linkedExpenseId) {
      const [{ data: expRow, error: expErr }, dupExpRes] = await Promise.all([
        supabase
          .from('expenses')
          .select('id, site_id, linked_expense_id')
          .eq('id', linkedExpenseId)
          .is('deleted_at', null)
          .maybeSingle(),
        isCostEntry
          ? supabase
              .from('expenses')
              .select('id')
              .eq('linked_expense_id', linkedExpenseId)
              .in('entry_kind', ['expense', 'material_purchase'])
              .neq('id', entryId)
              .is('deleted_at', null)
              .limit(1)
          : Promise.resolve({ data: [] as { id: string }[], error: null }),
      ]);

      if (!expErr && expRow) {
        if (expRow.site_id !== siteId) {
          throw new Error('Linked expense must belong to the same site.');
        }
        let cursor: string | null | undefined = expRow.linked_expense_id;
        let hops = 0;
        while (cursor && hops < 50) {
          if (cursor === entryId) {
            throw new Error('Circular expense links are not allowed.');
          }
          const nextRes: { data: { linked_expense_id: string | null } | null } = await supabase
            .from('expenses')
            .select('linked_expense_id')
            .eq('id', cursor)
            .is('deleted_at', null)
            .maybeSingle();
          cursor = nextRes.data?.linked_expense_id;
          hops += 1;
        }
      }
      if (!dupExpRes.error && Array.isArray(dupExpRes.data) && dupExpRes.data.length > 0) {
        throw new Error('This expense is already linked to another active cost entry.');
      }
    }
    return;
  }

  const [existingExpensesRes, materialsRes, cashRes] = await Promise.all([
    getExpensesWithCache(siteId, userId).catch(() => ({ data: [] as ExpenseWithSite[] })),
    linkedMaterialId
      ? getMaterialsWithCache(siteId, userId).catch(() => ({ data: [] as any[] }))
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

export interface SiteAccountLedgerCursor {
  date: string;
  sourcePriority: number;
  sourceId: string;
}

export interface SiteAccountLedgerPageResult {
  siteId: string;
  entries: UnifiedLedgerItem[];
  nextCursor: SiteAccountLedgerCursor | null;
  hasMore: boolean;
  matchingCount: number;
  filteredSummary: FilteredLedgerSummary;
  summary: SiteAccountSummary | null;
  settlements: WeeklyLabourSettlementRow[];
  allocatedAdvanceIds: string[];
  isCached: boolean;
  isPartialCache: boolean;
  cachedAt: string | null;
  usedServerPagination: boolean;
}

const SOURCE_PRIORITY_BY_SOURCE: Record<UnifiedLedgerSource, number> = {
  expenses: 1,
  site_cash_transactions: 2,
  materials: 3,
  site_labor_daily: 4,
};

export function buildLedgerCursorFromItem(
  item: UnifiedLedgerItem & { sourcePriority?: number },
): SiteAccountLedgerCursor {
  return {
    date: item.date,
    sourcePriority:
      typeof item.sourcePriority === 'number'
        ? item.sourcePriority
        : SOURCE_PRIORITY_BY_SOURCE[item.source] ?? 1,
    sourceId: item.sourceId,
  };
}

async function hasPendingLocalMutationsForSite(userId: string | undefined, siteId: string): Promise<boolean> {
  if (!userId) return false;
  try {
    const queue = await offlineQueue.getQueue(userId);
    return queue.some(
      (op) =>
        (op.status === 'pending' || op.status === 'syncing') &&
        (op.entity_type === 'expenses' ||
          op.entity_type === 'materials' ||
          op.entity_type === 'site_cash' ||
          op.entity_type === 'site_labor') &&
        (op.payload?.site_id === siteId || op.parent_id === siteId),
    );
  } catch {
    return false;
  }
}

/**
 * Cursor-paginated, server-filtered Site Account ledger retrieval.
 * Falls back to full-cache `getSiteAccountLedger` when offline, when pending local
 * mutations exist for the site, or when the server RPCs are unavailable.
 */
export async function getSiteAccountLedgerPage(params: {
  siteId: string;
  userId?: string;
  searchQuery?: string;
  transactionType?: LedgerTransactionTypeFilter;
  dateRange?: LedgerDateRangeFilter;
  customStartDate?: string | null;
  customEndDate?: string | null;
  cursor?: SiteAccountLedgerCursor | null;
  limit?: number;
  includeSummary?: boolean;
  forceRefresh?: boolean;
}): Promise<SiteAccountLedgerPageResult> {
  const siteId = (params.siteId ?? '').trim();
  if (!siteId) {
    throw new Error('siteId is required to fetch site account ledger.');
  }

  const limit = Number.isFinite(params.limit) && (params.limit ?? 0) > 0 ? Math.min(100, Math.floor(params.limit!)) : 25;
  const searchQuery = params.searchQuery?.trim() ?? '';
  const transactionType: LedgerTransactionTypeFilter = params.transactionType ?? 'all';
  const dateRange: LedgerDateRangeFilter = params.dateRange ?? 'all';
  const customStartDate = params.customStartDate ?? null;
  const customEndDate = params.customEndDate ?? null;
  const includeSummary = params.includeSummary ?? !params.cursor;
  const isConnected = networkStatus.getNetworkState().isConnected;
  const rpcFn = (supabase as unknown as {
    rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
  }).rpc;

  const hasPendingLocal = await hasPendingLocalMutationsForSite(params.userId, siteId);

  if (isConnected && typeof rpcFn === 'function' && !hasPendingLocal) {
    try {
      const { startDate, endDate } = resolveLedgerDateRangeBounds(
        dateRange,
        customStartDate,
        customEndDate,
      );

      const pagePromise = rpcFn.call(supabase, 'get_site_account_ledger_page', {
        p_site_id: siteId,
        p_search_query: searchQuery || null,
        p_transaction_type: transactionType,
        p_start_date: startDate,
        p_end_date: endDate,
        p_cursor_date: params.cursor?.date ?? null,
        p_cursor_priority: params.cursor?.sourcePriority ?? null,
        p_cursor_source_id: params.cursor?.sourceId ?? null,
        p_limit: limit,
      });

      const summaryPromise = includeSummary
        ? rpcFn.call(supabase, 'get_site_account_summary', { p_site_id: siteId })
        : Promise.resolve({ data: null, error: null });

      const settlementsPromise = includeSummary
        ? getWeeklyLabourSettlements(siteId, params.userId).catch(
            () => [] as WeeklyLabourSettlementRow[],
          )
        : Promise.resolve([] as WeeklyLabourSettlementRow[]);

      const [pageRes, summaryRes, settlements] = await Promise.all([
        pagePromise,
        summaryPromise,
        settlementsPromise,
      ]);

      if (!pageRes.error && pageRes.data && typeof pageRes.data === 'object') {
        const payload = pageRes.data as {
          entries?: UnifiedLedgerItem[];
          hasMore?: boolean;
          matchingCount?: number;
          filteredSummary?: FilteredLedgerSummary;
        };
        const entries = Array.isArray(payload.entries) ? payload.entries : [];
        const hasMore = Boolean(payload.hasMore);
        const matchingCount = Number(payload.matchingCount ?? entries.length);
        const filteredSummary: FilteredLedgerSummary = payload.filteredSummary ?? {
          matchingCount,
          paymentIn: 0,
          paymentOut: 0,
          balance: 0,
          expensesTotal: 0,
          quantityTotalsByUnit: [],
        };

        let summary: SiteAccountSummary | null = null;
        if (includeSummary) {
          if (!summaryRes.error && summaryRes.data && typeof summaryRes.data === 'object') {
            summary = summaryRes.data as SiteAccountSummary;
          } else {
            throw summaryRes.error || new Error('get_site_account_summary unavailable');
          }
        }

        const deductedAdvanceMap = getSettledAdvanceDeductionsMap(settlements, siteId);
        const allocatedAdvanceIds: string[] = [];
        for (const [expenseId, deductedPaise] of deductedAdvanceMap.entries()) {
          if (deductedPaise > 0) allocatedAdvanceIds.push(expenseId);
        }

        const lastItem = entries[entries.length - 1];
        const nextCursor = hasMore && lastItem ? buildLedgerCursorFromItem(lastItem) : null;

        // Cache page-1 unfiltered snapshot explicitly as partial_page (never overwrites full cache)
        if (
          params.userId &&
          !params.cursor &&
          !searchQuery &&
          transactionType === 'all' &&
          dateRange === 'all'
        ) {
          await offlineStorage.set(
            params.userId,
            `accounts_ledger_page1_${siteId}`,
            { entries, filteredSummary, matchingCount, hasMore },
            undefined,
            { coverage: hasMore ? 'partial_page' : 'full', totalCount: matchingCount },
          );
          if (summary) {
            await offlineStorage.set(params.userId, `accounts_summary_${siteId}`, summary);
          }
        }

        return {
          siteId,
          entries,
          nextCursor,
          hasMore,
          matchingCount,
          filteredSummary,
          summary,
          settlements,
          allocatedAdvanceIds,
          isCached: false,
          isPartialCache: false,
          cachedAt: null,
          usedServerPagination: true,
        };
      }
    } catch {
      // Fall back to full-ledger client path for older DBs or transient RPC failures
    }
  }

  // Fallback path (offline, pending local mutations, or older DB without 028 RPCs)
  try {
    const full = await getSiteAccountLedger({
      siteId,
      userId: params.userId,
      forceRefresh: params.forceRefresh,
    });
    const accountEntries = filterAccountsLedgerEntries(full.entries);
    const filtered = filterSiteAccountLedgerEntries(accountEntries, {
      query: searchQuery,
      transactionType,
      dateRange,
      customStartDate,
      customEndDate,
    });
    const filteredSummary = computeFilteredLedgerSummary(filtered);

    let startIndex = 0;
    if (params.cursor) {
      const idx = filtered.findIndex(
        (item) =>
          item.date === params.cursor!.date &&
          (SOURCE_PRIORITY_BY_SOURCE[item.source] ?? 1) === params.cursor!.sourcePriority &&
          item.sourceId === params.cursor!.sourceId,
      );
      startIndex = idx >= 0 ? idx + 1 : 0;
    }

    const pageEntries = filtered.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < filtered.length;
    const lastItem = pageEntries[pageEntries.length - 1];

    return {
      siteId,
      entries: pageEntries,
      nextCursor: hasMore && lastItem ? buildLedgerCursorFromItem(lastItem) : null,
      hasMore,
      matchingCount: filtered.length,
      filteredSummary,
      summary: includeSummary ? full.summary : null,
      settlements: full.settlements,
      allocatedAdvanceIds: full.allocatedAdvanceIds,
      isCached: full.isCached,
      isPartialCache: false,
      cachedAt: full.cachedAt,
      usedServerPagination: false,
    };
  } catch (err) {
    // Last-resort offline partial-page fallback (explicitly marked partial_page)
    if (params.userId && !params.cursor) {
      const [pageCache, summaryCache] = await Promise.all([
        offlineStorage.get<{
          entries: UnifiedLedgerItem[];
          filteredSummary: FilteredLedgerSummary;
          matchingCount: number;
          hasMore: boolean;
        }>(params.userId, `accounts_ledger_page1_${siteId}`),
        offlineStorage.get<SiteAccountSummary>(params.userId, `accounts_summary_${siteId}`),
      ]);
      if (pageCache?.data) {
        const filtered = filterSiteAccountLedgerEntries(pageCache.data.entries, {
          query: searchQuery,
          transactionType,
          dateRange,
          customStartDate,
          customEndDate,
        });
        const filteredSummary = computeFilteredLedgerSummary(filtered);
        return {
          siteId,
          entries: filtered,
          nextCursor: null,
          hasMore: false,
          matchingCount: filtered.length,
          filteredSummary,
          summary: summaryCache?.data ?? null,
          settlements: [],
          allocatedAdvanceIds: [],
          isCached: true,
          isPartialCache: pageCache.coverage === 'partial_page' || Boolean(pageCache.data.hasMore),
          cachedAt: pageCache.cachedAt,
          usedServerPagination: false,
        };
      }
    }
    throw err;
  }
}

/**
 * Fetches the complete matching Site Account ledger for export independently of screen pagination.
 */
export async function fetchAllSiteAccountLedgerForExport(params: {
  siteId: string;
  userId?: string;
  searchQuery?: string;
  transactionType?: LedgerTransactionTypeFilter;
  dateRange?: LedgerDateRangeFilter;
  customStartDate?: string | null;
  customEndDate?: string | null;
  maxRows?: number;
}): Promise<{ entries: UnifiedLedgerItem[]; summary: SiteAccountSummary; totalCount: number }> {
  const pageSize = 100;
  const maxRows = params.maxRows ?? 50_000;
  const collected: UnifiedLedgerItem[] = [];
  let cursor: SiteAccountLedgerCursor | null = null;
  let summary: SiteAccountSummary | null = null;
  let totalCount = 0;

  while (true) {
    const page = await getSiteAccountLedgerPage({
      siteId: params.siteId,
      userId: params.userId,
      searchQuery: params.searchQuery,
      transactionType: params.transactionType,
      dateRange: params.dateRange,
      customStartDate: params.customStartDate,
      customEndDate: params.customEndDate,
      cursor,
      limit: pageSize,
      includeSummary: summary === null,
    });
    if (summary === null && page.summary) {
      summary = page.summary;
    }
    totalCount = page.matchingCount;
    collected.push(...page.entries);

    if (collected.length >= maxRows && page.hasMore) {
      throw new Error(
        `Export exceeds the maximum supported limit of ${maxRows.toLocaleString()} records (${totalCount.toLocaleString()} matched). Please narrow your date range or filters and try again.`,
      );
    }
    if (!page.hasMore || !page.nextCursor) {
      break;
    }
    cursor = page.nextCursor;
  }

  if (!summary) {
    const full = await getSiteAccountLedger({ siteId: params.siteId, userId: params.userId });
    summary = full.summary;
  }

  return { entries: collected, summary, totalCount };
}

export type { UnifiedLedgerSource, UnifiedLedgerItem, SiteAccountSummary };
