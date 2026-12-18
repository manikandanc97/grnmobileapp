import { useCallback, useState } from 'react';
import {
  CustomWorkPreset,
  LaborShiftDraft,
  mergeCustomWorkPresets,
  readCustomWorkShiftDraft,
} from '@/lib/laborShifts';
import { saveSiteCustomWorks } from '@/services/siteLabor';
import { SiteLaborDailyRow } from '@/types/database';

export interface CustomWorkDraftState {
  presets: CustomWorkPreset[];
  counts: Record<string, string>;
  rates: Record<string, string>;
  extras: LaborShiftDraft;
}

export function buildCustomWorkDraftFromRecord(
  basePresets: readonly CustomWorkPreset[],
  labor: SiteLaborDailyRow | null | undefined,
): CustomWorkDraftState {
  if (!labor) {
    const counts: Record<string, string> = {};
    const rates: Record<string, string> = {};
    const extras: LaborShiftDraft = {};
    for (const preset of basePresets) {
      counts[preset.key] = '0';
      rates[preset.key] = String(preset.defaultRate || 800);
      extras[preset.key] = {};
    }
    return { presets: [...basePresets], counts, rates, extras };
  }

  const customDraft = readCustomWorkShiftDraft(labor);
  const mergedPresets = mergeCustomWorkPresets(
    basePresets,
    customDraft.entries.map((e) => ({ key: e.key, name: e.name, defaultRate: e.rate })),
  );
  const counts: Record<string, string> = {};
  const rates: Record<string, string> = {};
  const extras: LaborShiftDraft = {};
  for (const preset of mergedPresets) {
    counts[preset.key] = customDraft.counts[preset.key] ?? '0';
    rates[preset.key] = customDraft.rates[preset.key] ?? String(preset.defaultRate || 800);
    extras[preset.key] = customDraft.extras[preset.key] ?? {};
  }
  return { presets: mergedPresets, counts, rates, extras };
}

export function useCustomWorkState() {
  const [customWorkPresets, setCustomWorkPresets] = useState<CustomWorkPreset[]>([]);
  const [customWorkCounts, setCustomWorkCounts] = useState<Record<string, string>>({});
  const [customWorkRates, setCustomWorkRates] = useState<Record<string, string>>({});
  const [customWorkShiftCounts, setCustomWorkShiftCounts] = useState<LaborShiftDraft>({});

  const applyCustomWorkDraft = useCallback((draft: CustomWorkDraftState) => {
    setCustomWorkPresets(draft.presets);
    setCustomWorkCounts(draft.counts);
    setCustomWorkRates(draft.rates);
    setCustomWorkShiftCounts(draft.extras);
  }, []);

  const updateCustomWorkShiftCount = useCallback(
    (roleKey: string, shiftKey: '1' | '2' | '0.5' | '1.5', nextCount: number) => {
      if (shiftKey === '1') {
        setCustomWorkCounts((prev) => ({ ...prev, [roleKey]: String(nextCount) }));
        return;
      }
      setCustomWorkShiftCounts((prev) => ({
        ...prev,
        [roleKey]: {
          ...(prev[roleKey] || {}),
          [shiftKey]: String(nextCount),
        },
      }));
    },
    [],
  );

  const updateCustomWorkRate = useCallback((roleKey: string, val: string) => {
    setCustomWorkRates((prev) => ({ ...prev, [roleKey]: val }));
  }, []);

  const resetCustomWorkCounts = useCallback(() => {
    setCustomWorkCounts((prev) => Object.fromEntries(Object.keys(prev).map((k) => [k, '0'])));
    setCustomWorkShiftCounts({});
  }, []);

  const persistCustomWorkRates = useCallback(
    async (siteId: string, userId: string | null | undefined) => {
      if (customWorkPresets.length === 0) return;
      const updatedPresets = customWorkPresets.map((p) => {
        const r = Number(customWorkRates[p.key] ?? p.defaultRate);
        return Number.isFinite(r) && r > 0 ? { ...p, defaultRate: r } : p;
      });
      setCustomWorkPresets(updatedPresets);
      await saveSiteCustomWorks(siteId, updatedPresets, userId ?? undefined);
    },
    [customWorkPresets, customWorkRates],
  );

  return {
    customWorkPresets,
    setCustomWorkPresets,
    customWorkCounts,
    setCustomWorkCounts,
    customWorkRates,
    setCustomWorkRates,
    customWorkShiftCounts,
    setCustomWorkShiftCounts,
    applyCustomWorkDraft,
    updateCustomWorkShiftCount,
    updateCustomWorkRate,
    resetCustomWorkCounts,
    persistCustomWorkRates,
  };
}
