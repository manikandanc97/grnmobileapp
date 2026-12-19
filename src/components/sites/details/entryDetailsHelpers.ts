import { formatCurrency } from '@/lib/finance';
import {
  calculateRecordLaborCost,
  calculateRecordLaborCount,
  EXTRA_SHIFTS,
  getDraftRoleTotals,
  getRecordRoleRawRate,
  LABOR_TRADES,
  readCustomWorkEntries,
  readCustomWorkShiftDraft,
  readLaborShiftDraft,
  readLumpSumEntries,
  resolveWorkGroupDisplayName,
  WORKER_ROLES,
} from '@/lib/laborShifts';
import type { SiteLaborDailyRow } from '@/types/database';

export interface AttendanceLineItem {
  key: string;
  label: string;
  detail: string;
  amount: number;
}

export interface SettlementBreakdownItem {
  key: string;
  label: string;
  grossWages: number;
  advancesDeducted: number;
  salaryPayment: number;
}

export function buildAttendanceBreakdown(row: SiteLaborDailyRow): {
  lines: AttendanceLineItem[];
  totalWorkers: number;
  totalWages: number;
} {
  const lines: AttendanceLineItem[] = [];
  const draft = readLaborShiftDraft(row);

  for (const role of WORKER_ROLES) {
    const rate = getRecordRoleRawRate(row, role.key) ?? 0;
    const { workers, shifts } = getDraftRoleTotals(
      draft.counts[role.key] || '0',
      draft.extras[role.key],
    );
    if (workers <= 0 && shifts <= 0) continue;

    const baseCount = parseInt(draft.counts[role.key] || '0', 10) || 0;
    const extras = draft.extras[role.key] ?? {};
    const shiftParts: string[] = [];
    if (baseCount > 0) shiftParts.push(`${baseCount} × 1s`);
    for (const shiftKey of EXTRA_SHIFTS) {
      const c = parseInt(extras[shiftKey] || '0', 10) || 0;
      if (c > 0) shiftParts.push(`${c} × ${shiftKey}s`);
    }

    lines.push({
      key: `role:${role.key}`,
      label: role.label,
      detail: `${shiftParts.join(', ')} @ ${formatCurrency(rate)}`,
      amount: shifts * rate,
    });
  }

  const customEntries = readCustomWorkEntries(row);
  const customDraft = readCustomWorkShiftDraft(row);
  for (const cw of customEntries) {
    const { workers, shifts } = getDraftRoleTotals(
      customDraft.counts[cw.key] || '0',
      customDraft.extras[cw.key],
    );
    if (workers <= 0 && shifts <= 0) continue;
    lines.push({
      key: `custom:${cw.key}`,
      label: cw.name,
      detail: `${workers} worker${workers === 1 ? '' : 's'} · ${shifts} shift${shifts === 1 ? '' : 's'} @ ${formatCurrency(cw.rate)}`,
      amount: shifts * cw.rate,
    });
  }

  const lumpSumMap = readLumpSumEntries(row);
  for (const [tradeKey, ls] of Object.entries(lumpSumMap)) {
    if (!ls || ls.amount <= 0) continue;
    const tradeLabel =
      LABOR_TRADES.find((t) => t.key === tradeKey)?.label ?? tradeKey;
    lines.push({
      key: `lump:${tradeKey}`,
      label: `${tradeLabel} (Fixed Amount)`,
      detail: `${ls.persons} worker${ls.persons === 1 ? '' : 's'} · ${ls.labourDays} day${ls.labourDays === 1 ? '' : 's'}`,
      amount: ls.amount,
    });
  }

  return {
    lines,
    totalWorkers: calculateRecordLaborCount(row),
    totalWages: calculateRecordLaborCost(row),
  };
}

export function parseSettlementBreakdown(raw: unknown): SettlementBreakdownItem[] {
  const rawList: unknown[] = Array.isArray(raw) ? raw : [];
  return rawList
    .filter(
      (entry): entry is Record<string, unknown> =>
        Boolean(entry && typeof entry === 'object' && !Array.isArray(entry)),
    )
    .map((entry, idx) => {
      const key =
        typeof entry.key === 'string' && entry.key.trim() ? entry.key.trim() : `group_${idx}`;
      const rawLabel = typeof entry.label === 'string' ? entry.label.trim() : '';
      const label = rawLabel
        ? resolveWorkGroupDisplayName(rawLabel)
        : resolveWorkGroupDisplayName(key);
      const grossWages = Number(entry.grossWages ?? entry.amount ?? 0) || 0;
      const advancesDeducted = Number(entry.advancesDeducted ?? 0) || 0;
      const salaryPayment =
        entry.salaryPayment !== undefined || entry.netPaid !== undefined
          ? Number(entry.salaryPayment ?? entry.netPaid ?? 0) || 0
          : Math.max(0, grossWages - advancesDeducted);
      return { key, label, grossWages, advancesDeducted, salaryPayment };
    });
}
