import type { ExpenseEntryKind, ExpenseEntryMode } from '@/types/database';
import { formatCurrency, roundCurrency, toPaise } from '@/lib/finance';
import {
  SITE_ACCOUNT_ENTRY_KINDS,
  SITE_ACCOUNT_ENTRY_MODES,
  SiteAccountEntryInput,
  SiteAccountEntryValidationResult,
} from './siteAccountsTypes';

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
