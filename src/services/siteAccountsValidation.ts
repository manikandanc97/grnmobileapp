import {
  type SiteAccountEntryInput,
  type UnifiedLedgerItem,
} from '@/lib/siteAccounts';
import type { WeeklyLabourSettlementRow } from '@/types/database';
import { getSettledAdvanceDeductionsMap } from '@/lib/weeklySalaryCalculations';
import {
  getExpensesWithCache,
  type ExpenseWithSite,
} from './expenses';
import { getMaterialsWithCache } from './materials';
import { getCashTransactionsWithCache } from './cashBook';
import { getWeeklyLabourSettlements } from './weeklySalary';
import { supabase } from '@/lib/supabase';
import { networkStatus } from './networkStatus';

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

export async function assertExpenseNotProtected(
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

export async function validateExplicitLinks(params: {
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
