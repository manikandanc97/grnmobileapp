import {
  getPresetWeekConfig,
  validateSalaryWeekConfig,
} from '@/lib/weeklySalaryCalendar';
import type { SalaryWeekConfig } from '@/lib/weeklySalaryTypes';
import type { SalaryWeekPreset } from '@/types/database';

export function normalizeFormText(value?: string | null): string {
  return (value ?? '').trim();
}

export function normalizeCollapsedText(value?: string | null): string {
  return (value ?? '').trim().replace(/\s+/g, ' ');
}

export function normalizeNumericInput(value?: string | number | null): string {
  if (value === null || value === undefined) return '';
  const trimmed = String(value).trim();
  if (!trimmed) return '';
  if (/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(trimmed)) {
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) {
      return String(parsed === 0 ? 0 : parsed);
    }
  }
  return trimmed;
}

export function normalizeStringRecord(
  record: Record<string, string | undefined> | undefined,
  normalizer: (value?: string | null) => string = normalizeNumericInput,
): Record<string, string> {
  if (!record) return {};
  const normalized: Record<string, string> = {};
  for (const key of Object.keys(record).sort()) {
    const value = normalizer(record[key]);
    if (value !== '') {
      normalized[key] = value;
    }
  }
  return normalized;
}

export function areSalaryWeekConfigsEqual(a: SalaryWeekConfig, b: SalaryWeekConfig): boolean {
  const normA = getPresetWeekConfig(a.weekPreset, a.startWeekday, a.endWeekday);
  const normB = getPresetWeekConfig(b.weekPreset, b.startWeekday, b.endWeekday);
  if (normA.weekPreset !== normB.weekPreset) return false;
  if (normA.weekPreset === 'custom') {
    return (
      normA.startWeekday === normB.startWeekday &&
      normA.endWeekday === normB.endWeekday
    );
  }
  return true;
}

export function getWeeklySalarySettingsState(params: {
  initialPreset: SalaryWeekPreset;
  initialStartWeekday: number;
  initialEndWeekday: number;
  preset: SalaryWeekPreset;
  startWeekday: number;
  endWeekday: number;
  saving?: boolean;
}) {
  const initialConfig = getPresetWeekConfig(
    params.initialPreset,
    params.initialStartWeekday,
    params.initialEndWeekday,
  );
  const rawCurrentConfig: SalaryWeekConfig = {
    weekPreset: params.preset,
    startWeekday:
      params.preset === 'custom'
        ? params.startWeekday
        : getPresetWeekConfig(params.preset, params.startWeekday, params.endWeekday).startWeekday,
    endWeekday:
      params.preset === 'custom'
        ? params.endWeekday
        : getPresetWeekConfig(params.preset, params.startWeekday, params.endWeekday).endWeekday,
  };
  const isValid = validateSalaryWeekConfig(rawCurrentConfig) === null;
  const normalizedCurrent = getPresetWeekConfig(
    params.preset,
    params.startWeekday,
    params.endWeekday,
  );
  const hasChanges = isValid && !areSalaryWeekConfigsEqual(normalizedCurrent, initialConfig);
  const isSubmitDisabled = Boolean(params.saving) || !isValid || !hasChanges;

  return {
    initialConfig,
    normalizedCurrent,
    isValid,
    hasChanges,
    isSubmitDisabled,
  };
}
