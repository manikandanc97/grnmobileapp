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

export type SitePaymentKind = 'payment_in' | 'payment_out' | 'labour_advance';

export interface SitePaymentFormState {
  siteId: string;
  entryKind: SitePaymentKind;
  date: string; // YYYY-MM-DD
  description: string;
  amount: string;
  partyName: string;
  workGroup?: string;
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
  if (raw === 'payment_out') return 'payment_out';
  if (raw === 'labour_advance') return 'labour_advance';
  return 'payment_in';
}

/**
 * Checks whether an entry_kind string is a site payment movement ('payment_in' | 'payment_out' | 'labour_advance').
 */
export function isSitePaymentEntryKind(kind?: string | null): kind is SitePaymentKind {
  return kind === 'payment_in' || kind === 'payment_out' || kind === 'labour_advance';
}

/**
 * Extracts a [work_group:<key>] tag from notes and returns the cleaned notes text.
 */
export function extractWorkGroupFromNotes(notes?: string | null): {
  workGroup: string;
  cleanNotes: string;
} {
  const raw = String(notes ?? '');
  const match = raw.match(/\[work_group:([^\]]+)\]/i);
  const workGroup = match?.[1]?.trim().toLowerCase() || 'general';
  const cleanNotes = raw.replace(/\[work_group:[^\]]+\]\s*/gi, '').trim();
  return { workGroup, cleanNotes };
}

/**
 * Embeds a [work_group:<key>] tag in notes when recording a labour_advance for a specific trade.
 */
export function formatNotesWithWorkGroup(
  notes: string,
  entryKind: SitePaymentKind,
  workGroup?: string,
): string | null {
  const clean = notes.replace(/\[work_group:[^\]]+\]\s*/gi, '').trim();
  const wg = (workGroup ?? '').trim().toLowerCase();
  if (entryKind === 'labour_advance' && wg && wg !== 'general') {
    return clean ? `[work_group:${wg}] ${clean}` : `[work_group:${wg}]`;
  }
  return clean || null;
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
    notes: formatNotesWithWorkGroup(state.notes, state.entryKind, state.workGroup),
  };
}

export { toLocalYmd, formatCurrency };
