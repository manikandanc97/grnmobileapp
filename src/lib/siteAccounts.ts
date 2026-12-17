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
  toPaise,
} from '@/lib/finance';
import { calculateRecordLaborCost } from '@/lib/laborShifts';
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
}

export interface SiteAccountSummary {
  paymentIn: number;
  paymentOut: number;
  balance: number;
  projectCost: {
    total: number;
    materials: number;
    expenses: number;
    labourWages: number;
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
 * Maps a daily labour attendance record (calculated wages) separately from salary payments.
 */
export function mapLaborDailyToLedgerItem(row: SiteLaborDailyRow): UnifiedLedgerItem {
  const amount = roundCurrency(calculateRecordLaborCost(row));
  const date = normalizeExpenseDateStr(row.work_date) || row.work_date;

  return {
    id: `site_labor_daily:${row.id}`,
    source: 'site_labor_daily',
    sourceId: row.id,
    siteId: row.site_id,
    ownerId: row.owner_id,
    date,
    description: 'Daily Labour Attendance Wages',
    entryKind: 'labour_wages',
    entryMode: 'lump_sum',
    quantity: null,
    unit: null,
    rate: null,
    amount,
    supplierName: null,
    category: 'Labor',
    cashImpact: 'none',
    cashAmount: 0,
    costImpact: amount,
    isHistoricalLegacy: true,
    deduplicatedReason: null,
  };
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

  for (const row of laborRows) {
    if (siteId && row.site_id !== siteId) continue;
    items.push(mapLaborDailyToLedgerItem(row));
  }

  for (const row of cashTransactions) {
    if (siteId && row.site_id !== siteId) continue;
    items.push(mapCashTransactionToLedgerItem(row));
  }

  return items.sort((a, b) => {
    if (a.date !== b.date) return a.date > b.date ? -1 : 1;
    const priorityDiff = SOURCE_SORT_PRIORITY[a.source] - SOURCE_SORT_PRIORITY[b.source];
    if (priorityDiff !== 0) return priorityDiff;
    return a.sourceId > b.sourceId ? -1 : a.sourceId < b.sourceId ? 1 : 0;
  });
}

/**
 * Computes paise-safe Payment In, Payment Out, Balance, Project Cost, Labour Settlement,
 * and Outstanding Liabilities without double-counting purchases, payments, or labour wages.
 */
export function computeSiteAccountSummary(params: {
  siteId?: string;
  expenses?: readonly ExpenseRow[];
  materials?: readonly MaterialRow[];
  laborRows?: readonly SiteLaborDailyRow[];
  cashTransactions?: readonly SiteCashTransactionRow[];
}): SiteAccountSummary {
  const entries = buildUnifiedLedgerEntries(params);

  let paymentInPaise = 0;
  let paymentOutPaise = 0;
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

  return {
    paymentIn: fromPaise(paymentInPaise),
    paymentOut: fromPaise(paymentOutPaise),
    balance: fromPaise(paymentInPaise - paymentOutPaise),
    projectCost: {
      total: fromPaise(totalProjectCostPaise),
      materials: fromPaise(materialsCostPaise),
      expenses: fromPaise(expensesCostPaise),
      labourWages: fromPaise(labourWagesPaise),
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
