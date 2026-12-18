import type {
  ExpenseEntryKind,
  ExpenseEntryMode,
} from '@/types/database';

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
