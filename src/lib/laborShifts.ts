import type { Database } from '@/types/database';
type SiteLaborDailyRow = Database['public']['Tables']['site_labor_daily']['Row'];

export interface WorkerRoleConfig {
  key: string;
  label: string;
  countKey: string;
  rateKey: string;
  defaultRate: number;
  isDefault: boolean;
  storage: 'column' | 'json';
}

export const WORKER_ROLES: readonly WorkerRoleConfig[] = [
  { key: 'mason', label: 'Mason', countKey: 'mason_count', rateKey: 'mason_rate', defaultRate: 1200, isDefault: true, storage: 'column' },
  { key: 'men_helper', label: 'Male Helper', countKey: 'men_helper_count', rateKey: 'men_helper_rate', defaultRate: 800, isDefault: true, storage: 'column' },
  { key: 'women_helper', label: 'Female Helper', countKey: 'women_helper_count', rateKey: 'women_helper_rate', defaultRate: 650, isDefault: true, storage: 'column' },
  { key: 'painter', label: 'Painter', countKey: 'painter_count', rateKey: 'painter_rate', defaultRate: 1000, isDefault: true, storage: 'column' },
  { key: 'painter_helper', label: 'Painting Helper', countKey: 'painter_helper_count', rateKey: 'painter_helper_rate', defaultRate: 700, isDefault: true, storage: 'json' },
  { key: 'carpenter', label: 'Carpenter', countKey: 'carpenter_count', rateKey: 'carpenter_rate', defaultRate: 1100, isDefault: false, storage: 'column' },
  { key: 'plumber', label: 'Plumber', countKey: 'plumber_count', rateKey: 'plumber_rate', defaultRate: 1000, isDefault: false, storage: 'column' },
  { key: 'electrician', label: 'Electrician', countKey: 'electrician_count', rateKey: 'electrician_rate', defaultRate: 1000, isDefault: false, storage: 'column' },
  { key: 'bar_bender', label: 'Bar Bender', countKey: 'bar_bender_count', rateKey: 'bar_bender_rate', defaultRate: 1050, isDefault: false, storage: 'column' },
  { key: 'welder', label: 'Welder', countKey: 'welder_count', rateKey: 'welder_rate', defaultRate: 1000, isDefault: false, storage: 'column' },
  { key: 'flooring', label: 'Tile / Flooring', countKey: 'flooring_count', rateKey: 'flooring_rate', defaultRate: 1150, isDefault: false, storage: 'column' },
] as const;

export const DEFAULT_WORKER_ROLES: readonly WorkerRoleConfig[] = WORKER_ROLES.filter((r) => r.isDefault);

export type TradeKey = 'masonry' | 'painting' | 'electrical' | 'plumbing' | 'carpenter' | 'others';

export interface TradeConfig {
  key: TradeKey;
  label: string;
  roleKeys: string[];
  supportsLumpSum: boolean;
}

export const LABOR_TRADES: TradeConfig[] = [
  { key: 'masonry', label: 'Masonry', roleKeys: ['mason', 'men_helper', 'women_helper'], supportsLumpSum: false },
  { key: 'painting', label: 'Painting', roleKeys: ['painter', 'painter_helper'], supportsLumpSum: false },
];

export const LEGACY_LABOR_TRADES: TradeConfig[] = [
  { key: 'electrical', label: 'Electrical', roleKeys: ['electrician'], supportsLumpSum: true },
  { key: 'plumbing', label: 'Plumbing', roleKeys: ['plumber'], supportsLumpSum: true },
  { key: 'carpenter', label: 'Carpenter', roleKeys: ['carpenter'], supportsLumpSum: true },
  { key: 'others', label: 'Others', roleKeys: ['bar_bender', 'welder', 'flooring'], supportsLumpSum: true },
];

export const ALL_LABOR_TRADES: TradeConfig[] = [...LABOR_TRADES, ...LEGACY_LABOR_TRADES];

export interface LumpSumEntry {
  enabled: boolean;
  persons: number;
  shift: string;
  labourDays: number;
  amount: number;
}

export type LumpSumEntriesMap = Partial<Record<TradeKey, LumpSumEntry>>;

export const EXTRA_SHIFTS = ['0.5', '1.5', '2'] as const;
export type ExtraShift = typeof EXTRA_SHIFTS[number];
export type ExtraShiftDraft = Partial<Record<ExtraShift, string>>;
export type LaborShiftDraft = Record<string, ExtraShiftDraft>;

export interface CustomWorkEntry {
  key: string;
  name: string;
  count: number;
  rate: number;
  shifts?: Partial<Record<ExtraShift, number>>;
}

export interface CustomWorkPreset {
  key: string;
  name: string;
  defaultRate: number;
}

type LaborRecord = Partial<SiteLaborDailyRow>;

function safeNumber(value: unknown): number {
  const result = Number(value ?? 0);
  return Number.isFinite(result) && result >= 0 ? result : 0;
}

export function normalizeCustomWorkName(raw: string): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function makeCustomWorkKey(name: string): string {
  const normalized = normalizeCustomWorkName(name).toLowerCase();
  return `custom:${normalized}`;
}

function toTitleCaseWords(text: string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Resolves any internal work-group key, enum value, or `custom:` identifier
 * into a clean human-readable display name while preserving custom casing.
 */
export function resolveWorkGroupDisplayName(raw: string | null | undefined): string {
  const trimmed = normalizeCustomWorkName(String(raw ?? ''));
  if (!trimmed) return '';

  const lower = trimmed.toLowerCase();
  if (lower === 'all' || lower === 'general') {
    return 'All Work Groups';
  }

  const matchedTrade =
    ALL_LABOR_TRADES.find((t) => t.key.toLowerCase() === lower) ??
    LEGACY_LABOR_TRADES.find((t) => t.key.toLowerCase() === lower);
  if (matchedTrade) {
    return matchedTrade.label;
  }

  if (lower.startsWith('custom:')) {
    const customName = normalizeCustomWorkName(trimmed.slice('custom:'.length));
    if (!customName) return 'Custom Work';
    const hasMixedCase = /[A-Z]/.test(customName);
    return hasMixedCase ? customName : toTitleCaseWords(customName.replace(/[_-]+/g, ' '));
  }

  if (trimmed.includes('_') && !/\s/.test(trimmed)) {
    return toTitleCaseWords(trimmed.replace(/_/g, ' '));
  }

  const hasMixedCase = /[A-Z]/.test(trimmed);
  return hasMixedCase ? trimmed : toTitleCaseWords(trimmed);
}

/**
 * Formats one or more work-group keys/labels into a readable list
 * (e.g. "Masonry & Centering" or "Masonry, Painting & Centering").
 */
export function formatWorkGroupListDisplay(
  raw: string | readonly string[] | null | undefined,
): string {
  const tokens = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : [];

  const seen = new Set<string>();
  const labels: string[] = [];
  for (const token of tokens) {
    const resolved = resolveWorkGroupDisplayName(typeof token === 'string' ? token : String(token ?? ''));
    if (!resolved) continue;
    const dedupeKey = resolved.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    labels.push(resolved);
  }

  if (labels.length === 0) return '';
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} & ${labels[1]}`;
  return `${labels.slice(0, -1).join(', ')} & ${labels[labels.length - 1]}`;
}

export function readCustomWorkEntries(record: LaborRecord | null | undefined): CustomWorkEntry[] {
  const raw = record?.lump_sum_entries;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const list = (raw as Record<string, unknown>)._custom_works;
  if (!Array.isArray(list)) return [];

  const seen = new Set<string>();
  const result: CustomWorkEntry[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const name = normalizeCustomWorkName(String(obj.name ?? ''));
    if (!name) continue;
    const key = typeof obj.key === 'string' && obj.key.startsWith('custom:')
      ? obj.key
      : makeCustomWorkKey(name);
    if (seen.has(key)) continue;
    seen.add(key);

    const shiftsRaw = obj.shifts && typeof obj.shifts === 'object' && !Array.isArray(obj.shifts)
      ? (obj.shifts as Record<string, unknown>)
      : {};
    const shifts: Partial<Record<ExtraShift, number>> = {};
    for (const s of EXTRA_SHIFTS) {
      const val = Math.trunc(safeNumber(shiftsRaw[s]));
      if (val > 0) shifts[s] = val;
    }

    const count = Math.max(0, Math.trunc(safeNumber(obj.count)));
    const rate = safeNumber(obj.rate);
    result.push({ key, name, count, rate, ...(Object.keys(shifts).length > 0 ? { shifts } : {}) });
  }
  return result;
}

export function getCustomWorkShifts(entry: CustomWorkEntry): number {
  const extraWorkers = EXTRA_SHIFTS.reduce((sum, s) => sum + safeNumber(entry.shifts?.[s]), 0);
  const fullWorkers = Math.max(0, Math.trunc(safeNumber(entry.count)) - extraWorkers);
  return fullWorkers + EXTRA_SHIFTS.reduce((sum, s) => sum + safeNumber(entry.shifts?.[s]) * Number(s), 0);
}

export function getCustomWorkShiftSummary(entry: CustomWorkEntry): string {
  const extraWorkers = EXTRA_SHIFTS.reduce((sum, s) => sum + safeNumber(entry.shifts?.[s]), 0);
  const fullWorkers = Math.max(0, Math.trunc(safeNumber(entry.count)) - extraWorkers);
  const parts: [string, number][] = [
    ['1', fullWorkers],
    ...EXTRA_SHIFTS.map((s): [string, number] => [s, safeNumber(entry.shifts?.[s])]),
  ];
  return parts
    .filter(([, count]) => count > 0)
    .map(([shift, count]) => `${count} × ${shift} shift${shift === '1' || shift === '0.5' ? '' : 's'}`)
    .join(' · ');
}

export function readCustomWorkShiftDraft(record: LaborRecord | null | undefined) {
  const entries = readCustomWorkEntries(record);
  const counts: Record<string, string> = {};
  const rates: Record<string, string> = {};
  const extras: LaborShiftDraft = {};

  for (const entry of entries) {
    const extraWorkers = EXTRA_SHIFTS.reduce((sum, s) => sum + safeNumber(entry.shifts?.[s]), 0);
    counts[entry.key] = String(Math.max(0, entry.count - extraWorkers));
    rates[entry.key] = String(entry.rate);
    extras[entry.key] = Object.fromEntries(
      EXTRA_SHIFTS.map((s) => [s, String(safeNumber(entry.shifts?.[s]))])
    );
  }
  return { entries, counts, rates, extras };
}

export function mergeCustomWorkPresets(
  ...lists: readonly (readonly CustomWorkPreset[])[]
): CustomWorkPreset[] {
  const map = new Map<string, CustomWorkPreset>();
  for (const list of lists) {
    for (const item of list) {
      const name = normalizeCustomWorkName(item.name);
      if (!name) continue;
      const key = makeCustomWorkKey(name);
      const existing = map.get(key);
      const rate = safeNumber(item.defaultRate);
      if (!existing) {
        map.set(key, { key, name, defaultRate: rate });
      } else if (rate > 0 && existing.defaultRate === 0) {
        map.set(key, { ...existing, defaultRate: rate });
      }
    }
  }
  return Array.from(map.values());
}

export interface ExtraRoleStorageEntry {
  count: number;
  rate: number;
  shifts?: Partial<Record<ExtraShift, number>>;
}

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
      const sv = Math.trunc(safeNumber(shiftsRaw[s]));
      if (sv > 0) shifts[s] = sv;
    }
    result[key] = {
      count: Math.max(0, Math.trunc(safeNumber(obj.count))),
      rate: safeNumber(obj.rate),
      ...(Object.keys(shifts).length > 0 ? { shifts } : {}),
    };
  }
  return result;
}

export function getRecordRoleCount(record: LaborRecord | null | undefined, roleKey: string): number {
  const role = WORKER_ROLES.find((r) => r.key === roleKey);
  if (!role || !record) return 0;
  if (role.storage === 'json') {
    return safeNumber(readExtraRoleEntries(record)[roleKey]?.count);
  }
  return safeNumber((record as Record<string, unknown>)[role.countKey]);
}

export function getRecordRoleRawRate(record: LaborRecord | null | undefined, roleKey: string): number {
  const role = WORKER_ROLES.find((r) => r.key === roleKey);
  if (!role || !record) return 0;
  if (role.storage === 'json') {
    return safeNumber(readExtraRoleEntries(record)[roleKey]?.rate);
  }
  return safeNumber((record as Record<string, unknown>)[role.rateKey]);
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
      if (raw !== undefined && raw !== null) return safeNumber(raw);
    }
  }
  if (fallbackRecord) {
    if (role.storage === 'json') {
      const fromRateKey = fallbackRecord[role.rateKey];
      if (fromRateKey !== undefined && fromRateKey !== null) return safeNumber(fromRateKey);
      const fromExtra = readExtraRoleEntries(fallbackRecord as LaborRecord)[roleKey];
      if (fromExtra && Number.isFinite(fromExtra.rate)) return fromExtra.rate;
    } else {
      const raw = fallbackRecord[role.rateKey];
      if (raw !== undefined && raw !== null) return safeNumber(raw);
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
        persons: Math.max(0, Math.trunc(safeNumber(e.persons))),
        shift: typeof e.shift === 'string' && e.shift.trim() ? e.shift.trim() : '1',
        labourDays: safeNumber(e.labourDays),
        amount: safeNumber(e.amount),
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
        ? safeNumber(role[shift])
        : jsonFallback
          ? safeNumber(jsonFallback[shift])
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
  let workers = safeNumber(count);
  let shifts = workers;
  for (const shift of EXTRA_SHIFTS) {
    workers += safeNumber(extras[shift]);
    shifts += safeNumber(extras[shift]) * Number(shift);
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

  // Sum wage-based roles that are NOT overridden by an active lump-sum trade
  let total = WORKER_ROLES.reduce((sum, role) => {
    if (getActiveLumpSumTradeForRole(record, role.key)) return sum;
    return sum + getRecordRoleShifts(record, role.key) * getRecordRoleRawRate(record, role.key);
  }, 0);

  // Add active lump-sum trade amounts (never double counting)
  for (const trade of ALL_LABOR_TRADES) {
    if (!trade.supportsLumpSum) continue;
    const entry = lumpSums[trade.key];
    if (entry?.enabled) {
      total += safeNumber(entry.amount);
    }
  }

  // Add custom work entries
  for (const cw of readCustomWorkEntries(record)) {
    total += getCustomWorkShifts(cw) * safeNumber(cw.rate);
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
      count += safeNumber(entry.persons);
    }
  }

  for (const cw of readCustomWorkEntries(record)) {
    count += safeNumber(cw.count);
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
      shifts += safeNumber(entry.labourDays) || safeNumber(entry.persons);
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
    if (entry?.enabled && safeNumber(entry.persons) > 0) {
      parts.push(`${trade.label} ${safeNumber(entry.persons)}`);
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
    return Math.round((safeNumber(lumpSums[tradeKey]!.amount) + Number.EPSILON) * 100) / 100;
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
    const rate = safeNumber(rates[role.key]);
    const values = Object.fromEntries(
      EXTRA_SHIFTS.map((shift) => [shift, safeNumber(extras[role.key]?.[shift])])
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
          persons: Math.max(0, Math.trunc(safeNumber(v.persons))),
          shift: v.shift || '1',
          labourDays: safeNumber(v.labourDays),
          amount: safeNumber(v.amount),
        };
      }
    }
  }
  const activeCustomWorks = (customWorks || []).filter((cw) => safeNumber(cw.count) > 0 && normalizeCustomWorkName(cw.name));
  if (activeCustomWorks.length > 0) {
    nextLumpSumJson._custom_works = activeCustomWorks.map((cw) => ({
      key: makeCustomWorkKey(cw.name),
      name: normalizeCustomWorkName(cw.name),
      count: Math.max(0, Math.trunc(safeNumber(cw.count))),
      rate: safeNumber(cw.rate),
      ...(cw.shifts && Object.values(cw.shifts).some((v) => safeNumber(v) > 0) ? { shifts: cw.shifts } : {}),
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
        const sv = Math.trunc(safeNumber(extraDraft?.[s]));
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

export function hasExtraLaborShifts(record: LaborRecord): boolean {
  const hasRoleExtras = WORKER_ROLES.some((role) => EXTRA_SHIFTS.some((shift) => readExtras(record, role.key)[shift] > 0));
  if (hasRoleExtras) return true;
  return readCustomWorkEntries(record).some((cw) => EXTRA_SHIFTS.some((s) => safeNumber(cw.shifts?.[s]) > 0));
}
