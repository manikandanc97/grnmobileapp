import { LABOR_TRADES, TradeKey, LaborShiftDraft, CustomWorkPreset, getDraftRoleTotals } from '@/lib/laborShifts';
import { WORKER_ROLES } from '@/services/siteLabor';
import { formatCurrency } from '@/lib/finance';
import type { SummaryBreakdownLine } from '@/components/labor/LabourAttendanceSummary';
import type { ShiftOptionValue } from '@/components/labor/LabourShiftSelector';

function buildRoleBreakdownLine(
  key: string,
  label: string,
  countStr: string,
  shiftDraft: Record<string, string> | undefined,
  rateNum: number,
): SummaryBreakdownLine | null {
  const totals = getDraftRoleTotals(countStr, shiftDraft);
  if (totals.workers <= 0) return null;

  const parts: string[] = [];
  const c1 = parseInt(countStr || '0', 10) || 0;
  if (c1 > 0) parts.push(`${c1} × 1 shift`);
  (['0.5', '1.5', '2'] as const).forEach((s) => {
    const cs = parseInt(shiftDraft?.[s] || '0', 10) || 0;
    if (cs > 0) parts.push(`${cs} × ${s} shifts`);
  });

  return {
    key,
    label,
    detail: `${parts.join(' · ')} @ ${formatCurrency(rateNum)}`,
    amount: Math.round((totals.shifts * rateNum + Number.EPSILON) * 100) / 100,
  };
}

export function buildLabourGridAndBreakdown(params: {
  modalTrade: TradeKey | 'custom';
  modalShift: ShiftOptionValue;
  workerCounts: Record<string, string>;
  workerShiftCounts: LaborShiftDraft;
  workerRates: Record<string, string>;
  customWorkPresets: CustomWorkPreset[];
  customWorkCounts: Record<string, string>;
  customWorkShiftCounts: LaborShiftDraft;
  customWorkRates: Record<string, string>;
  rateEditorRoleKey: string | null;
}) {
  const {
    modalTrade,
    modalShift,
    workerCounts,
    workerShiftCounts,
    workerRates,
    customWorkPresets,
    customWorkCounts,
    customWorkShiftCounts,
    customWorkRates,
    rateEditorRoleKey,
  } = params;

  const isCustomTab = modalTrade === 'custom';
  const tradeConfig = !isCustomTab
    ? LABOR_TRADES.find((t) => t.key === modalTrade) || LABOR_TRADES[0]
    : null;
  const tradeRoles = tradeConfig
    ? WORKER_ROLES.filter((r) => tradeConfig.roleKeys.includes(r.key))
    : [];

  const gridItems = isCustomTab
    ? customWorkPresets.map((preset) => {
        const countForShift =
          modalShift === '1'
            ? parseInt(customWorkCounts[preset.key] || '0', 10) || 0
            : parseInt(customWorkShiftCounts[preset.key]?.[modalShift] || '0', 10) || 0;
        const rateNum = Number(customWorkRates[preset.key] ?? preset.defaultRate) || 0;
        return { key: preset.key, label: preset.name, count: countForShift, rate: rateNum };
      })
    : tradeRoles.map((role) => {
        const countForShift =
          modalShift === '1'
            ? parseInt(workerCounts[role.key] || '0', 10) || 0
            : parseInt(workerShiftCounts[role.key]?.[modalShift] || '0', 10) || 0;
        const rateNum = Number(workerRates[role.key] ?? role.defaultRate) || 0;
        return { key: role.key, label: role.label, count: countForShift, rate: rateNum };
      });

  const breakdown: SummaryBreakdownLine[] = [];
  for (const role of WORKER_ROLES) {
    const line = buildRoleBreakdownLine(
      role.key,
      role.label,
      workerCounts[role.key] || '0',
      workerShiftCounts[role.key],
      Number(workerRates[role.key] ?? role.defaultRate) || 0,
    );
    if (line) breakdown.push(line);
  }
  for (const preset of customWorkPresets) {
    const line = buildRoleBreakdownLine(
      preset.key,
      preset.name,
      customWorkCounts[preset.key] || '0',
      customWorkShiftCounts[preset.key],
      Number(customWorkRates[preset.key] ?? preset.defaultRate) || 0,
    );
    if (line) breakdown.push(line);
  }

  const editingRole = rateEditorRoleKey
    ? WORKER_ROLES.find((r) => r.key === rateEditorRoleKey) ||
      (() => {
        const cp = customWorkPresets.find((p) => p.key === rateEditorRoleKey);
        return cp ? { key: cp.key, label: cp.name, defaultRate: cp.defaultRate } : null;
      })()
    : null;

  return { isCustomTab, gridItems, breakdown, editingRole };
}
