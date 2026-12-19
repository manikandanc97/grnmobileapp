import { getCustomWorkShifts, readCustomWorkEntries } from './laborCustomWork';
import {
  ALL_LABOR_TRADES,
  CustomWorkPreset,
  EXTRA_SHIFTS,
  ExtraRoleStorageEntry,
  ExtraShift,
  ExtraShiftDraft,
  LABOR_TRADES,
  LaborRecord,
  LaborShiftDraft,
  LumpSumEntriesMap,
  safeLaborNumber,
  TradeKey,
  WORKER_ROLES,
} from './laborShiftTypes';

export function readExtraRoleEntries(
  record: LaborRecord | null | undefined
): Record<string, ExtraRoleStorageEntry> {
  const raw = record?.lump_sum_entries;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const extraRoles = (raw as Record<string, unknown>)._extra_roles;
  if (!extraRoles || typeof extraRoles !== 'object' || Array.isArray(extraRoles)) return {};

  const result: Record<string, ExtraRoleStorageEntry> = {};
  for (const [key, val] of Object.entries(extraRoles as Record<string, unknown>)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const obj = val as Record<string, unknown>;
    const shiftsRaw =
      obj.shifts && typeof obj.shifts === 'object' && !Array.isArray(obj.shifts)
        ? (obj.shifts as Record<string, unknown>)
        : {};
    const shifts: Partial<Record<ExtraShift, number>> = {};
    for (const s of EXTRA_SHIFTS) {
      const sv = Math.trunc(safeLaborNumber(shiftsRaw[s]));
      if (sv > 0) shifts[s] = sv;
    }
    result[key] = {
      count: Math.max(0, Math.trunc(safeLaborNumber(obj.count))),
      rate: safeLaborNumber(obj.rate),
      ...(Object.keys(shifts).length > 0 ? { shifts } : {}),
    };
  }
  return result;
}

export function getRecordRoleCount(record: LaborRecord | null | undefined, roleKey: string): number {
  const role = WORKER_ROLES.find((r) => r.key === roleKey);
  if (!role || !record) return 0;
  if (role.storage === 'json') {
    return safeLaborNumber(readExtraRoleEntries(record)[roleKey]?.count);
  }
  return safeLaborNumber((record as Record<string, unknown>)[role.countKey]);
}

export function getRecordRoleRawRate(record: LaborRecord | null | undefined, roleKey: string): number {
  const role = WORKER_ROLES.find((r) => r.key === roleKey);
  if (!role || !record) return 0;
  if (role.storage === 'json') {
    return safeLaborNumber(readExtraRoleEntries(record)[roleKey]?.rate);
  }
  return safeLaborNumber((record as Record<string, unknown>)[role.rateKey]);
}

export function getRecordRoleRateOrDefault(
  record: LaborRecord | null | undefined,
  roleKey: string,
  fallbackRecord?: Record<string, unknown> | null
): number {
  const role = WORKER_ROLES.find((r) => r.key === roleKey);
  if (!role) return 0;
  if (record) {
    if (role.storage === 'json') {
      const entry = readExtraRoleEntries(record)[roleKey];
      if (entry && Number.isFinite(entry.rate)) return entry.rate;
    } else {
      const raw = (record as Record<string, unknown>)[role.rateKey];
      if (raw !== undefined && raw !== null) return safeLaborNumber(raw);
    }
  }
  if (fallbackRecord) {
    if (role.storage === 'json') {
      const fromRateKey = fallbackRecord[role.rateKey];
      if (fromRateKey !== undefined && fromRateKey !== null) return safeLaborNumber(fromRateKey);
      const fromExtra = readExtraRoleEntries(fallbackRecord as LaborRecord)[roleKey];
      if (fromExtra && Number.isFinite(fromExtra.rate)) return fromExtra.rate;
    } else {
      const raw = fallbackRecord[role.rateKey];
      if (raw !== undefined && raw !== null) return safeLaborNumber(raw);
    }
  }
  return role.defaultRate;
}

export function readLumpSumEntries(record: LaborRecord | null | undefined): LumpSumEntriesMap {
  const raw = record?.lump_sum_entries;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: LumpSumEntriesMap = {};
  for (const trade of ALL_LABOR_TRADES) {
    if (!trade.supportsLumpSum) continue;
    const entry = (raw as Record<string, unknown>)[trade.key];
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const e = entry as Record<string, unknown>;
      result[trade.key] = {
        enabled: Boolean(e.enabled),
        persons: Math.max(0, Math.trunc(safeLaborNumber(e.persons))),
        shift: typeof e.shift === 'string' && e.shift.trim() ? e.shift.trim() : '1',
        labourDays: safeLaborNumber(e.labourDays),
        amount: safeLaborNumber(e.amount),
      };
    }
  }
  return result;
}

function getActiveLumpSumTradeForRole(record: LaborRecord | null | undefined, roleKey: string): TradeKey | null {
  const trade = ALL_LABOR_TRADES.find((t) => t.supportsLumpSum && t.roleKeys.includes(roleKey));
  if (!trade) return null;
  const entries = readLumpSumEntries(record);
  return entries[trade.key]?.enabled ? trade.key : null;
}

function readExtras(record: LaborRecord | null | undefined, roleKey: string): Record<ExtraShift, number> {
  const json = record?.shift_counts;
  const role = json && typeof json === 'object' && !Array.isArray(json) ? json[roleKey] : undefined;
  const jsonFallback =
    role === undefined ? readExtraRoleEntries(record)[roleKey]?.shifts : undefined;
  return Object.fromEntries(
    EXTRA_SHIFTS.map((shift) => [
      shift,
      role && typeof role === 'object' && !Array.isArray(role)
        ? safeLaborNumber(role[shift])
        : jsonFallback
          ? safeLaborNumber(jsonFallback[shift])
          : 0,
    ])
  ) as Record<ExtraShift, number>;
}

export function readLaborShiftDraft(record: LaborRecord | null | undefined) {
  const counts: Record<string, string> = {};
  const extras: LaborShiftDraft = {};
  for (const role of WORKER_ROLES) {
    const values = readExtras(record, role.key);
    const specialWorkers = EXTRA_SHIFTS.reduce((sum, shift) => sum + values[shift], 0);
    counts[role.key] = String(Math.max(0, getRecordRoleCount(record, role.key) - specialWorkers));
    extras[role.key] = Object.fromEntries(EXTRA_SHIFTS.map((shift) => [shift, String(values[shift])]));
  }
  return { counts, extras };
}

export function getDraftRoleTotals(count: string, extras: ExtraShiftDraft = {}) {
  let workers = safeLaborNumber(count);
  let shifts = workers;
  for (const shift of EXTRA_SHIFTS) {
    workers += safeLaborNumber(extras[shift]);
    shifts += safeLaborNumber(extras[shift]) * Number(shift);
  }
  return { workers, shifts };
}

export function getRecordRoleShifts(record: LaborRecord | null | undefined, roleKey: string): number {
  const role = WORKER_ROLES.find((item) => item.key === roleKey);
  if (!role) return 0;
  const extras = readExtras(record, roleKey);
  const extraWorkers = EXTRA_SHIFTS.reduce((sum, shift) => sum + extras[shift], 0);
  const fullWorkers = Math.max(0, getRecordRoleCount(record, roleKey) - extraWorkers);
  return fullWorkers + EXTRA_SHIFTS.reduce((sum, shift) => sum + extras[shift] * Number(shift), 0);
}

export function calculateRecordLaborCost(record: LaborRecord | null | undefined): number {
  if (!record) return 0;
  const lumpSums = readLumpSumEntries(record);

  let total = WORKER_ROLES.reduce((sum, role) => {
    if (getActiveLumpSumTradeForRole(record, role.key)) return sum;
    return sum + getRecordRoleShifts(record, role.key) * getRecordRoleRawRate(record, role.key);
  }, 0);

  for (const trade of ALL_LABOR_TRADES) {
    if (!trade.supportsLumpSum) continue;
    const entry = lumpSums[trade.key];
    if (entry?.enabled) {
      total += safeLaborNumber(entry.amount);
    }
  }

  for (const cw of readCustomWorkEntries(record)) {
    total += getCustomWorkShifts(cw) * safeLaborNumber(cw.rate);
  }

  return Math.round((total + Number.EPSILON) * 100) / 100;
}

export function calculateRecordLaborCount(record: LaborRecord | null | undefined): number {
  if (!record) return 0;
  const lumpSums = readLumpSumEntries(record);

  let count = WORKER_ROLES.reduce((sum, role) => {
    if (getActiveLumpSumTradeForRole(record, role.key)) return sum;
    return sum + getRecordRoleCount(record, role.key);
  }, 0);

  for (const trade of ALL_LABOR_TRADES) {
    if (!trade.supportsLumpSum) continue;
    const entry = lumpSums[trade.key];
    if (entry?.enabled) {
      count += safeLaborNumber(entry.persons);
    }
  }

  for (const cw of readCustomWorkEntries(record)) {
    count += safeLaborNumber(cw.count);
  }

  return count;
}

export function calculateRecordLaborShifts(record: LaborRecord | null | undefined): number {
  const lumpSums = readLumpSumEntries(record);
  let shifts = WORKER_ROLES.reduce((sum, role) => {
    if (getActiveLumpSumTradeForRole(record, role.key)) return sum;
    return sum + getRecordRoleShifts(record, role.key);
  }, 0);

  for (const trade of ALL_LABOR_TRADES) {
    if (!trade.supportsLumpSum) continue;
    const entry = lumpSums[trade.key];
    if (entry?.enabled) {
      shifts += safeLaborNumber(entry.labourDays) || safeLaborNumber(entry.persons);
    }
  }

  for (const cw of readCustomWorkEntries(record)) {
    shifts += getCustomWorkShifts(cw);
  }

  return shifts;
}

export function getRecordWorkSummary(record: LaborRecord | null | undefined): string {
  if (!record) return '';
  const parts: string[] = [];
  const lumpSums = readLumpSumEntries(record);

  for (const role of WORKER_ROLES) {
    if (getActiveLumpSumTradeForRole(record, role.key)) continue;
    const count = getRecordRoleCount(record, role.key);
    if (count > 0) {
      parts.push(`${role.label} ${count}`);
    }
  }

  for (const trade of ALL_LABOR_TRADES) {
    if (!trade.supportsLumpSum) continue;
    const entry = lumpSums[trade.key];
    if (entry?.enabled && safeLaborNumber(entry.persons) > 0) {
      parts.push(`${trade.label} ${safeLaborNumber(entry.persons)}`);
    }
  }

  for (const cw of readCustomWorkEntries(record)) {
    if (cw.count > 0) {
      parts.push(`${cw.name} ${cw.count}`);
    }
  }

  return parts.join(' · ');
}

export function calculateTradeCost(record: LaborRecord | null | undefined, tradeKey: TradeKey): number {
  if (!record) return 0;
  const trade = ALL_LABOR_TRADES.find((t) => t.key === tradeKey);
  if (!trade) return 0;
  const lumpSums = readLumpSumEntries(record);
  if (trade.supportsLumpSum && lumpSums[tradeKey]?.enabled) {
    return Math.round((safeLaborNumber(lumpSums[tradeKey]!.amount) + Number.EPSILON) * 100) / 100;
  }
  const total = trade.roleKeys.reduce((sum, roleKey) => {
    const role = WORKER_ROLES.find((r) => r.key === roleKey);
    if (!role) return sum;
    return sum + getRecordRoleShifts(record, role.key) * getRecordRoleRawRate(record, role.key);
  }, 0);
  return Math.round((total + Number.EPSILON) * 100) / 100;
}

export function getLaborShiftSummary(record: LaborRecord | null | undefined, roleKey: string): string {
  const draft = readLaborShiftDraft(record);
  const entries = [
    ['1', draft.counts[roleKey]],
    ...EXTRA_SHIFTS.map((shift) => [shift, draft.extras[roleKey]?.[shift]]),
  ];
  return entries
    .filter(([, count]) => Number(count) > 0)
    .map(([shift, count]) => count + ' × ' + shift + ' shift' + (shift === '1' || shift === '0.5' ? '' : 's'))
    .join(' · ');
}

export function hasExtraLaborShifts(record: LaborRecord): boolean {
  const hasRoleExtras = WORKER_ROLES.some((role) => EXTRA_SHIFTS.some((shift) => readExtras(record, role.key)[shift] > 0));
  if (hasRoleExtras) return true;
  return readCustomWorkEntries(record).some((cw) => EXTRA_SHIFTS.some((s) => safeLaborNumber(cw.shifts?.[s]) > 0));
}

export function getDraftTradeWorkerCounts(params: {
  counts: Record<string, string>;
  shiftCounts: LaborShiftDraft;
  lumpSumEntries?: LumpSumEntriesMap;
  customWorkPresets: readonly CustomWorkPreset[];
  customWorkCounts: Record<string, string>;
  customWorkShiftCounts: LaborShiftDraft;
}): Record<TradeKey | 'custom', number> {
  const {
    counts,
    shiftCounts,
    lumpSumEntries = {},
    customWorkPresets,
    customWorkCounts,
    customWorkShiftCounts,
  } = params;

  const result: Record<string, number> = {};
  for (const trade of ALL_LABOR_TRADES) {
    const ls = trade.supportsLumpSum ? lumpSumEntries[trade.key] : undefined;
    if (ls?.enabled) {
      result[trade.key] = Math.max(0, Math.trunc(safeLaborNumber(ls.persons)));
      continue;
    }
    result[trade.key] = trade.roleKeys.reduce(
      (sum, roleKey) => sum + getDraftRoleTotals(counts[roleKey] || '0', shiftCounts[roleKey]).workers,
      0,
    );
  }

  result.custom = customWorkPresets.reduce(
    (sum, preset) =>
      sum + getDraftRoleTotals(customWorkCounts[preset.key] || '0', customWorkShiftCounts[preset.key]).workers,
    0,
  );

  return result as Record<TradeKey | 'custom', number>;
}

export function getDraftShiftWorkerCountsForTrade(params: {
  tradeKey: TradeKey | 'custom';
  counts: Record<string, string>;
  shiftCounts: LaborShiftDraft;
  customWorkPresets: readonly CustomWorkPreset[];
  customWorkCounts: Record<string, string>;
  customWorkShiftCounts: LaborShiftDraft;
}): Record<'0.5' | '1' | '1.5' | '2', number> {
  const {
    tradeKey,
    counts,
    shiftCounts,
    customWorkPresets,
    customWorkCounts,
    customWorkShiftCounts,
  } = params;

  const totals: Record<'0.5' | '1' | '1.5' | '2', number> = {
    '0.5': 0,
    '1': 0,
    '1.5': 0,
    '2': 0,
  };

  if (tradeKey === 'custom') {
    for (const preset of customWorkPresets) {
      totals['1'] += safeLaborNumber(customWorkCounts[preset.key]);
      for (const shift of EXTRA_SHIFTS) {
        totals[shift] += safeLaborNumber(customWorkShiftCounts[preset.key]?.[shift]);
      }
    }
    return totals;
  }

  const trade = LABOR_TRADES.find((t) => t.key === tradeKey) ?? ALL_LABOR_TRADES.find((t) => t.key === tradeKey);
  if (!trade) return totals;

  for (const roleKey of trade.roleKeys) {
    totals['1'] += safeLaborNumber(counts[roleKey]);
    for (const shift of EXTRA_SHIFTS) {
      totals[shift] += safeLaborNumber(shiftCounts[roleKey]?.[shift]);
    }
  }
  return totals;
}
