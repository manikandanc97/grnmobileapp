export type WeeklySalaryButtonStatus =
  | 'paying'
  | 'pay_salary'
  | 'salary_paid'
  | 'no_salary_due';

export interface WeeklySalaryButtonState {
  status: WeeklySalaryButtonStatus;
  label: string;
  disabled: boolean;
  loading: boolean;
}

/**
 * Derives the combined Weekly Salary action button state from recorded payments
 * and remaining salary calculations rather than transient local UI state.
 */
export function getWeeklySalaryButtonState(params: {
  grossWages: number;
  advancesDeducted: number;
  previouslyPaid: number;
  payableTotal: number;
  hasEligibleWorkGroups: boolean;
  paying: boolean;
}): WeeklySalaryButtonState {
  const { previouslyPaid, payableTotal, hasEligibleWorkGroups, paying } = params;

  if (paying) {
    return {
      status: 'paying',
      label: 'Pay Salary',
      disabled: true,
      loading: true,
    };
  }

  if (hasEligibleWorkGroups && payableTotal > 0) {
    return {
      status: 'pay_salary',
      label: 'Pay Salary',
      disabled: false,
      loading: false,
    };
  }

  if (previouslyPaid > 0 && payableTotal <= 0) {
    return {
      status: 'salary_paid',
      label: 'Salary Paid',
      disabled: true,
      loading: false,
    };
  }

  return {
    status: 'no_salary_due',
    label: 'No Salary Due',
    disabled: true,
    loading: false,
  };
}

export type WorkGroupOutcomeStatus =
  | 'unpaid'
  | 'partially_paid'
  | 'fully_paid'
  | 'covered_by_advances';

export interface WorkGroupCardDisplayState {
  status: WorkGroupOutcomeStatus;
  showAdvanceDeducted: boolean;
  outcomeLabel: 'Salary to Pay' | 'Salary Paid' | 'No Salary Due';
  outcomeAmount: number | null;
  showPartialPaidRow: boolean;
  showRemainingAdvanceRow: boolean;
}

/**
 * Derives the display rules for an individual Work-Group card so paid,
 * partially paid, advance-covered, and unpaid states never duplicate amounts.
 */
export function getWorkGroupCardDisplayState(group: {
  grossWages: number;
  advancesDeducted: number;
  previouslyPaid: number;
  netSalary: number;
  excessAdvance: number;
}): WorkGroupCardDisplayState {
  const showAdvanceDeducted = group.advancesDeducted > 0;
  const showRemainingAdvanceRow = group.excessAdvance > 0;

  if (group.previouslyPaid > 0 && group.netSalary <= 0) {
    return {
      status: 'fully_paid',
      showAdvanceDeducted,
      outcomeLabel: 'Salary Paid',
      outcomeAmount: group.previouslyPaid,
      showPartialPaidRow: false,
      showRemainingAdvanceRow,
    };
  }

  if (group.previouslyPaid > 0 && group.netSalary > 0) {
    return {
      status: 'partially_paid',
      showAdvanceDeducted,
      outcomeLabel: 'Salary to Pay',
      outcomeAmount: group.netSalary,
      showPartialPaidRow: true,
      showRemainingAdvanceRow,
    };
  }

  if (group.netSalary <= 0) {
    return {
      status: 'covered_by_advances',
      showAdvanceDeducted,
      outcomeLabel: 'No Salary Due',
      outcomeAmount: null,
      showPartialPaidRow: false,
      showRemainingAdvanceRow,
    };
  }

  return {
    status: 'unpaid',
    showAdvanceDeducted,
    outcomeLabel: 'Salary to Pay',
    outcomeAmount: group.netSalary,
    showPartialPaidRow: false,
    showRemainingAdvanceRow,
  };
}

export interface WeeklySummaryRowItem {
  key: 'total_wages' | 'advance_deducted' | 'salary_paid' | 'remaining_advance' | 'salary_to_pay';
  label: string;
  amount: number;
  tone: 'default' | 'error' | 'success' | 'warning' | 'primary';
  isNegative?: boolean;
}

/**
 * Builds the vertically aligned Weekly Salary Summary rows, omitting
 * zero-value optional rows and avoiding repeated amounts.
 */
export function getWeeklySummaryDisplayRows(summary: {
  grossWages: number;
  advancesDeducted: number;
  previouslyPaid: number;
  excessAdvance: number;
  netSalary: number;
}): WeeklySummaryRowItem[] {
  const rows: WeeklySummaryRowItem[] = [
    {
      key: 'total_wages',
      label: 'Total Wages',
      amount: summary.grossWages,
      tone: 'default',
    },
  ];

  if (summary.advancesDeducted > 0) {
    rows.push({
      key: 'advance_deducted',
      label: 'Advance Deducted',
      amount: summary.advancesDeducted,
      tone: 'error',
      isNegative: true,
    });
  }

  if (summary.previouslyPaid > 0) {
    rows.push({
      key: 'salary_paid',
      label: 'Salary Paid',
      amount: summary.previouslyPaid,
      tone: 'success',
    });
  }

  if (summary.excessAdvance > 0) {
    rows.push({
      key: 'remaining_advance',
      label: 'Advance for Next Week',
      amount: summary.excessAdvance,
      tone: 'warning',
    });
  }

  if (summary.netSalary > 0) {
    rows.push({
      key: 'salary_to_pay',
      label: 'Salary to Pay',
      amount: summary.netSalary,
      tone: 'primary',
    });
  }

  return rows;
}
