import { useCallback, useMemo, useRef, useState } from 'react';
import { saveSiteSalarySetting } from '@/services/weeklySalary';
import {
  findCurrentWeekInMonthSystem,
  getPresetWeekConfig,
  validateSalaryWeekConfig,
} from '@/lib/weeklySalaryCalculations';
import { areSalaryWeekConfigsEqual } from '@/lib/formDirtyState';
import type { SalaryWeekPreset, SiteSalarySettingRow } from '@/types/database';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';

export function useWeeklySalarySettings({
  siteId,
  mountedRef,
  onConfigApplied,
}: {
  siteId: string;
  mountedRef: { current: boolean };
  onConfigApplied: (target: { year: number; monthIndex: number; weekNumber: number }) => void;
}) {
  const [salarySetting, setSalarySetting] = useState<SiteSalarySettingRow | null>(null);
  const salarySettingRef = useRef<SiteSalarySettingRow | null>(null);
  const settingLoadedRef = useRef(false);
  const [settingsSheetOpen, setSettingsSheetOpen] = useState(false);
  const [savingSetting, setSavingSetting] = useState(false);

  const activeConfig = useMemo(
    () =>
      salarySetting
        ? {
            weekPreset: salarySetting.week_preset,
            startWeekday: salarySetting.start_weekday,
            endWeekday: salarySetting.end_weekday,
          }
        : getPresetWeekConfig('monday_saturday'),
    [salarySetting],
  );

  const applyInitialSetting = useCallback(
    (setting: SiteSalarySettingRow | null) => {
      if (settingLoadedRef.current) return;
      salarySettingRef.current = setting;
      settingLoadedRef.current = true;
      setSalarySetting(setting);
      const nextConfig = setting
        ? {
            weekPreset: setting.week_preset,
            startWeekday: setting.start_weekday,
            endWeekday: setting.end_weekday,
          }
        : getPresetWeekConfig('monday_saturday');
      const currentTarget = findCurrentWeekInMonthSystem(new Date(), nextConfig);
      onConfigApplied(currentTarget);
    },
    [onConfigApplied],
  );

  const handleSaveSettings = async (next: {
    weekPreset: SalaryWeekPreset;
    startWeekday: number;
    endWeekday: number;
  }) => {
    if (!siteId || savingSetting) return;
    const normalizedNext = getPresetWeekConfig(next.weekPreset, next.startWeekday, next.endWeekday);
    if (validateSalaryWeekConfig(normalizedNext) !== null) return;
    if (areSalaryWeekConfigsEqual(normalizedNext, activeConfig)) return;
    setSavingSetting(true);
    try {
      const saved = await saveSiteSalarySetting({
        siteId,
        weekPreset: next.weekPreset,
        startWeekday: next.weekPreset === 'custom' ? next.startWeekday : undefined,
        endWeekday: next.weekPreset === 'custom' ? next.endWeekday : undefined,
      });
      if (!mountedRef.current) return;
      salarySettingRef.current = saved;
      settingLoadedRef.current = true;
      setSalarySetting(saved);
      const nextConfig = {
        weekPreset: saved.week_preset,
        startWeekday: saved.start_weekday,
        endWeekday: saved.end_weekday,
      };
      const currentTarget = findCurrentWeekInMonthSystem(new Date(), nextConfig);
      onConfigApplied(currentTarget);
      setSettingsSheetOpen(false);
      toast.success('Settings Updated', 'Weekly salary cycle saved for this site.');
    } catch (err) {
      toast.error(
        'Failed to Save Settings',
        parseAppError(err, 'Could not save salary settings.').message,
      );
    } finally {
      if (mountedRef.current) setSavingSetting(false);
    }
  };

  return {
    activeConfig,
    salarySettingRef,
    settingLoadedRef,
    settingsSheetOpen,
    setSettingsSheetOpen,
    savingSetting,
    applyInitialSetting,
    handleSaveSettings,
  };
}
