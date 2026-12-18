import type { SalaryWeekPreset } from '@/types/database';
import type { TradeKey } from '@/lib/laborShifts';

export type TradeFilter = 'all' | TradeKey | `custom:${string}`;

export interface WeekDayInfo {
  ymd: string;
  dayIndex: number;
  dayName: string;
  displayDate: string;
}

export interface SalaryWeekConfig {
  weekPreset: SalaryWeekPreset;
  startWeekday: number;
  endWeekday: number;
}

export interface WorkGroupSummaryItem {
  key: string;
  label: string;
  kind: 'trade' | 'custom';
  daysWorked: number;
  persons: number;
  shifts: number;
  amount: number;
  isLumpSum: boolean;
  grossWages?: number;
  advancesDeducted?: number;
  salaryPayment?: number;
}

export interface DailyWageBreakdownItem extends WeekDayInfo {
  totalCost: number;
  totalPersons: number;
  totalShifts: number;
  workSummary: string;
  byWorkGroup: Record<string, number>;
}

export interface AdvanceDeductionItem {
  expenseId: string;
  date: string;
  description: string;
  vendor: string | null;
  workGroup: string;
  originalAmount: number;
  previouslyDeducted: number;
  availableAmount: number;
  deductedAmount: number;
  remainingAfter: number;
}

export interface WorkGroupDeductionSummary {
  key: string;
  label: string;
  grossWages: number;
  advancesDeducted: number;
  previouslyPaid: number;
  netSalary: number;
  excessAdvance: number;
  deductions: AdvanceDeductionItem[];
  newAdvancesDeducted: number;
  newDeductions: AdvanceDeductionItem[];
}

export interface AdvanceDeductionSummary {
  grossWages: number;
  advancesDeducted: number;
  previouslyPaid: number;
  netSalary: number;
  excessAdvance: number;
  deductions: AdvanceDeductionItem[];
  newDeductions: AdvanceDeductionItem[];
  availableAdvances: AdvanceDeductionItem[];
  byWorkGroup: Record<string, WorkGroupDeductionSummary>;
}

export interface DailyCategoryBreakdownItem {
  key: string;
  workGroupKey: string;
  label: string;
  count: number;
  rate: number;
  shifts: number;
  wages: number;
  isLumpSum: boolean;
  isCustom: boolean;
}

export interface MonthWeekOption {
  weekNumber: number;
  label: string;
  weekStartYmd: string;
  weekEndYmd: string;
  dates: WeekDayInfo[];
}
