import type {
  ExpenseEntryKind,
  ExpenseEntryMode,
  ExpenseRow,
  MaterialRow,
  SiteCashTransactionRow,
  SiteLaborDailyRow,
} from '@/types/database';
import {
  formatCurrency,
  fromPaise,
  resolveMaterialTotalCost,
  roundCurrency,
  subtractCurrency,
  toPaise,
} from '@/lib/finance';
import {
  ALL_LABOR_TRADES,
  WORKER_ROLES,
  calculateRecordLaborCost,
  getCustomWorkShifts,
  getRecordRoleCount,
  getRecordRoleRawRate,
  getRecordRoleShifts,
  readCustomWorkEntries,
  readLumpSumEntries,
  type TradeKey,
} from '@/lib/laborShifts';
import { normalizeExpenseDateStr } from '@/lib/dateUtils';

export const SITE_ACCOUNT_ENTRY_KINDS: readonly ExpenseEntryKind[] = [
  'expense',
  'material_purchase',
  'labour_advance',
  'labour_settlement',
  'supplier_payment',
  'payment_out',
  'payment_in',
] as const;

export const SITE_ACCOUNT_ENTRY_MODES: readonly ExpenseEntryMode[] = [
  'lump_sum',
  'quantity_rate',
] as const;

export const PAYMENT_MOVEMENT_ENTRY_KINDS: ReadonlySet<ExpenseEntryKind> = new Set([
  'payment_in',
  'payment_out',
  'supplier_payment',
  'labour_advance',
  'labour_settlement',
]);

export type UnifiedLedgerSource =
  | 'expenses'
  | 'materials'
  | 'site_labor_daily'
  | 'site_cash_transactions';

export type CashImpactDirection = 'in' | 'out' | 'none';

export type UnifiedLedgerEntryKind =
  | ExpenseEntryKind
  | 'cash_in'
  | 'cash_out'
  | 'labour_wages'
  | 'material_legacy';

export interface LabourLedgerMeta {
  workKey: string;
  workLabel: string;
  workersCount: number;
  shifts: number;
  rate: number | null;
  isLumpSum: boolean;
  shiftLabel?: string;
  workDate: string;
}

export interface UnifiedLedgerItem {
  id: string;
  source: UnifiedLedgerSource;
  sourceId: string;
  siteId: string;
  ownerId: string;
  date: string;
  description: string;
  entryKind: UnifiedLedgerEntryKind;
  entryMode: ExpenseEntryMode;
  quantity: number | null;
  unit: string | null;
  rate: number | null;
  amount: number;
  supplierName: string | null;
  category: string | null;
  cashImpact: CashImpactDirection;
  cashAmount: number;
  costImpact: number;
  isHistoricalLegacy: boolean;
  deduplicatedReason: string | null;
  labourMeta?: LabourLedgerMeta;
}

export interface SiteAccountSummary {
  paymentIn: number;
  paymentOut: number;
  balance: number;
  budget: {
    projectBudget: number;
    remainingBudget: number;
  };
  projectCost: {
    total: number;
    materials: number;
    expenses: number;
    labourWages: number;
  };
  cashOutflows: {
    total: number;
    materials: number;
    labour: number;
    expenses: number;
  };
  labour: {
    calculatedWages: number;
    advancesPaid: number;
    settlementsPaid: number;
    totalPaid: number;
    netBalance: number;
  };
  liabilities: {
    unpaidLabourWages: number;
  };
  excludedDuplicateCount: number;
}

export interface SiteAccountEntryInput {
  siteId: string;
  date: string;
  description: string;
  entryKind?: ExpenseEntryKind;
  entryMode?: ExpenseEntryMode;
  quantity?: number | null;
  unit?: string | null;
  rate?: number | null;
  amount?: number | null;
  supplierName?: string | null;
  category?: string | null;
  paymentMethod?: string;
  notes?: string | null;
  linkedMaterialId?: string | null;
  linkedExpenseId?: string | null;
  linkedCashTransactionId?: string | null;
}

export interface SiteAccountEntryValidationResult {
  valid: boolean;
  errors: string[];
  normalized?: {
    siteId: string;
    date: string;
    description: string;
    entryKind: ExpenseEntryKind;
    entryMode: ExpenseEntryMode;
    quantity: number | null;
    unit: string | null;
    rate: number | null;
    amount: number;
    supplierName: string | null;
    category: string | null;
  };
}

/**
 * Calculates paise-safe amount for quantity * rate entries.
 * Rejects negative or non-finite inputs to 0.
 */
export function calculateQuantityRateAmount(quantity: number, rate: number): number {
  const q = Number.isFinite(quantity) && quantity >= 0 ? quantity : 0;
  const r = Number.isFinite(rate) && rate >= 0 ? rate : 0;
  return roundCurrency(q * r);
}

/**
 * Formats a quantity_rate entry in notebook style, e.g. "80 Bags × ₹320 = ₹25,600".
 */
export function formatQuantityRateSummary(
  quantity: number,
  unit: string | null | undefined,
  rate: number,
  amount?: number
): string {
  const resolvedAmount = amount !== undefined ? roundCurrency(amount) : calculateQuantityRateAmount(quantity, rate);
  const unitPart = unit && unit.trim() ? ` ${unit.trim()}` : '';
  return `${quantity}${unitPart} × ${formatCurrency(rate)} = ${formatCurrency(resolvedAmount)}`;
}

/**
 * Validates a notebook-style site account entry without requiring category or inventory fields.
 */
export function validateSiteAccountEntryInput(
  input: SiteAccountEntryInput
): SiteAccountEntryValidationResult {
  const errors: string[] = [];
  const siteId = (input.siteId ?? '').trim();
  if (!siteId) errors.push('siteId is required.');

  const date = (input.date ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    errors.push('date must be in YYYY-MM-DD format.');
  }

  const description = (input.description ?? '').trim();
  if (!description) {
    errors.push('description is required.');
  }

  const entryKind: ExpenseEntryKind = input.entryKind ?? 'expense';
  if (!SITE_ACCOUNT_ENTRY_KINDS.includes(entryKind)) {
    errors.push(`Unsupported entryKind: ${String(entryKind)}`);
  }

  const entryMode: ExpenseEntryMode = input.entryMode ?? 'lump_sum';
  if (!SITE_ACCOUNT_ENTRY_MODES.includes(entryMode)) {
    errors.push(`Unsupported entryMode: ${String(entryMode)}`);
  }

  const unit = input.unit ? input.unit.replace(/[\x00-\x1F\x7F]/g, '').replace(/\s+/g, ' ').trim() || null : null;
  if (unit && unit.length > 30) {
    errors.push('unit must be 30 characters or fewer.');
  }

  let quantity: number | null = null;
  let rate: number | null = null;
  let resolvedAmount = 0;

  if (entryMode === 'quantity_rate') {
    const q = input.quantity === null || input.quantity === undefined ? NaN : Number(input.quantity);
    const r = input.rate === null || input.rate === undefined ? NaN : Number(input.rate);
    if (!Number.isFinite(q) || q < 0) {
      errors.push('quantity must be a non-negative finite number for quantity_rate entries.');
    }
    if (!Number.isFinite(r) || r < 0) {
      errors.push('rate must be a non-negative finite number for quantity_rate entries.');
    }

    if (Number.isFinite(q) && q >= 0 && Number.isFinite(r) && r >= 0) {
      quantity = q;
      rate = r;
      const computed = calculateQuantityRateAmount(q, r);
      if (input.amount !== null && input.amount !== undefined) {
        const provided = Number(input.amount);
        if (!Number.isFinite(provided) || provided < 0) {
          errors.push('amount must be a non-negative finite number.');
        } else if (Math.abs(toPaise(provided) - toPaise(computed)) > 1) {
          errors.push('amount must equal quantity * rate within 1 paise.');
        } else {
          resolvedAmount = roundCurrency(provided);
        }
      } else {
        resolvedAmount = computed;
      }
    }
  } else {
    const amt = input.amount === null || input.amount === undefined ? NaN : Number(input.amount);
    if (!Number.isFinite(amt) || amt < 0) {
      errors.push('amount must be a non-negative finite number for lump_sum entries.');
    } else {
      resolvedAmount = roundCurrency(amt);
    }
  }

  const supplierName = input.supplierName ? input.supplierName.trim() || null : null;
  const category = input.category ? input.category.trim() || null : null;

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    normalized: {
      siteId,
      date,
      description,
      entryKind,
      entryMode,
      quantity,
      unit,
      rate,
      amount: resolvedAmount,
      supplierName,
      category,
    },
  };
}

/**
 * Maps an expenses row (legacy or Phase 2 notebook entry) into the unified ledger contract.
 */
export function mapExpenseToLedgerItem(row: ExpenseRow): UnifiedLedgerItem {
  const entryKind: ExpenseEntryKind = row.entry_kind ?? 'expense';
  const entryMode: ExpenseEntryMode = row.entry_mode ?? 'lump_sum';
  const amount = roundCurrency(row.amount);
  const date = normalizeExpenseDateStr(row.expense_date) || row.expense_date;

  const hasLinkedCash = Boolean(row.linked_cash_transaction_id);
  const hasLinkedCost = Boolean(row.linked_material_id || row.linked_expense_id);

  let cashImpact: CashImpactDirection = 'none';
  let cashAmount = 0;
  let costImpact = 0;
  let deduplicatedReason: string | null = null;

  if (entryKind === 'payment_in') {
    if (hasLinkedCash) {
      deduplicatedReason = 'linked_cash_transaction';
    } else {
      cashImpact = 'in';
      cashAmount = amount;
    }
  } else if (PAYMENT_MOVEMENT_ENTRY_KINDS.has(entryKind)) {
    // Payment movements (labour_advance, labour_settlement, supplier_payment, payment_out)
    // settle liabilities or move cash without adding duplicate project cost.
    if (hasLinkedCash) {
      deduplicatedReason = 'linked_cash_transaction';
    } else {
      cashImpact = 'out';
      cashAmount = amount;
    }
    if (hasLinkedCost) {
      deduplicatedReason = deduplicatedReason ?? 'linked_cost_record';
    }
  } else {
    // 'expense' or 'material_purchase'
    if (hasLinkedCost) {
      costImpact = 0;
      deduplicatedReason = row.linked_material_id ? 'linked_material' : 'linked_expense';
    } else {
      costImpact = amount;
    }

    // Preserve historical Pending records without silently converting them into paid cash outflows.
    if (row.payment_status === 'Pending') {
      cashImpact = 'none';
      cashAmount = 0;
    } else if (hasLinkedCash) {
      cashImpact = 'none';
      cashAmount = 0;
      deduplicatedReason = deduplicatedReason ?? 'linked_cash_transaction';
    } else {
      cashImpact = 'out';
      cashAmount = amount;
    }
  }

  return {
    id: `expenses:${row.id}`,
    source: 'expenses',
    sourceId: row.id,
    siteId: row.site_id,
    ownerId: row.owner_id,
    date,
    description: row.title,
    entryKind,
    entryMode,
    quantity: row.quantity ?? null,
    unit: row.unit ?? null,
    rate: row.rate ?? null,
    amount,
    supplierName: row.vendor ?? null,
    category: row.category ?? null,
    cashImpact,
    cashAmount,
    costImpact,
    isHistoricalLegacy: entryKind === 'expense' && entryMode === 'lump_sum' && !row.linked_material_id && !row.linked_expense_id && !row.linked_cash_transaction_id,
    deduplicatedReason,
  };
}

/**
 * Maps a historical materials row without silently assuming it was paid or unpaid.
 */
export function mapMaterialToLedgerItem(row: MaterialRow): UnifiedLedgerItem {
  const amount = resolveMaterialTotalCost(row.total_cost, row.quantity, row.unit_price);
  const date =
    normalizeExpenseDateStr(row.purchase_date) ||
    normalizeExpenseDateStr(row.created_at) ||
    '';

  return {
    id: `materials:${row.id}`,
    source: 'materials',
    sourceId: row.id,
    siteId: row.site_id,
    ownerId: row.owner_id,
    date,
    description: row.name,
    entryKind: 'material_legacy',
    entryMode: 'quantity_rate',
    quantity: Number.isFinite(Number(row.quantity)) ? Number(row.quantity) : null,
    unit: row.unit ?? null,
    rate: Number.isFinite(Number(row.unit_price)) ? Number(row.unit_price) : null,
    amount,
    supplierName: row.supplier ?? null,
    category: row.category ?? null,
    cashImpact: 'none',
    cashAmount: 0,
    costImpact: amount,
    isHistoricalLegacy: true,
    deduplicatedReason: null,
  };
}

/**
 * Maps a daily labour attendance record into date-wise, work-wise ledger items
 * (standard roles, lump-sum trades, and custom work entries) without creating duplicate expenses.
 */
export function mapLaborDailyToLedgerItems(row: SiteLaborDailyRow): UnifiedLedgerItem[] {
  const date = normalizeExpenseDateStr(row.work_date) || row.work_date;
  const lumpSums = readLumpSumEntries(row);
  const overriddenRoleKeys = new Set<string>();

  for (const trade of ALL_LABOR_TRADES) {
    if (!trade.supportsLumpSum) continue;
    if (lumpSums[trade.key]?.enabled) {
      for (const rk of trade.roleKeys) {
        overriddenRoleKeys.add(rk);
      }
    }
  }

  const items: UnifiedLedgerItem[] = [];

  for (const role of WORKER_ROLES) {
    if (overriddenRoleKeys.has(role.key)) continue;
    const rawCount = getRecordRoleCount(row, role.key);
    const workersCount = Number.isFinite(rawCount) && rawCount >= 0 ? Math.trunc(rawCount) : 0;
    const shifts = roundCurrency(getRecordRoleShifts(row, role.key));
    const rawRate = getRecordRoleRawRate(row, role.key);
    const rate = Number.isFinite(rawRate) && rawRate >= 0 ? roundCurrency(rawRate) : 0;
    const amount = roundCurrency(shifts * rate);

    if (workersCount <= 0 && shifts <= 0 && amount <= 0) continue;

    items.push({
      id: `site_labor_daily:${row.id}:role:${role.key}`,
      source: 'site_labor_daily',
      sourceId: row.id,
      siteId: row.site_id,
      ownerId: row.owner_id,
      date,
      description: role.label,
      entryKind: 'labour_wages',
      entryMode: 'quantity_rate',
      quantity: shifts,
      unit: 'Shifts',
      rate,
      amount,
      supplierName: null,
      category: 'Labour',
      cashImpact: 'none',
      cashAmount: 0,
      costImpact: amount,
      isHistoricalLegacy: true,
      deduplicatedReason: null,
      labourMeta: {
        workKey: role.key,
        workLabel: role.label,
        workersCount,
        shifts,
        rate,
        isLumpSum: false,
        workDate: date,
      },
    });
  }

  for (const trade of ALL_LABOR_TRADES) {
    if (!trade.supportsLumpSum) continue;
    const entry = lumpSums[trade.key as TradeKey];
    if (!entry?.enabled) continue;
    const workersCount = Math.max(0, Math.trunc(Number(entry.persons) || 0));
    const amount = roundCurrency(Number(entry.amount) || 0);
    if (workersCount <= 0 && amount <= 0) continue;

    const shifts =
      Number(entry.labourDays) > 0
        ? roundCurrency(Number(entry.labourDays))
        : roundCurrency((Number(entry.shift) || 1) * workersCount);

    items.push({
      id: `site_labor_daily:${row.id}:lump_sum:${trade.key}`,
      source: 'site_labor_daily',
      sourceId: row.id,
      siteId: row.site_id,
      ownerId: row.owner_id,
      date,
      description: `${trade.label} (Lump Sum)`,
      entryKind: 'labour_wages',
      entryMode: 'lump_sum',
      quantity: workersCount > 0 ? workersCount : null,
      unit: workersCount > 0 ? 'Workers' : null,
      rate: null,
      amount,
      supplierName: null,
      category: 'Labour',
      cashImpact: 'none',
      cashAmount: 0,
      costImpact: amount,
      isHistoricalLegacy: true,
      deduplicatedReason: null,
      labourMeta: {
        workKey: trade.key,
        workLabel: `${trade.label} (Lump Sum)`,
        workersCount,
        shifts,
        rate: null,
        isLumpSum: true,
        shiftLabel: entry.shift,
        workDate: date,
      },
    });
  }

  for (const cw of readCustomWorkEntries(row)) {
    const workersCount = Math.max(0, Math.trunc(Number(cw.count) || 0));
    const shifts = roundCurrency(getCustomWorkShifts(cw));
    const rate = Number.isFinite(Number(cw.rate)) && Number(cw.rate) >= 0 ? roundCurrency(Number(cw.rate)) : 0;
    const amount = roundCurrency(shifts * rate);

    if (workersCount <= 0 && shifts <= 0 && amount <= 0) continue;

    items.push({
      id: `site_labor_daily:${row.id}:${cw.key}`,
      source: 'site_labor_daily',
      sourceId: row.id,
      siteId: row.site_id,
      ownerId: row.owner_id,
      date,
      description: cw.name,
      entryKind: 'labour_wages',
      entryMode: 'quantity_rate',
      quantity: shifts,
      unit: 'Shifts',
      rate,
      amount,
      supplierName: null,
      category: 'Labour',
      cashImpact: 'none',
      cashAmount: 0,
      costImpact: amount,
      isHistoricalLegacy: true,
      deduplicatedReason: null,
      labourMeta: {
        workKey: cw.key,
        workLabel: cw.name,
        workersCount,
        shifts,
        rate,
        isLumpSum: false,
        workDate: date,
      },
    });
  }

  return items;
}

/**
 * Maps a daily labour attendance record (calculated wages) separately from salary payments.
 */
export function mapLaborDailyToLedgerItem(row: SiteLaborDailyRow): UnifiedLedgerItem {
  const amount = roundCurrency(calculateRecordLaborCost(row));
  const date = normalizeExpenseDateStr(row.work_date) || row.work_date;

  return {
    id: `site_labor_daily:${row.site_id}:${date}`,
    source: 'site_labor_daily',
    sourceId: row.id,
    siteId: row.site_id,
    ownerId: row.owner_id,
    date,
    description: 'Labour',
    entryKind: 'labour_wages',
    entryMode: 'lump_sum',
    quantity: null,
    unit: null,
    rate: null,
    amount,
    supplierName: null,
    category: 'Labour',
    cashImpact: 'none',
    cashAmount: 0,
    costImpact: amount,
    isHistoricalLegacy: true,
    deduplicatedReason: null,
  };
}

/**
 * Aggregates all daily labour attendance wages into a single "Labour" ledger entry
 * per date and site without duplicating database records or altering wage calculations.
 */
export function aggregateDailyLaborToLedgerItems(
  laborRows: readonly SiteLaborDailyRow[],
  siteId?: string,
): UnifiedLedgerItem[] {
  const grouped = new Map<
    string,
    {
      firstRow: SiteLaborDailyRow;
      siteId: string;
      date: string;
      totalPaise: number;
    }
  >();

  for (const row of laborRows) {
    if (siteId && row.site_id !== siteId) continue;
    const date = normalizeExpenseDateStr(row.work_date) || row.work_date;
    const key = `${row.site_id}::${date}`;
    const rowCostPaise = toPaise(roundCurrency(calculateRecordLaborCost(row)));
    const existing = grouped.get(key);
    if (existing) {
      existing.totalPaise += rowCostPaise;
    } else {
      grouped.set(key, {
        firstRow: row,
        siteId: row.site_id,
        date,
        totalPaise: rowCostPaise,
      });
    }
  }

  const items: UnifiedLedgerItem[] = [];
  for (const group of grouped.values()) {
    const totalAmount = fromPaise(group.totalPaise);
    if (totalAmount <= 0) continue;
    items.push({
      id: `site_labor_daily:${group.siteId}:${group.date}`,
      source: 'site_labor_daily',
      sourceId: group.firstRow.id,
      siteId: group.siteId,
      ownerId: group.firstRow.owner_id,
      date: group.date,
      description: 'Labour',
      entryKind: 'labour_wages',
      entryMode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      amount: totalAmount,
      supplierName: null,
      category: 'Labour',
      cashImpact: 'none',
      cashAmount: 0,
      costImpact: totalAmount,
      isHistoricalLegacy: true,
      deduplicatedReason: null,
    });
  }

  return items;
}

/**
 * Maps a site_cash_transactions row (Payment In / Payment Out) without adding duplicate project cost.
 */
export function mapCashTransactionToLedgerItem(row: SiteCashTransactionRow): UnifiedLedgerItem {
  const amount = roundCurrency(row.amount);
  const date = normalizeExpenseDateStr(row.transaction_date) || row.transaction_date;
  const isInward = row.transaction_type === 'INWARD';

  return {
    id: `site_cash_transactions:${row.id}`,
    source: 'site_cash_transactions',
    sourceId: row.id,
    siteId: row.site_id,
    ownerId: row.owner_id,
    date,
    description: row.particulars,
    entryKind: isInward ? 'cash_in' : 'cash_out',
    entryMode: 'lump_sum',
    quantity: null,
    unit: null,
    rate: null,
    amount,
    supplierName: null,
    category: null,
    cashImpact: isInward ? 'in' : 'out',
    cashAmount: amount,
    costImpact: 0,
    isHistoricalLegacy: true,
    deduplicatedReason: null,
  };
}

const SOURCE_SORT_PRIORITY: Record<UnifiedLedgerSource, number> = {
  expenses: 1,
  site_cash_transactions: 2,
  materials: 3,
  site_labor_daily: 4,
};

/**
 * Deterministically builds a backward-compatible unified ledger list from all 4 source tables.
 */
export function buildUnifiedLedgerEntries(params: {
  siteId?: string;
  expenses?: readonly ExpenseRow[];
  materials?: readonly MaterialRow[];
  laborRows?: readonly SiteLaborDailyRow[];
  cashTransactions?: readonly SiteCashTransactionRow[];
}): UnifiedLedgerItem[] {
  const { siteId, expenses = [], materials = [], laborRows = [], cashTransactions = [] } = params;
  const items: UnifiedLedgerItem[] = [];

  for (const row of expenses) {
    if (row.deleted_at) continue;
    if (siteId && row.site_id !== siteId) continue;
    items.push(mapExpenseToLedgerItem(row));
  }

  for (const row of materials) {
    if (row.deleted_at) continue;
    if (siteId && row.site_id !== siteId) continue;
    items.push(mapMaterialToLedgerItem(row));
  }

  items.push(...aggregateDailyLaborToLedgerItems(laborRows, siteId));

  for (const row of cashTransactions) {
    if (siteId && row.site_id !== siteId) continue;
    items.push(mapCashTransactionToLedgerItem(row));
  }

  return items.sort((a, b) => {
    if (a.date !== b.date) return a.date > b.date ? -1 : 1;
    const priorityDiff = SOURCE_SORT_PRIORITY[a.source] - SOURCE_SORT_PRIORITY[b.source];
    if (priorityDiff !== 0) return priorityDiff;
    if (a.sourceId !== b.sourceId) return a.sourceId > b.sourceId ? -1 : 1;
    return a.id > b.id ? 1 : a.id < b.id ? -1 : 0;
  });
}

/**
 * Computes paise-safe Payment In, Payment Out, Balance, Project Cost, Labour Settlement,
 * and Outstanding Liabilities without double-counting purchases, payments, or labour wages.
 */
export function computeSiteAccountSummary(params: {
  siteId?: string;
  projectBudget?: number | null;
  expenses?: readonly ExpenseRow[];
  materials?: readonly MaterialRow[];
  laborRows?: readonly SiteLaborDailyRow[];
  cashTransactions?: readonly SiteCashTransactionRow[];
}): SiteAccountSummary {
  const entries = buildUnifiedLedgerEntries(params);

  let paymentInPaise = 0;
  let paymentOutPaise = 0;
  let cashMaterialsPaise = 0;
  let cashLabourPaise = 0;
  let cashExpensesPaise = 0;
  let materialsCostPaise = 0;
  let expensesCostPaise = 0;
  let labourWagesPaise = 0;
  let labourAdvancesPaise = 0;
  let labourSettlementsPaise = 0;
  let excludedDuplicateCount = 0;

  for (const item of entries) {
    if (item.deduplicatedReason) {
      excludedDuplicateCount += 1;
    }

    const cashPaise = toPaise(item.cashAmount);
    if (item.cashImpact === 'in') {
      paymentInPaise += cashPaise;
    } else if (item.cashImpact === 'out') {
      paymentOutPaise += cashPaise;
      if (item.entryKind === 'material_purchase' || item.entryKind === 'supplier_payment') {
        cashMaterialsPaise += cashPaise;
      } else if (item.entryKind === 'labour_advance' || item.entryKind === 'labour_settlement') {
        cashLabourPaise += cashPaise;
      } else {
        cashExpensesPaise += cashPaise;
      }
    }

    const costPaise = toPaise(item.costImpact);
    if (item.source === 'materials' || item.entryKind === 'material_purchase') {
      materialsCostPaise += costPaise;
    } else if (item.source === 'site_labor_daily') {
      labourWagesPaise += costPaise;
    } else if (item.source === 'expenses') {
      expensesCostPaise += costPaise;
    }

    if (item.entryKind === 'labour_advance') {
      labourAdvancesPaise += toPaise(item.amount);
    } else if (item.entryKind === 'labour_settlement') {
      labourSettlementsPaise += toPaise(item.amount);
    }
  }

  const totalLabourPaidPaise = labourAdvancesPaise + labourSettlementsPaise;
  const labourNetBalancePaise = labourWagesPaise - totalLabourPaidPaise;
  const unpaidLabourWagesPaise = Math.max(0, labourNetBalancePaise);
  const totalProjectCostPaise = materialsCostPaise + expensesCostPaise + labourWagesPaise;
  const totalProjectCost = fromPaise(totalProjectCostPaise);
  const totalCashOutflow = fromPaise(paymentOutPaise);
  const resolvedProjectBudget =
    params.projectBudget !== null &&
    params.projectBudget !== undefined &&
    Number.isFinite(Number(params.projectBudget))
      ? roundCurrency(Number(params.projectBudget))
      : 0;
  const remainingBudget = subtractCurrency(resolvedProjectBudget, totalCashOutflow);

  return {
    paymentIn: fromPaise(paymentInPaise),
    paymentOut: totalCashOutflow,
    balance: fromPaise(paymentInPaise - paymentOutPaise),
    budget: {
      projectBudget: resolvedProjectBudget,
      remainingBudget,
    },
    projectCost: {
      total: totalProjectCost,
      materials: fromPaise(materialsCostPaise),
      expenses: fromPaise(expensesCostPaise),
      labourWages: fromPaise(labourWagesPaise),
    },
    cashOutflows: {
      total: totalCashOutflow,
      materials: fromPaise(cashMaterialsPaise),
      labour: fromPaise(cashLabourPaise),
      expenses: fromPaise(cashExpensesPaise),
    },
    labour: {
      calculatedWages: fromPaise(labourWagesPaise),
      advancesPaid: fromPaise(labourAdvancesPaise),
      settlementsPaid: fromPaise(labourSettlementsPaise),
      totalPaid: fromPaise(totalLabourPaidPaise),
      netBalance: fromPaise(labourNetBalancePaise),
    },
    liabilities: {
      unpaidLabourWages: fromPaise(unpaidLabourWagesPaise),
    },
    excludedDuplicateCount,
  };
}
