import {
  ALL_LABOR_TRADES,
  CustomWorkEntry,
  CustomWorkPreset,
  EXTRA_SHIFTS,
  ExtraShift,
  LaborRecord,
  LaborShiftDraft,
  LEGACY_LABOR_TRADES,
  safeLaborNumber,
} from './laborShiftTypes';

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
    .split(/\s+/ )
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
      const val = Math.trunc(safeLaborNumber(shiftsRaw[s]));
      if (val > 0) shifts[s] = val;
    }

    const count = Math.max(0, Math.trunc(safeLaborNumber(obj.count)));
    const rate = safeLaborNumber(obj.rate);
    result.push({ key, name, count, rate, ...(Object.keys(shifts).length > 0 ? { shifts } : {}) });
  }
  return result;
}

export function getCustomWorkShifts(entry: CustomWorkEntry): number {
  const extraWorkers = EXTRA_SHIFTS.reduce((sum, s) => sum + safeLaborNumber(entry.shifts?.[s]), 0);
  const fullWorkers = Math.max(0, Math.trunc(safeLaborNumber(entry.count)) - extraWorkers);
  return fullWorkers + EXTRA_SHIFTS.reduce((sum, s) => sum + safeLaborNumber(entry.shifts?.[s]) * Number(s), 0);
}

export function getCustomWorkShiftSummary(entry: CustomWorkEntry): string {
  const extraWorkers = EXTRA_SHIFTS.reduce((sum, s) => sum + safeLaborNumber(entry.shifts?.[s]), 0);
  const fullWorkers = Math.max(0, Math.trunc(safeLaborNumber(entry.count)) - extraWorkers);
  const parts: [string, number][] = [
    ['1', fullWorkers],
    ...EXTRA_SHIFTS.map((s): [string, number] => [s, safeLaborNumber(entry.shifts?.[s])]),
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
    const extraWorkers = EXTRA_SHIFTS.reduce((sum, s) => sum + safeLaborNumber(entry.shifts?.[s]), 0);
    counts[entry.key] = String(Math.max(0, entry.count - extraWorkers));
    rates[entry.key] = String(entry.rate);
    extras[entry.key] = Object.fromEntries(
      EXTRA_SHIFTS.map((s) => [s, String(safeLaborNumber(entry.shifts?.[s]))])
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
      const rate = safeLaborNumber(item.defaultRate);
      if (!existing) {
        map.set(key, { key, name, defaultRate: rate });
      } else if (rate > 0 && existing.defaultRate === 0) {
        map.set(key, { ...existing, defaultRate: rate });
      }
    }
  }
  return Array.from(map.values());
}
