import type { Database } from '@/types/database';

type SiteLaborDailyRow = Database['public']['Tables']['site_labor_daily']['Row'];
export type LaborRecord = Partial<SiteLaborDailyRow>;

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

export interface ExtraRoleStorageEntry {
  count: number;
  rate: number;
  shifts?: Partial<Record<ExtraShift, number>>;
}

export function safeLaborNumber(value: unknown): number {
  const result = Number(value ?? 0);
  return Number.isFinite(result) && result >= 0 ? result : 0;
}
