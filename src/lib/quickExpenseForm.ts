import {
  calculateQuantityRateAmount,
  formatQuantityRateSummary,
  type SiteAccountEntryInput,
  validateSiteAccountEntryInput,
} from '@/lib/siteAccounts';
import { formatCurrency, roundCurrency } from '@/lib/finance';
import { formatNotesWithWorkGroup } from '@/lib/sitePaymentForm';
import type { ExpenseEntryMode } from '@/types/database';

export type QuickExpenseEntryKind = 'expense' | 'labour_advance';

export interface QuickExpenseFormState {
  siteId: string;
  entryKind?: QuickExpenseEntryKind;
  workGroup?: string;
  date: string; // YYYY-MM-DD
  description: string;
  entryMode: ExpenseEntryMode;
  directAmount: string;
  quantity: string;
  unit: string;
  rate: string;
  supplierName: string;
  notes: string;
}

export interface QuickExpenseValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  computedAmount: number | null;
}

/**
 * Parses a positive finite decimal number from a string input.
 * Rejects empty strings, non-numeric text, negative numbers, and non-finite values.
 */
export function parsePositiveDecimal(raw: string): number | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}

/**
 * Parses a non-negative finite decimal number from a string input.
 */
export function parseNonNegativeDecimal(raw: string): number | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

/**
 * Resolves the effective amount for the current entry mode.
 * Returns null when required numeric inputs are missing or invalid.
 */
export function resolveQuickExpenseAmount(state: Pick<
  QuickExpenseFormState,
  'entryKind' | 'entryMode' | 'directAmount' | 'quantity' | 'rate'
>): number | null {
  if (state.entryKind !== 'labour_advance' && state.entryMode === 'quantity_rate') {
    const qty = parsePositiveDecimal(state.quantity);
    const rate = parsePositiveDecimal(state.rate);
    if (qty === null || rate === null) return null;
    const total = calculateQuantityRateAmount(qty, rate);
    return total > 0 ? total : null;
  }

  const direct = parsePositiveDecimal(state.directAmount);
  return direct !== null ? roundCurrency(direct) : null;
}

/**
 * Formats a live preview line for Quantity × Rate mode, or null if incomplete.
 */
export function getQuickExpenseFormulaPreview(state: Pick<
  QuickExpenseFormState,
  'entryKind' | 'entryMode' | 'quantity' | 'unit' | 'rate'
>): string | null {
  if (state.entryKind === 'labour_advance' || state.entryMode !== 'quantity_rate') return null;
  const qty = parsePositiveDecimal(state.quantity);
  const rate = parsePositiveDecimal(state.rate);
  if (qty === null || rate === null) return null;
  const total = calculateQuantityRateAmount(qty, rate);
  return formatQuantityRateSummary(qty, state.unit, rate, total);
}

/**
 * Validates Quick Expense form state and returns field-level errors.
 */
export function validateQuickExpenseForm(
  state: QuickExpenseFormState,
): QuickExpenseValidationResult {
  const errors: Record<string, string> = {};

  if (!state.siteId.trim()) {
    errors.site = 'Site is required.';
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(state.date.trim())) {
    errors.date = 'Valid date is required.';
  }

  if (!state.description.trim()) {
    errors.description = 'Description is required.';
  }

  let computedAmount: number | null = null;

  if (state.entryKind !== 'labour_advance' && state.entryMode === 'quantity_rate') {
    const qty = parsePositiveDecimal(state.quantity);
    if (qty === null) {
      errors.quantity = 'Enter a valid quantity greater than 0.';
    }

    const rate = parsePositiveDecimal(state.rate);
    if (rate === null) {
      errors.rate = 'Enter a valid rate greater than 0.';
    }

    const cleanUnit = state.unit.replace(/[\x00-\x1F\x7F]/g, '').replace(/\s+/g, ' ').trim();
    if (cleanUnit.length > 30) {
      errors.unit = 'Unit must be 30 characters or fewer.';
    }

    if (qty !== null && rate !== null) {
      computedAmount = calculateQuantityRateAmount(qty, rate);
      if (computedAmount <= 0) {
        errors.amount = 'Calculated amount must be greater than 0.';
      }
    }
  } else {
    const direct = parsePositiveDecimal(state.directAmount);
    if (direct === null) {
      errors.directAmount = 'Enter a valid amount greater than 0.';
    } else {
      computedAmount = roundCurrency(direct);
    }
  }

  if (Object.keys(errors).length === 0 && computedAmount !== null) {
    const payload = buildQuickExpenseInput(state, computedAmount);
    const serviceCheck = validateSiteAccountEntryInput(payload);
    if (!serviceCheck.valid && serviceCheck.errors.length > 0) {
      errors.form = serviceCheck.errors[0];
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    computedAmount,
  };
}

/**
 * Builds the SiteAccountEntryInput payload for createSiteAccountEntry / updateSiteAccountEntry.
 */
export function buildQuickExpenseInput(
  state: QuickExpenseFormState,
  resolvedAmount?: number,
): SiteAccountEntryInput {
  const isAdvance = state.entryKind === 'labour_advance';
  const amount = resolvedAmount ?? resolveQuickExpenseAmount(state) ?? 0;
  const isQtyRate = !isAdvance && state.entryMode === 'quantity_rate';
  const qty = isQtyRate ? parsePositiveDecimal(state.quantity) : null;
  const rate = isQtyRate ? parsePositiveDecimal(state.rate) : null;
  const cleanUnit = isQtyRate
    ? state.unit.replace(/[\x00-\x1F\x7F]/g, '').replace(/\s+/g, ' ').trim() || null
    : null;
  const notes = isAdvance
    ? formatNotesWithWorkGroup(state.notes, 'labour_advance', state.workGroup)
    : state.notes.trim() || null;

  return {
    siteId: state.siteId.trim(),
    date: state.date.trim(),
    description: state.description.trim(),
    entryKind: isAdvance ? 'labour_advance' : 'expense',
    entryMode: isQtyRate ? 'quantity_rate' : 'lump_sum',
    quantity: qty,
    unit: cleanUnit,
    rate,
    amount: roundCurrency(amount),
    supplierName: state.supplierName.trim() || null,
    category: null,
    notes,
  };
}

/**
 * Formats a Date into local YYYY-MM-DD without UTC timezone shift.
 */
export function toLocalYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export { formatCurrency };
