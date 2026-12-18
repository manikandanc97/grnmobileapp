import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import isoWeek from 'dayjs/plugin/isoWeek';
import relativeTime from 'dayjs/plugin/relativeTime';

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(isoWeek);
dayjs.extend(relativeTime);

const TIMEZONE = 'Asia/Kolkata';

/**
 * Converts a dayjs instance in Asia/Kolkata into a local wall-clock Date object
 * whose local getters (.getFullYear(), .getMonth(), .getDate(), etc.) match IST.
 */
function toLocalZonedDate(d: dayjs.Dayjs): Date {
  const z = d.tz(TIMEZONE);
  return new Date(z.year(), z.month(), z.date(), z.hour(), z.minute(), z.second(), z.millisecond());
}

/**
 * Parses an ISO string with strict calendar-date prefix validation so invalid dates
 * like 2026-02-29 or 2026-02-31 are rejected instead of rolling over.
 */
function parseIsoCalendarSafe(trimmed: string): dayjs.Dayjs | null {
  const prefixMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/);
  if (prefixMatch) {
    const year = parseInt(prefixMatch[1], 10);
    const month = parseInt(prefixMatch[2], 10);
    const day = parseInt(prefixMatch[3], 10);
    if (!isValidCalendarDate(year, month, day)) return null;
  }
  const parsed = dayjs(trimmed);
  return parsed.isValid() ? parsed : null;
}

/**
 * Translates common date-fns format tokens (dd, yyyy, a) to Day.js tokens (DD, YYYY, A).
 */
function toDayjsFormat(formatStr: string): string {
  return formatStr.replace(/yyyy/g, 'YYYY').replace(/dd/g, 'DD').replace(/\ba\b/g, 'A');
}

/**
 * Strictly validates a calendar date (year, month 1-12, day 1-31) including leap years.
 */
export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
}

/**
 * Returns the current date in the target timezone as a local Date object 
 * that can be used with other date utilities.
 */
export const getToday = (): Date => {
  return toLocalZonedDate(dayjs());
};

export const getStartOfWeek = (date: Date = getToday()): Date => {
  return dayjs(date).startOf('isoWeek').toDate(); // Monday
};

export const getEndOfWeek = (date: Date = getToday()): Date => {
  return dayjs(date).endOf('isoWeek').toDate(); // Sunday
};

/**
 * Formats a Date object or ISO string to a specific string format in the target timezone.
 */
export const formatDate = (date: Date | string, formatStr: string = 'dd MMM yyyy'): string => {
  const dayjsFmt = toDayjsFormat(formatStr);
  if (typeof date === 'string') {
    const trimmed = date.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return dayjs.tz(trimmed, TIMEZONE).format(dayjsFmt);
    }
    return dayjs(trimmed).tz(TIMEZONE).format(dayjsFmt);
  }
  return dayjs(date).tz(TIMEZONE).format(dayjsFmt);
};

/**
 * Parses an ISO date string (YYYY-MM-DD or full ISO) into a timezone-safe local Date object
 * for comparison and filtering. Fully resilient against null, undefined, or malformed strings.
 */
export const parseSafeDate = (dateStr?: string | null): Date | null => {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  try {
    // If format is strictly YYYY-MM-DD, validate calendar date and treat as a local calendar date
    const exactMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (exactMatch) {
      const year = parseInt(exactMatch[1], 10);
      const month = parseInt(exactMatch[2], 10);
      const day = parseInt(exactMatch[3], 10);
      if (!isValidCalendarDate(year, month, day)) return null;
      return new Date(year, month - 1, day, 0, 0, 0, 0);
    }
    const parsed = parseIsoCalendarSafe(trimmed);
    if (parsed) {
      return toLocalZonedDate(parsed);
    }
    const d = new Date(trimmed);
    return isNaN(d.getTime()) ? null : d;
  } catch {
    return null;
  }
};

/**
 * Normalizes any date input (string YYYY-MM-DD or ISO) into a strict local DATE string 'YYYY-MM-DD'
 * in Asia/Kolkata timezone. Rejects impossible calendar dates (e.g. 2026-02-31).
 */
export const normalizeExpenseDateStr = (dateStr?: string | null): string | null => {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  // Only treat exact YYYY-MM-DD as a pure calendar date; full ISO timestamps must be converted to Asia/Kolkata
  const exactMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (exactMatch) {
    const year = parseInt(exactMatch[1], 10);
    const month = parseInt(exactMatch[2], 10);
    const day = parseInt(exactMatch[3], 10);
    if (!isValidCalendarDate(year, month, day)) return null;
    return `${exactMatch[1]}-${exactMatch[2]}-${exactMatch[3]}`;
  }
  const parsed = parseIsoCalendarSafe(trimmed);
  if (parsed) {
    return parsed.tz(TIMEZONE).format('YYYY-MM-DD');
  }
  if (/^\d{4}-\d{2}-\d{2}(?:$|T|\s)/.test(trimmed)) {
    return null;
  }
  const fallback = new Date(trimmed);
  if (!isNaN(fallback.getTime())) {
    return dayjs(fallback).tz(TIMEZONE).format('YYYY-MM-DD');
  }
  return null;
};

/**
 * Strictly parses user date input (DD/MM/YYYY, YYYY-MM-DD, or ISO timestamp) into YYYY-MM-DD
 * in Asia/Kolkata timezone, validating calendar bounds and leap years.
 */
export const parseStrictDateInput = (value?: string | null): string | null => {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  // DD/MM/YYYY, DD-MM-YYYY, or DD.MM.YYYY
  const dmyMatch = trimmed.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10);
    const year = parseInt(dmyMatch[3], 10);
    if (!isValidCalendarDate(year, month, day)) return null;
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  // YYYY/MM/DD, YYYY-MM-DD, or YYYY.MM.DD
  const ymdMatch = trimmed.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (ymdMatch) {
    const year = parseInt(ymdMatch[1], 10);
    const month = parseInt(ymdMatch[2], 10);
    const day = parseInt(ymdMatch[3], 10);
    if (!isValidCalendarDate(year, month, day)) return null;
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  // Full ISO timestamp -> convert to Asia/Kolkata calendar date
  const parsed = parseIsoCalendarSafe(trimmed);
  if (parsed) {
    return parsed.tz(TIMEZONE).format('YYYY-MM-DD');
  }

  return null;
};

/**
 * Checks if date falls in current calendar month in the app's timezone.
 * Uses: expense_date >= currentMonthStart AND expense_date < nextMonthStart
 */
export const isDateInCurrentMonth = (dateStr?: string | null): boolean => {
  const norm = normalizeExpenseDateStr(dateStr);
  if (!norm) return false;
  const today = getToday();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const currentMonthStart = `${year}-${month}-01`;
  const nextMonthDate = dayjs(today).add(1, 'month');
  const nextMonthYear = nextMonthDate.year();
  const nextMonth = String(nextMonthDate.month() + 1).padStart(2, '0');
  const nextMonthStart = `${nextMonthYear}-${nextMonth}-01`;
  return norm >= currentMonthStart && norm < nextMonthStart;
};

/**
 * Checks if date falls in previous calendar month in the app's timezone.
 * Uses: expense_date >= prevMonthStart AND expense_date < currentMonthStart
 */
export const isDateInPreviousMonth = (dateStr?: string | null): boolean => {
  const norm = normalizeExpenseDateStr(dateStr);
  if (!norm) return false;
  const today = getToday();
  const prevMonthDate = dayjs(today).subtract(1, 'month');
  const prevMonthYear = prevMonthDate.year();
  const prevMonth = String(prevMonthDate.month() + 1).padStart(2, '0');
  const prevMonthStart = `${prevMonthYear}-${prevMonth}-01`;
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const currentMonthStart = `${year}-${month}-01`;
  return norm >= prevMonthStart && norm < currentMonthStart;
};

/**
 * Checks if date falls on today's calendar date in the app's timezone (India).
 * Uses exact DATE equality (e.g. '2026-09-29').
 */
export const isDateToday = (dateStr?: string | null): boolean => {
  const norm = normalizeExpenseDateStr(dateStr);
  if (!norm) return false;
  const today = getToday();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  const todayStr = `${year}-${month}-${day}`;
  return norm === todayStr;
};

/**
 * Checks if date falls in current calendar week (Monday to Sunday).
 */
export const isDateInCurrentWeek = (dateStr?: string | null): boolean => {
  const norm = normalizeExpenseDateStr(dateStr);
  if (!norm) return false;
  const today = getToday();
  const startWeek = getStartOfWeek(today);
  const endWeek = getEndOfWeek(today);
  const startStr = formatLocalDateStr(startWeek);
  const nextDay = new Date(endWeek.getFullYear(), endWeek.getMonth(), endWeek.getDate() + 1);
  const exclusiveEndStr = formatLocalDateStr(nextDay);
  return norm >= startStr && norm < exclusiveEndStr;
};

/**
 * Checks if date falls in custom range with exclusive end-date logic.
 * Query: >= startDate AND < (endDate + 1 day).
 * Example: 01/09/2026 -> 29/09/2026 is evaluated as:
 * expense_date >= '2026-09-01' AND expense_date < '2026-09-30'
 */
export const isDateInCustomRange = (
  dateStr?: string | null,
  startDate?: Date,
  endDate?: Date
): boolean => {
  const norm = normalizeExpenseDateStr(dateStr);
  if (!norm || !startDate || !endDate) return false;
  const startStr = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}-${String(startDate.getDate()).padStart(2, '0')}`;
  const nextDay = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate() + 1);
  const exclusiveEndStr = `${nextDay.getFullYear()}-${String(nextDay.getMonth() + 1).padStart(2, '0')}-${String(nextDay.getDate()).padStart(2, '0')}`;
  return norm >= startStr && norm < exclusiveEndStr;
};

/**
 * Formats a Date object as local YYYY-MM-DD.
 */
export const formatLocalDateStr = (d: Date): string => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * Returns today's business date as YYYY-MM-DD in Asia/Kolkata timezone.
 */
export const getTodayLocalDateStr = (): string => dayjs().tz(TIMEZONE).format('YYYY-MM-DD');

/**
 * Returns yesterday's business date as YYYY-MM-DD in Asia/Kolkata timezone.
 */
export const getYesterdayLocalDateStr = (): string =>
  dayjs().tz(TIMEZONE).subtract(1, 'day').format('YYYY-MM-DD');

/**
 * Formats an ISO timestamp as a human-readable relative time string (e.g. "2 hours ago").
 */
export const formatRelativeTime = (isoString?: string | null): string => {
  if (!isoString) return 'Recent';
  try {
    const parsed = dayjs(isoString);
    if (!parsed.isValid()) return 'Recent';
    return parsed.fromNow();
  } catch {
    return 'Recent';
  }
};

const humanDateFormatter = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const displayDateFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

/**
 * Formats a YYYY-MM-DD string as human-readable e.g. "03 Dec 2026".
 */
export const formatDateHuman = (dateStr: string): string => {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return humanDateFormatter.format(new Date(y, m - 1, d));
};

/**
 * Formats a YYYY-MM-DD string with Today / Yesterday prefix when applicable.
 */
export const formatDateDisplay = (dateStr: string): string => {
  if (dateStr === getTodayLocalDateStr()) return `Today • ${formatDateHuman(dateStr)}`;
  if (dateStr === getYesterdayLocalDateStr()) return `Yesterday • ${formatDateHuman(dateStr)}`;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return displayDateFormatter.format(new Date(y, m - 1, d));
};
