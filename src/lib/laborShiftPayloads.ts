import { makeCustomWorkKey, normalizeCustomWorkName } from './laborCustomWork';
import { getDraftRoleTotals } from './laborShiftCalculations';
import {
  CustomWorkEntry,
  CustomWorkPreset,
  EXTRA_SHIFTS,
  ExtraRoleStorageEntry,
  ExtraShift,
  LaborRecord,
  LaborShiftDraft,
  LumpSumEntriesMap,
  safeLaborNumber,
  WORKER_ROLES,
} from './laborShiftTypes';

export function createLaborDraft(
  counts: Record<string, string>,
  rates: Record<string, string>,
  extras: LaborShiftDraft,
  lumpSumEntries?: LumpSumEntriesMap,
  customWorks?: CustomWorkEntry[]
): LaborRecord {
  const record: LaborRecord = { shift_counts: {} };
  const extraRolesJson: Record<string, ExtraRoleStorageEntry> = {};

  for (const role of WORKER_ROLES) {
    const totalWorkers = getDraftRoleTotals(counts[role.key], extras[role.key]).workers;
    const rate = safeLaborNumber(rates[role.key]);
    const values = Object.fromEntries(
      EXTRA_SHIFTS.map((shift) => [shift, safeLaborNumber(extras[role.key]?.[shift])])
    ) as Partial<Record<ExtraShift, number>>;
    const hasShiftExtras = Object.values(values).some((value) => (value ?? 0) > 0);
    if (hasShiftExtras) {
      (record.shift_counts as Record<string, unknown>)[role.key] = values;
    }

    if (role.storage === 'json') {
      if (totalWorkers > 0 || rate !== role.defaultRate || hasShiftExtras) {
        extraRolesJson[role.key] = {
          count: totalWorkers,
          rate,
          ...(hasShiftExtras ? { shifts: values } : {}),
        };
      }
    } else {
      (record as Record<string, unknown>)[role.countKey] = totalWorkers;
      (record as Record<string, unknown>)[role.rateKey] = rate;
    }
  }
  const nextLumpSumJson: Record<string, unknown> = {};
  if (Object.keys(extraRolesJson).length > 0) {
    nextLumpSumJson._extra_roles = extraRolesJson;
  }
  if (lumpSumEntries) {
    for (const [k, v] of Object.entries(lumpSumEntries)) {
      if (v && v.enabled) {
        nextLumpSumJson[k] = {
          enabled: true,
          persons: Math.max(0, Math.trunc(safeLaborNumber(v.persons))),
          shift: v.shift || '1',
          labourDays: safeLaborNumber(v.labourDays),
          amount: safeLaborNumber(v.amount),
        };
      }
    }
  }
  const activeCustomWorks = (customWorks || []).filter((cw) => safeLaborNumber(cw.count) > 0 && normalizeCustomWorkName(cw.name));
  if (activeCustomWorks.length > 0) {
    nextLumpSumJson._custom_works = activeCustomWorks.map((cw) => ({
      key: makeCustomWorkKey(cw.name),
      name: normalizeCustomWorkName(cw.name),
      count: Math.max(0, Math.trunc(safeLaborNumber(cw.count))),
      rate: safeLaborNumber(cw.rate),
      ...(cw.shifts && Object.values(cw.shifts).some((v) => safeLaborNumber(v) > 0) ? { shifts: cw.shifts } : {}),
    }));
  }
  if (Object.keys(nextLumpSumJson).length > 0) {
    record.lump_sum_entries = nextLumpSumJson as unknown as LaborRecord['lump_sum_entries'];
  } else {
    record.lump_sum_entries = {} as unknown as LaborRecord['lump_sum_entries'];
  }
  return record;
}

export function buildCustomWorkEntriesFromDraft(
  presets: readonly CustomWorkPreset[],
  counts: Record<string, string>,
  rates: Record<string, string>,
  extras: LaborShiftDraft
): CustomWorkEntry[] {
  const entries: CustomWorkEntry[] = [];
  for (const preset of presets) {
    const baseVal = counts[preset.key];
    const extraDraft = extras[preset.key];
    const values = [baseVal, ...EXTRA_SHIFTS.map((s) => extraDraft?.[s])];
    if (values.some((v) => !Number.isSafeInteger(Number(v || '0')) || Number(v || '0') < 0)) {
      throw new Error(preset.name + ': enter whole worker counts of zero or more.');
    }
    const rateRaw = rates[preset.key] ?? String(preset.defaultRate);
    const rate = Number(rateRaw || '0');
    if (!Number.isFinite(rate) || rate < 0) {
      throw new Error(preset.name + ': enter a valid rate per shift.');
    }
    const totals = getDraftRoleTotals(baseVal, extraDraft);
    if (totals.workers > 2147483647) {
      throw new Error(preset.name + ': worker count is too large.');
    }
    if (!Number.isFinite(totals.shifts * rate)) {
      throw new Error(preset.name + ': wage amount is too large.');
    }
    if (totals.workers > 0) {
      const shifts: Partial<Record<ExtraShift, number>> = {};
      for (const s of EXTRA_SHIFTS) {
        const sv = Math.trunc(safeLaborNumber(extraDraft?.[s]));
        if (sv > 0) shifts[s] = sv;
      }
      entries.push({
        key: preset.key,
        name: preset.name,
        count: totals.workers,
        rate,
        ...(Object.keys(shifts).length > 0 ? { shifts } : {}),
      });
    }
  }
  return entries;
}

export function buildLaborPayload(
  counts: Record<string, string>,
  rates: Record<string, string>,
  extras: LaborShiftDraft,
  lumpSumEntries?: LumpSumEntriesMap,
  customWorks?: CustomWorkEntry[]
): LaborRecord {
  for (const role of WORKER_ROLES) {
    const values = [counts[role.key], ...EXTRA_SHIFTS.map((shift) => extras[role.key]?.[shift])];
    if (values.some((value) => !Number.isSafeInteger(Number(value || '0')) || Number(value || '0') < 0)) {
      throw new Error(role.label + ': enter whole worker counts of zero or more.');
    }
    const rate = Number(rates[role.key] || '0');
    if (!Number.isFinite(rate) || rate < 0) throw new Error(role.label + ': enter a valid rate per shift.');
    const total = getDraftRoleTotals(counts[role.key], extras[role.key]).workers;
    if (total > 2147483647) throw new Error(role.label + ': worker count is too large.');
    if (!Number.isFinite(getDraftRoleTotals(counts[role.key], extras[role.key]).shifts * rate)) {
      throw new Error(role.label + ': wage amount is too large.');
    }
  }
  return createLaborDraft(counts, rates, extras, lumpSumEntries, customWorks);
}
