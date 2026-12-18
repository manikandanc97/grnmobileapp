import type { SalaryWeekPreset } from '@/types/database';
import { formatLocalDateStr } from '@/lib/dateUtils';
import type {
  MonthWeekOption,
  SalaryWeekConfig,
  WeekDayInfo,
} from './weeklySalaryTypes';

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAY_FULL_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export function getPresetWeekConfig(preset: SalaryWeekPreset, customStart = 1, customEnd = 6): SalaryWeekConfig {
  if (preset === 'sunday_saturday') {
    return { weekPreset: 'sunday_saturday', startWeekday: 0, endWeekday: 6 };
  }
  if (preset === 'monday_saturday') {
    return { weekPreset: 'monday_saturday', startWeekday: 1, endWeekday: 6 };
  }
  if (preset === 'date_based') {
    return { weekPreset: 'date_based', startWeekday: 0, endWeekday: 6 };
  }
  const start = Math.trunc(Number(customStart));
  const end = Math.trunc(Number(customEnd));
  return {
    weekPreset: 'custom',
    startWeekday: Number.isInteger(start) && start >= 0 && start <= 6 ? start : 1,
    endWeekday: Number.isInteger(end) && end >= 0 && end <= 6 ? end : 6,
  };
}

export function validateSalaryWeekConfig(config: SalaryWeekConfig): string | null {
  if (!['sunday_saturday', 'monday_saturday', 'date_based', 'custom'].includes(config.weekPreset)) {
    return 'Select a valid weekly salary cycle.';
  }
  if (config.weekPreset === 'date_based') {
    return null;
  }
  if (!Number.isInteger(config.startWeekday) || config.startWeekday < 0 || config.startWeekday > 6) {
    return 'Start weekday must be between Sunday and Saturday.';
  }
  if (!Number.isInteger(config.endWeekday) || config.endWeekday < 0 || config.endWeekday > 6) {
    return 'End weekday must be between Sunday and Saturday.';
  }
  if (config.weekPreset === 'sunday_saturday' && (config.startWeekday !== 0 || config.endWeekday !== 6)) {
    return 'Sunday–Saturday preset must run from Sunday to Saturday.';
  }
  if (config.weekPreset === 'monday_saturday' && (config.startWeekday !== 1 || config.endWeekday !== 6)) {
    return 'Monday–Saturday preset must run from Monday to Saturday.';
  }
  return null;
}

export function getWeekDayCount(startWeekday: number, endWeekday: number): number {
  return ((endWeekday - startWeekday + 7) % 7) + 1;
}

export function formatWeekPresetLabel(
  setting: Pick<SalaryWeekConfig, 'weekPreset' | 'startWeekday' | 'endWeekday'>
): string {
  const days = getWeekDayCount(setting.startWeekday, setting.endWeekday);
  if (setting.weekPreset === 'sunday_saturday') {
    return 'Sunday – Saturday (7 days)';
  }
  if (setting.weekPreset === 'monday_saturday') {
    return 'Monday – Saturday (6 days)';
  }
  if (setting.weekPreset === 'date_based') {
    return 'Date-based weeks (1–7, 8–14, 15–21, 22–28, 29–end)';
  }
  return `Custom: ${WEEKDAYS[setting.startWeekday]} – ${WEEKDAYS[setting.endWeekday]} (${days} day${days === 1 ? '' : 's'})`;
}

export function getWeekStartForDate(d: Date, startWeekday: number): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay();
  const diff = (day - startWeekday + 7) % 7;
  copy.setDate(copy.getDate() - diff);
  return copy;
}

export function getMondayOfWeek(d: Date): Date {
  return getWeekStartForDate(d, 1);
}

export function shiftWeekStart(weekStart: Date, deltaWeeks: number): Date {
  return new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + deltaWeeks * 7);
}

export function formatShortDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function buildWeekDatesForSetting(
  weekStart: Date,
  startWeekday: number,
  endWeekday: number
): WeekDayInfo[] {
  const count = getWeekDayCount(startWeekday, endWeekday);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i);
    const ymd = formatLocalDateStr(d);
    return {
      ymd,
      dayIndex: d.getDay(),
      dayName: WEEKDAYS[d.getDay()],
      displayDate: formatShortDate(ymd),
    };
  });
}

export function buildWeekDates(weekStart: Date): WeekDayInfo[] {
  return buildWeekDatesForSetting(weekStart, weekStart.getDay(), (weekStart.getDay() + 6) % 7);
}

const MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function formatMonthYearLabel(year: number, monthIndex: number): string {
  return `${MONTH_FULL_NAMES[monthIndex] || ''} ${year}`.trim();
}

export function formatDayDateLabel(ymd: string): string {
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return ymd;
  const [, m, d] = parts;
  return `${String(d).padStart(2, '0')} ${MONTH_SHORT_NAMES[m - 1] || ''}`.trim();
}

/**
 * Formats a compact week date range label such as "13–19 Dec" or "28 Nov–04 Dec".
 */
export function formatCompactWeekRangeLabel(weekStart: string, weekEnd: string): string {
  const sParts = weekStart.split('-').map(Number);
  const eParts = weekEnd.split('-').map(Number);
  if (
    sParts.length !== 3 ||
    eParts.length !== 3 ||
    sParts.some((n) => !Number.isFinite(n)) ||
    eParts.some((n) => !Number.isFinite(n))
  ) {
    return `${weekStart}–${weekEnd}`;
  }
  const [sy, sm, sd] = sParts;
  const [ey, em, ed] = eParts;
  const sMon = MONTH_SHORT_NAMES[sm - 1] || '';
  const eMon = MONTH_SHORT_NAMES[em - 1] || '';
  if (sy === ey && sm === em) {
    return `${String(sd).padStart(2, '0')}–${String(ed).padStart(2, '0')} ${eMon}`.trim();
  }
  return `${String(sd).padStart(2, '0')} ${sMon}–${String(ed).padStart(2, '0')} ${eMon}`.trim();
}

/**
 * Formats a full human-readable salary period label such as
 * "6 – 12 Dec 2026", "28 Nov – 4 Dec 2026", or "28 Dec 2026 – 3 Jan 2027".
 */
export function formatSalaryPeriodLabel(weekStart: string, weekEnd: string): string {
  const sParts = weekStart.split('-').map(Number);
  const eParts = weekEnd.split('-').map(Number);
  if (
    sParts.length !== 3 ||
    eParts.length !== 3 ||
    sParts.some((n) => !Number.isFinite(n)) ||
    eParts.some((n) => !Number.isFinite(n))
  ) {
    return `${weekStart} – ${weekEnd}`;
  }
  const [sy, sm, sd] = sParts;
  const [ey, em, ed] = eParts;
  const sMon = MONTH_SHORT_NAMES[sm - 1] || '';
  const eMon = MONTH_SHORT_NAMES[em - 1] || '';
  if (sy === ey && sm === em) {
    return `${sd} – ${ed} ${eMon} ${ey}`.trim();
  }
  if (sy === ey) {
    return `${sd} ${sMon} – ${ed} ${eMon} ${ey}`.trim();
  }
  return `${sd} ${sMon} ${sy} – ${ed} ${eMon} ${ey}`.trim();
}

export function getWeeksForMonth(
  year: number,
  monthIndex: number,
  config: Pick<SalaryWeekConfig, 'weekPreset' | 'startWeekday' | 'endWeekday'>
): MonthWeekOption[] {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

  if (config.weekPreset === 'date_based') {
    const ranges: [number, number][] = [
      [1, 7],
      [8, 14],
      [15, 21],
      [22, 28],
    ];
    if (daysInMonth >= 29) {
      ranges.push([29, daysInMonth]);
    }
    return ranges.map(([startDay, endDay], idx) => {
      const dates: WeekDayInfo[] = [];
      for (let dayNum = startDay; dayNum <= endDay; dayNum += 1) {
        const dt = new Date(year, monthIndex, dayNum);
        const ymd = formatLocalDateStr(dt);
        dates.push({
          ymd,
          dayIndex: dt.getDay(),
          dayName: WEEKDAYS[dt.getDay()],
          displayDate: formatShortDate(ymd),
        });
      }
      return {
        weekNumber: idx + 1,
        label: `Week ${idx + 1}`,
        weekStartYmd: dates[0]?.ymd || '',
        weekEndYmd: dates[dates.length - 1]?.ymd || '',
        dates,
      };
    });
  }

  // Weekday-based cycles: all weeks whose start_weekday falls within this calendar month.
  const weeks: MonthWeekOption[] = [];
  for (let dayNum = 1; dayNum <= daysInMonth; dayNum += 1) {
    const dt = new Date(year, monthIndex, dayNum);
    if (dt.getDay() !== config.startWeekday) continue;
    const dates = buildWeekDatesForSetting(dt, config.startWeekday, config.endWeekday);
    const weekNumber = weeks.length + 1;
    weeks.push({
      weekNumber,
      label: `Week ${weekNumber}`,
      weekStartYmd: dates[0]?.ymd || '',
      weekEndYmd: dates[dates.length - 1]?.ymd || '',
      dates,
    });
  }
  return weeks;
}

export function findCurrentWeekInMonthSystem(
  referenceDate: Date,
  config: Pick<SalaryWeekConfig, 'weekPreset' | 'startWeekday' | 'endWeekday'>
): { year: number; monthIndex: number; weekNumber: number } {
  const localRef = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );

  if (config.weekPreset === 'date_based') {
    const day = localRef.getDate();
    const weekNumber = day <= 7 ? 1 : day <= 14 ? 2 : day <= 21 ? 3 : day <= 28 ? 4 : 5;
    return {
      year: localRef.getFullYear(),
      monthIndex: localRef.getMonth(),
      weekNumber,
    };
  }

  const weekStart = getWeekStartForDate(localRef, config.startWeekday);
  const year = weekStart.getFullYear();
  const monthIndex = weekStart.getMonth();
  const targetYmd = formatLocalDateStr(weekStart);
  const weeks = getWeeksForMonth(year, monthIndex, config);
  const matched = weeks.find((w) => w.weekStartYmd === targetYmd);
  return {
    year,
    monthIndex,
    weekNumber: matched?.weekNumber ?? 1,
  };
}
