import { formatDateDisplay } from '@/lib/dateUtils';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import { isDateLockedBySettlement } from '@/lib/weeklySalaryCalculations';
import type { WeeklyLabourSettlementRow } from '@/types/database';
import type {
  LedgerEntryCapabilities,
  LedgerEntryProtectionContext,
} from './siteAccountsLedgerTypes';

function findLinkedSettlementForExpense(
  settlements: readonly WeeklyLabourSettlementRow[],
  item: UnifiedLedgerItem,
): WeeklyLabourSettlementRow | null {
  if (item.entryKind === 'labour_settlement') {
    return (
      settlements.find(
        (s) =>
          !s.deleted_at &&
          s.site_id === item.siteId &&
          (s.expense_id === item.sourceId || s.id === item.sourceId),
      ) ?? null
    );
  }
  if (item.entryKind === 'labour_advance') {
    return (
      settlements.find((s) => {
        if (s.deleted_at || s.site_id !== item.siteId) return false;
        const items = Array.isArray(s.advance_deductions) ? s.advance_deductions : [];
        return items.some((entry) => {
          if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
          const obj = entry as Record<string, unknown>;
          return obj.expenseId === item.sourceId && Number(obj.deductedAmount ?? 0) > 0;
        });
      }) ?? null
    );
  }
  return null;
}

/**
 * Resolves action capabilities and read-only protection explanations for a Site Accounts ledger row.
 */
export function getLedgerEntryCapabilities(
  item: UnifiedLedgerItem,
  context: LedgerEntryProtectionContext = {},
): LedgerEntryCapabilities {
  const { isSiteReadOnly = false, settlements = [], allocatedAdvanceIds } = context;

  const isDailyLabour = item.source === 'site_labor_daily';
  const defaultEditLabel = isDailyLabour ? 'Edit Attendance' : 'Edit Entry';
  const defaultDeleteLabel = isDailyLabour ? 'Delete Attendance' : 'Delete Entry';

  if (isSiteReadOnly) {
    return {
      canViewDetails: true,
      canEdit: false,
      canDelete: false,
      isProtected: true,
      linkedSettlement: null,
      editLabel: defaultEditLabel,
      deleteLabel: defaultDeleteLabel,
      readOnlyReason: 'This site is marked as Completed. Reopen the site to edit or delete entries.',
    };
  }

  if (isDailyLabour) {
    const locked = isDateLockedBySettlement(settlements, item.siteId, item.date);
    if (locked) {
      return {
        canViewDetails: true,
        canEdit: false,
        canDelete: false,
        isProtected: true,
        linkedSettlement: locked,
        editLabel: defaultEditLabel,
        deleteLabel: defaultDeleteLabel,
        readOnlyReason: `Attendance for ${formatDateDisplay(item.date)} is part of settled weekly salary (${formatDateDisplay(locked.week_start)} to ${formatDateDisplay(locked.week_end)}). Edit or reverse that settlement to modify this day.`,
      };
    }

    return {
      canViewDetails: true,
      canEdit: true,
      canDelete: true,
      isProtected: false,
      linkedSettlement: null,
      editLabel: defaultEditLabel,
      deleteLabel: defaultDeleteLabel,
      readOnlyReason: null,
    };
  }

  if (item.source === 'expenses') {
    if (item.entryKind === 'labour_settlement') {
      const linkedSettlement = findLinkedSettlementForExpense(settlements, item);
      return {
        canViewDetails: true,
        canEdit: false,
        canDelete: false,
        isProtected: false,
        linkedSettlement,
        editLabel: defaultEditLabel,
        deleteLabel: 'Delete Entry',
        readOnlyReason: null,
      };
    }

    if (item.entryKind === 'labour_advance' && allocatedAdvanceIds?.has(item.sourceId)) {
      const linkedSettlement = findLinkedSettlementForExpense(settlements, item);
      return {
        canViewDetails: true,
        canEdit: false,
        canDelete: false,
        isProtected: true,
        linkedSettlement,
        editLabel: defaultEditLabel,
        deleteLabel: defaultDeleteLabel,
        readOnlyReason: linkedSettlement
          ? `Allocated to weekly settlement (${formatDateDisplay(linkedSettlement.week_start)} to ${formatDateDisplay(linkedSettlement.week_end)}). Edit or reverse that settlement first to modify this advance.`
          : 'This labour advance has already been allocated to a weekly salary settlement.',
      };
    }

    return {
      canViewDetails: true,
      canEdit: true,
      canDelete: true,
      isProtected: false,
      linkedSettlement: null,
      editLabel: defaultEditLabel,
      deleteLabel: defaultDeleteLabel,
      readOnlyReason: null,
    };
  }

  return {
    canViewDetails: true,
    canEdit: false,
    canDelete: false,
    isProtected: true,
    linkedSettlement: null,
    editLabel: defaultEditLabel,
    deleteLabel: defaultDeleteLabel,
    readOnlyReason:
      item.source === 'materials'
        ? 'Legacy material record. Manage this item from the Materials section.'
        : 'Legacy cash book transaction. Cash book records are read-only in Site Accounts.',
  };
}
