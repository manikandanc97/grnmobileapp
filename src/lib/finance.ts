/**
 * Financial utilities for the GRN app.
 * Uses integer-paise arithmetic to avoid IEEE-754 floating-point drift.
 */

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/**
 * Converts a finite rupee amount to integer paise. Non-finite or nullish values become 0.
 */
export const toPaise = (amount: number | string | null | undefined): number => {
  if (amount === null || amount === undefined || amount === '') return 0;
  const num = typeof amount === 'number' ? amount : Number(amount);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
};

/**
 * Converts integer paise back to a 2-decimal rupee number.
 */
export const fromPaise = (paise: number): number => {
  if (!Number.isFinite(paise)) return 0;
  return Math.round(paise) / 100;
};

/**
 * Rounds a finite rupee amount to 2 decimal places (paise precision).
 */
export const roundCurrency = (amount: number | null | undefined): number => {
  if (amount === null || amount === undefined) return 0;
  if (!Number.isFinite(amount)) return 0;
  return fromPaise(toPaise(amount));
};

/**
 * Sums an array of rupee amounts using integer paise to prevent floating-point drift.
 */
export const sumCurrency = (amounts: readonly (number | string | null | undefined)[]): number => {
  let totalPaise = 0;
  for (const amt of amounts) {
    totalPaise += toPaise(amt);
  }
  return fromPaise(totalPaise);
};

/**
 * Subtracts b from a using integer paise (preserves legitimate negative balances).
 */
export const subtractCurrency = (a: number, b: number): number => fromPaise(toPaise(a) - toPaise(b));

/**
 * Formats a given amount into Indian Rupee format (e.g., ₹1,25,000)
 */
export const formatCurrency = (amount: number | null | undefined): string => {
  if (amount == null || !Number.isFinite(amount)) return '₹0';
  return inrFormatter.format(roundCurrency(amount));
};

const compactDecimalFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/**
 * Formats an INR amount in compact Indian notation for summary cards:
 * - Below ₹1 lakh: exact format (e.g., ₹85,000)
 * - ₹1 lakh to below ₹1 crore: ₹1.25 L
 * - ₹1 crore and above: ₹3.46 Cr
 * Uses up to 2 decimal places, strips trailing zeros, and handles rounding boundaries.
 */
export const formatCompactCurrency = (amount: number | null | undefined): string => {
  if (amount == null || !Number.isFinite(amount)) return '₹0';
  const rounded = roundCurrency(amount);
  if (rounded === 0) return '₹0';

  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);

  if (abs < 100_000) {
    return `${sign}${inrFormatter.format(abs)}`;
  }

  const roundedLakhs = Math.round((abs / 100_000) * 100) / 100;
  if (abs >= 10_000_000 || roundedLakhs >= 100) {
    const roundedCrores = Math.round((abs / 10_000_000) * 100) / 100;
    return `${sign}₹${compactDecimalFormatter.format(roundedCrores)} Cr`;
  }

  return `${sign}₹${compactDecimalFormatter.format(roundedLakhs)} L`;
};

/**
 * Strips Indian grouping commas and whitespace from a formatted numeric input string.
 */
export const stripIndianNumberFormatting = (value: string): string =>
  value.replace(/[,\s]/g, '').trim();

/**
 * Formats a raw numeric input string with Indian number grouping (e.g., 5000000 -> 50,00,000)
 * while preserving an optional decimal point and up to 2 decimal places during typing.
 */
export const formatIndianNumberInput = (raw: string): string => {
  const sanitized = raw.replace(/[^0-9.]/g, '');
  if (!sanitized) return '';

  const dotIndex = sanitized.indexOf('.');
  const hasDecimal = dotIndex !== -1;
  const rawInt = hasDecimal ? sanitized.slice(0, dotIndex) : sanitized;
  const rawDec = hasDecimal ? sanitized.slice(dotIndex + 1).replace(/\./g, '').slice(0, 2) : '';

  let normalizedInt = rawInt.replace(/^0+(?=\d)/, '');
  if (!normalizedInt && hasDecimal) {
    normalizedInt = '0';
  }

  let formattedInt = normalizedInt;
  if (normalizedInt.length > 3) {
    const lastThree = normalizedInt.slice(-3);
    const rest = normalizedInt.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    formattedInt = `${rest},${lastThree}`;
  }

  return hasDecimal ? `${formattedInt}.${rawDec}` : formattedInt;
};

export type FinancialSemanticKind =
  | 'budget'
  | 'received'
  | 'expense'
  | 'balance'
  | 'remaining_advance';

/**
 * Resolves the centralized semantic text color class for financial summaries
 * and balances (zero amounts always render in neutral foreground color).
 */
export function getFinancialToneClass(
  kind: FinancialSemanticKind,
  amount: number | null | undefined,
): string {
  const val = amount != null && Number.isFinite(amount) ? roundCurrency(amount) : 0;
  if (kind === 'budget') return 'text-heading';
  if (val === 0) return 'text-foreground';
  if (kind === 'received') return val > 0 ? 'text-success' : 'text-error';
  if (kind === 'expense') return val > 0 ? 'text-error' : 'text-foreground';
  if (kind === 'remaining_advance') return val > 0 ? 'text-warning' : 'text-foreground';
  return val > 0 ? 'text-primary' : 'text-error';
}

export interface BudgetSummary {
  totalBudget: number;
  totalSpent: number;
  remainingBudget: number;
  usagePercent: number;
  materialCost: number;
  laborCost: number;
  expenseCost: number;
  status: 'Normal' | 'Near Limit' | 'Exceeded';
}

/**
 * Calculates the overall budget summary for a site given its financial records.
 */
export const calculateBudgetSummary = (
  totalBudget: number | null,
  materialCost: number,
  laborCost: number,
  expenseCost: number
): BudgetSummary => {
  const budget = totalBudget !== null && totalBudget !== undefined && Number.isFinite(Number(totalBudget))
    ? roundCurrency(Number(totalBudget))
    : 0;
  const mat = roundCurrency(materialCost);
  const lab = roundCurrency(laborCost);
  const exp = roundCurrency(expenseCost);
  const totalSpent = sumCurrency([mat, lab, exp]);
  const remainingBudget = subtractCurrency(budget, totalSpent);

  let usagePercent = 0;
  if (budget > 0) {
    usagePercent = (totalSpent / budget) * 100;
  }

  let status: BudgetSummary['status'] = 'Normal';
  if (usagePercent >= 100) {
    status = 'Exceeded';
  } else if (usagePercent >= 80) {
    status = 'Near Limit';
  }

  return {
    totalBudget: budget,
    totalSpent,
    remainingBudget,
    usagePercent,
    materialCost: mat,
    laborCost: lab,
    expenseCost: exp,
    status
  };
};

/**
 * Safely calculates material cost. Rejects negative and non-finite inputs to 0.
 */
export const calculateMaterialCost = (quantity: number, unitPrice: number): number => {
  const q = Number.isFinite(quantity) && quantity >= 0 ? quantity : 0;
  const p = Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0;
  return roundCurrency(q * p);
};

/**
 * Resolves a material record's total cost without truthiness fallbacks.
 * Explicit finite 0 is preserved; only null/undefined/empty/non-finite falls back to quantity * unitPrice.
 */
export const resolveMaterialTotalCost = (
  totalCost: number | string | null | undefined,
  quantity: number | string | null | undefined,
  unitPrice: number | string | null | undefined
): number => {
  if (totalCost !== null && totalCost !== undefined && totalCost !== '') {
    const parsed = Number(totalCost);
    if (Number.isFinite(parsed)) {
      return roundCurrency(parsed);
    }
  }
  const q = quantity !== null && quantity !== undefined && quantity !== '' ? Number(quantity) : 0;
  const p = unitPrice !== null && unitPrice !== undefined && unitPrice !== '' ? Number(unitPrice) : 0;
  return calculateMaterialCost(q, p);
};
