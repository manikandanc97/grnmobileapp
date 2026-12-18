import {
  mapExpenseToLedgerItem,
  type SiteAccountEntryInput,
  type SiteAccountSummary,
  type UnifiedLedgerItem,
  type UnifiedLedgerSource,
  validateSiteAccountEntryInput,
} from '@/lib/siteAccounts';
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
import { generateUUID } from './offlineQueue';
import type {
  LedgerDateRangeFilter,
  LedgerTransactionTypeFilter,
} from '@/lib/siteAccountsLedger';
import {
  assertEditableSiteAccountTarget,
  assertExpenseNotProtected,
  validateExplicitLinks,
  type CreateSiteAccountEntryInput,
  type UpdateSiteAccountEntryInput,
} from './siteAccountsValidation';
import {
  buildLedgerCursorFromItem,
  getSiteAccountLedger,
  getSiteAccountLedgerPage,
  getSiteAccountSummary,
  type SiteAccountLedgerCursor,
  type SiteAccountLedgerPageResult,
  type SiteAccountLedgerResult,
  type SiteAccountSummaryResult,
} from './siteAccountsLedger';

export {
  assertEditableSiteAccountTarget,
  buildLedgerCursorFromItem,
  getSiteAccountLedger,
  getSiteAccountLedgerPage,
  getSiteAccountSummary,
};
export type {
  CreateSiteAccountEntryInput,
  UpdateSiteAccountEntryInput,
  SiteAccountLedgerResult,
  SiteAccountLedgerCursor,
  SiteAccountLedgerPageResult,
  SiteAccountSummaryResult,
  UnifiedLedgerSource,
  UnifiedLedgerItem,
  SiteAccountSummary,
};

function validateNormalizedEntryInput(input: SiteAccountEntryInput, fallbackError: string) {
  const validation = validateSiteAccountEntryInput(input);
  if (!validation.valid || !validation.normalized) {
    throw new Error(validation.errors[0] || fallbackError);
  }
  const normalized = validation.normalized;
  if (normalized.amount <= 0) {
    throw new Error('Amount must be greater than 0.');
  }
  if (normalized.entryMode === 'quantity_rate' && (normalized.quantity ?? 0) <= 0) {
    throw new Error('Quantity must be greater than 0 for quantity_rate entries.');
  }
  return normalized;
}

/**
 * Creates a new Site Account entry (Expense, Material Purchase, Payment In, Payment Out,
 * Supplier Payment, Labour Advance, or Labour Settlement) with offline queue & retry idempotency.
 */
export async function createSiteAccountEntry(
  input: CreateSiteAccountEntryInput,
  userId?: string,
): Promise<UnifiedLedgerItem> {
  const normalized = validateNormalizedEntryInput(input, 'Invalid site account entry.');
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

  const resolvedMode = input.entryMode ?? existing.entry_mode ?? 'lump_sum';
  const mergedInput: SiteAccountEntryInput = {
    siteId: existing.site_id,
    date: input.date ?? existing.expense_date,
    description: input.description ?? existing.title,
    entryKind: input.entryKind ?? existing.entry_kind ?? 'expense',
    entryMode: resolvedMode,
    quantity:
      resolvedMode === 'lump_sum'
        ? null
        : input.quantity !== undefined
          ? input.quantity
          : existing.quantity,
    unit:
      input.unit !== undefined
        ? input.unit
        : resolvedMode === 'lump_sum'
          ? null
          : existing.unit,
    rate:
      resolvedMode === 'lump_sum'
        ? null
        : input.rate !== undefined
          ? input.rate
          : existing.rate,
    amount:
      input.amount !== undefined
        ? input.amount
        : resolvedMode === 'quantity_rate' &&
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

  const normalized = validateNormalizedEntryInput(mergedInput, 'Invalid site account update.');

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
