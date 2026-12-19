import {
  CustomWorkPreset,
  LaborShiftDraft,
  LumpSumEntriesMap,
  WORKER_ROLES,
  buildCustomWorkEntriesFromDraft,
  buildLaborPayload,
} from '@/lib/laborShifts';
import { normalizeNumericInput, normalizeStringRecord } from '@/lib/formDirtyState';

export function parseWholeInt(val: string | undefined): number {
  const n = parseInt((val || '').replace(/[^0-9]/g, ''), 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function buildAttendanceSnapshot(
  counts: Record<string, string>,
  rates: Record<string, string>,
  shiftCounts: LaborShiftDraft,
  lumpSumEntries: LumpSumEntriesMap,
  cwPresets: readonly CustomWorkPreset[],
  cwCounts: Record<string, string>,
  cwRates: Record<string, string>,
  cwExtras: LaborShiftDraft,
): string {
  try {
    const customEntries = buildCustomWorkEntriesFromDraft(cwPresets, cwCounts, cwRates, cwExtras);
    return JSON.stringify(buildLaborPayload(counts, rates, shiftCounts, lumpSumEntries, customEntries));
  } catch {
    return JSON.stringify({
      c: normalizeStringRecord(counts, normalizeNumericInput),
      r: normalizeStringRecord(rates, normalizeNumericInput),
      sc: shiftCounts,
      ls: lumpSumEntries,
      cwCounts: normalizeStringRecord(cwCounts, normalizeNumericInput),
      cwRates: normalizeStringRecord(cwRates, normalizeNumericInput),
      cwExtras,
    });
  }
}

export function isAttendanceRatesValid(
  rates: Record<string, string>,
  customWorkRates: Record<string, string> = {},
): boolean {
  for (const role of WORKER_ROLES) {
    const rawRate = (rates[role.key] ?? '').trim();
    if (!rawRate || !/^\d+(\.\d+)?$/.test(rawRate)) return false;
    const numRate = Number(rawRate);
    if (!Number.isFinite(numRate) || numRate < 0) return false;
  }
  for (const rawRate of Object.values(customWorkRates)) {
    const trimmed = (rawRate ?? '').trim();
    if (!trimmed) continue;
    if (!/^\d+(\.\d+)?$/.test(trimmed)) return false;
    const numRate = Number(trimmed);
    if (!Number.isFinite(numRate) || numRate < 0) return false;
  }
  return true;
}

export function validateAttendanceForm(
  rates: Record<string, string>,
  lumpSumEntries: LumpSumEntriesMap,
): { title: string; message: string } | null {
  for (const role of WORKER_ROLES) {
    const rawRate = (rates[role.key] ?? '').trim();
    if (!rawRate || !/^\d+(\.\d+)?$/.test(rawRate)) {
      return {
        title: 'Invalid Wage Rate',
        message: `Please enter a valid wage rate for ${role.label}.`,
      };
    }
    const numRate = Number(rawRate);
    if (!Number.isFinite(numRate) || numRate < 0) {
      return {
        title: 'Invalid Wage Rate',
        message: `Wage rate for ${role.label} cannot be negative.`,
      };
    }
  }

  for (const [tradeKey, ls] of Object.entries(lumpSumEntries)) {
    if (ls?.enabled) {
      if (!Number.isFinite(ls.amount) || ls.amount < 0) {
        return {
          title: 'Invalid Fixed Amount',
          message: `Fixed amount for ${tradeKey} cannot be negative.`,
        };
      }
      if (!Number.isFinite(ls.labourDays) || ls.labourDays < 0) {
        return {
          title: 'Invalid Fixed Amount',
          message: `Labour days for ${tradeKey} cannot be negative.`,
        };
      }
    }
  }

  return null;
}
