import type {
  ExpenseRow,
  MaterialRow,
  SiteCashTransactionRow,
  SiteLaborDailyRow,
} from '@/types/database';
import {
  fromPaise,
  roundCurrency,
  subtractCurrency,
  toPaise,
} from '@/lib/finance';
import {
  aggregateDailyLaborToLedgerItems,
  mapCashTransactionToLedgerItem,
  mapExpenseToLedgerItem,
  mapMaterialToLedgerItem,
} from './siteAccountsMappers';
import {
  SiteAccountSummary,
  UnifiedLedgerItem,
  UnifiedLedgerSource,
} from './siteAccountsTypes';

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
