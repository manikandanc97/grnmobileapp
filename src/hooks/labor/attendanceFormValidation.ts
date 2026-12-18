import {
  CustomWorkPreset,
  LaborShiftDraft,
  LumpSumEntriesMap,
  WORKER_ROLES,
  buildCustomWorkEntriesFromDraft,
  buildLaborPayload,
} from '@/lib/laborShifts';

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
      c: counts,
      r: rates,
      sc: shiftCounts,
      ls: lumpSumEntries,
      cwCounts,
      cwRates,
      cwExtras,
    });
  }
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
          title: 'Invalid Lump Sum',
          message: `Lump sum amount for ${tradeKey} cannot be negative.`,
        };
      }
      if (!Number.isFinite(ls.labourDays) || ls.labourDays < 0) {
        return {
          title: 'Invalid Lump Sum',
          message: `Labour days for ${tradeKey} cannot be negative.`,
        };
      }
    }
  }

  return null;
}
