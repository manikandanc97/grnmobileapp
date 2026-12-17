import {
  type SiteAccountEntryInput,
  validateSiteAccountEntryInput,
} from '@/lib/siteAccounts';
import {
  parsePositiveDecimal,
  toLocalYmd,
  formatCurrency,
} from '@/lib/quickExpenseForm';
import { roundCurrency } from '@/lib/finance';

export type SitePaymentKind = 'payment_in' | 'payment_out';

export interface SitePaymentFormState {
  siteId: string;
  entryKind: SitePaymentKind;
  date: string; // YYYY-MM-DD
  description: string;
  amount: string;
  partyName: string;
  notes: string;
}

export interface SitePaymentValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  computedAmount: number | null;
}

/**
 * Resolves a route parameter or raw value to a valid SitePaymentKind.
 * Defaults to 'payment_in' when unspecified or unrecognized.
 */
export function resolveSitePaymentKind(raw?: string | null): SitePaymentKind {
  return raw === 'payment_out' ? 'payment_out' : 'payment_in';
}

/**
 * Checks whether an entry_kind string is a site payment movement ('payment_in' | 'payment_out').
 */
export function isSitePaymentEntryKind(kind?: string | null): kind is SitePaymentKind {
  return kind === 'payment_in' || kind === 'payment_out';
}

/**
 * Validates Site Payment form state and returns field-level errors.
 */
export function validateSitePaymentForm(
  state: SitePaymentFormState,
): SitePaymentValidationResult {
  const errors: Record<string, string> = {};

  if (!state.siteId.trim()) {
    errors.site = 'Site is required.';
  }

  if (!isSitePaymentEntryKind(state.entryKind)) {
    errors.entryKind = 'Invalid payment type.';
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(state.date.trim())) {
    errors.date = 'Valid date is required.';
  }

  if (!state.description.trim()) {
    errors.description = 'Description is required.';
  }

  const parsedAmount = parsePositiveDecimal(state.amount);
  let computedAmount: number | null = null;
  if (parsedAmount === null) {
    errors.amount = 'Enter a valid amount greater than 0.';
  } else {
    computedAmount = roundCurrency(parsedAmount);
  }

  if (Object.keys(errors).length === 0 && computedAmount !== null) {
    const payload = buildSitePaymentInput(state, computedAmount);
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
 * Builds the SiteAccountEntryInput payload for createSiteAccountEntry / updateSiteAccountEntry,
 * preserving entryKind ('payment_in' | 'payment_out') and lump_sum mode.
 */
export function buildSitePaymentInput(
  state: SitePaymentFormState,
  resolvedAmount?: number,
): SiteAccountEntryInput {
  const parsed = resolvedAmount ?? parsePositiveDecimal(state.amount) ?? 0;

  return {
    siteId: state.siteId.trim(),
    date: state.date.trim(),
    description: state.description.trim(),
    entryKind: state.entryKind,
    entryMode: 'lump_sum',
    quantity: null,
    unit: null,
    rate: null,
    amount: roundCurrency(parsed),
    supplierName: state.partyName.trim() || null,
    category: null,
    notes: state.notes.trim() || null,
  };
}

export { toLocalYmd, formatCurrency };
