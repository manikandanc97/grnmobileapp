import type {
  ExpenseEntryKind,
  ExpenseEntryMode,
  ExpenseRow,
  MaterialRow,
  SiteCashTransactionRow,
  SiteLaborDailyRow,
} from '@/types/database';
import {
  fromPaise,
  resolveMaterialTotalCost,
  roundCurrency,
  toPaise,
} from '@/lib/finance';
import { calculateRecordLaborCost } from '@/lib/laborShifts';
import { normalizeExpenseDateStr } from '@/lib/dateUtils';
import {
  CashImpactDirection,
  PAYMENT_MOVEMENT_ENTRY_KINDS,
  UnifiedLedgerItem,
} from './siteAccountsTypes';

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
