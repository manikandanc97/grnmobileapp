export {
  resolveWorkGroupDisplayName,
  formatWorkGroupListDisplay,
} from '@/lib/laborShifts';

export type {
  TradeFilter,
  WeekDayInfo,
  SalaryWeekConfig,
  WorkGroupSummaryItem,
  DailyWageBreakdownItem,
  AdvanceDeductionItem,
  WorkGroupDeductionSummary,
  AdvanceDeductionSummary,
  DailyCategoryBreakdownItem,
  MonthWeekOption,
} from './weeklySalaryTypes';

export {
  WEEKDAYS,
  WEEKDAY_FULL_NAMES,
  getPresetWeekConfig,
  validateSalaryWeekConfig,
  getWeekDayCount,
  formatWeekPresetLabel,
  getWeekStartForDate,
  getMondayOfWeek,
  shiftWeekStart,
  formatShortDate,
  buildWeekDatesForSetting,
  buildWeekDates,
  formatMonthYearLabel,
  formatDayDateLabel,
  formatCompactWeekRangeLabel,
  formatSalaryPeriodLabel,
  getWeeksForMonth,
  findCurrentWeekInMonthSystem,
} from './weeklySalaryCalendar';

export {
  getDailyCategoryBreakdowns,
  computeMasonryWeeklySummary,
  computePaintingWeeklySummary,
  computeOtherTradesWeeklySummary,
  computeCustomWorksWeeklySummary,
  computeWeeklyWorkBreakdown,
} from './weeklySalaryWorkGroups';

export {
  matchAdvanceWorkGroup,
  getSettledAdvanceDeductionsMap,
  computeWeeklyAdvanceDeductions,
  findMatchingSettlement,
  isDateLockedBySettlement,
  isSiteSalarySettingConfigured,
} from './weeklySalaryAdvances';

export type {
  WeeklySalaryButtonStatus,
  WeeklySalaryButtonState,
  WorkGroupOutcomeStatus,
  WorkGroupCardDisplayState,
  WeeklySummaryRowItem,
} from './weeklySalaryDisplay';

export {
  getWeeklySalaryButtonState,
  getWorkGroupCardDisplayState,
  getWeeklySummaryDisplayRows,
} from './weeklySalaryDisplay';

export type { WeeklySalaryReportDayExportRow } from './weeklySalaryExport';

export {
  buildWeeklySalaryPdfHtml,
  buildWeeklySalaryCsvRows,
  buildWeeklySalaryReportPdfHtml,
  buildWeeklySalaryReportCsvRows,
} from './weeklySalaryExport';
