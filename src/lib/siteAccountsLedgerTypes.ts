import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import type { WeeklyLabourSettlementRow } from '@/types/database';

export type LedgerIconKind =
  | 'receipt'
  | 'cash_in'
  | 'cash_out'
  | 'material'
  | 'labour_payment'
  | 'supplier_payment'
  | 'machinery'
  | 'subcontract'
  | 'expense';

export type LedgerAmountTone = 'success' | 'error' | 'default';
export type LedgerStatusTone = 'warning' | 'muted' | 'info';

export interface LedgerEntryPresentation {
  iconKind: LedgerIconKind;
  typeLabel: string;
  quantityRateText: string | null;
  statusLabel: string | null;
  statusTone: LedgerStatusTone | null;
  amountPrefix: '+' | '-' | '';
  amountTone: LedgerAmountTone;
  isEditable: boolean;
}

export type LedgerListRow =
  | {
      type: 'header';
      id: string;
      date: string;
      label: string;
      count: number;
    }
  | {
      type: 'entry';
      id: string;
      item: UnifiedLedgerItem;
      isLastInGroup?: boolean;
    };

export interface PaginatedLedgerResult {
  items: UnifiedLedgerItem[];
  hasMore: boolean;
  totalCount: number;
}

export interface WeeklySalaryDisplayMetadata {
  title: string;
  workGroupsLabel: string;
  salaryPeriodLabel: string | null;
}

export interface LedgerRowDisplay {
  title: string;
  subtitle: string | null;
}

export interface LedgerEntryProtectionContext {
  isSiteReadOnly?: boolean;
  settlements?: readonly WeeklyLabourSettlementRow[];
  allocatedAdvanceIds?: ReadonlySet<string>;
}

export interface LedgerEntryCapabilities {
  canViewDetails: boolean;
  canEdit: boolean;
  canDelete: boolean;
  isProtected: boolean;
  linkedSettlement: WeeklyLabourSettlementRow | null;
  editLabel: string;
  deleteLabel: string;
  readOnlyReason: string | null;
}

export type LedgerExpenseTypeFilter = 'all' | 'labour' | 'other';
/** @deprecated Use LedgerExpenseTypeFilter */
export type LedgerTransactionTypeFilter = LedgerExpenseTypeFilter;

export type LedgerDateRangeFilter = 'all' | 'today' | 'this_week' | 'this_month' | 'custom';

export interface SiteAccountLedgerFilters {
  query: string;
  transactionType: LedgerExpenseTypeFilter;
  dateRange: LedgerDateRangeFilter;
  customStartDate: string | null;
  customEndDate: string | null;
}

export const DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS: SiteAccountLedgerFilters = {
  query: '',
  transactionType: 'all',
  dateRange: 'all',
  customStartDate: null,
  customEndDate: null,
};

export interface QuantityUnitTotal {
  unit: string;
  totalQuantity: number;
}

export interface FilteredLedgerSummary {
  matchingCount: number;
  paymentIn: number;
  paymentOut: number;
  balance: number;
  expensesTotal: number;
  quantityTotalsByUnit: QuantityUnitTotal[];
}
