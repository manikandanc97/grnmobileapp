import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  RefreshControl,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  FileDown,
  FileSpreadsheet,
} from 'lucide-react-native';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { Button } from '@/components/ui/Button';
import { useSites } from '@/hooks/useSites';
import {
  getSiteLaborHistory,
  SiteLaborDailyRow,
} from '@/services/siteLabor';
import {
  LABOR_TRADES,
  TradeKey,
  calculateTradeCost,
  getRecordRoleShifts,
  readLumpSumEntries,
} from '@/lib/laborShifts';
import { formatCurrency } from '@/lib/finance';
import { exportHtmlAsPdf, exportRowsAsCsv, escapeHtml } from '@/lib/exportUtils';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { Colors, Spacing, Typography, Radius, Shadows } from '@/constants/theme';

type TradeFilter = 'all' | TradeKey;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getMondayOfWeek(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function formatShortDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export default function WeeklySalaryScreen() {
  const params = useLocalSearchParams<{ siteId?: string }>();
  const { sites } = useSites();
  const [userSiteId, setUserSiteId] = useState<string>('');
  const selectedSiteId = useMemo(() => {
    if (userSiteId) return userSiteId;
    if (params.siteId) return params.siteId;
    const firstActive = sites.find((s) => s.status !== 'Completed' && s.status !== 'On Hold');
    return firstActive?.id || sites[0]?.id || '';
  }, [userSiteId, params.siteId, sites]);

  const [weekStart, setWeekStart] = useState<Date>(() => getMondayOfWeek(new Date()));
  const [holidayDay, setHolidayDay] = useState<number>(0); // 0 = Sunday default
  const [tradeFilter, setTradeFilter] = useState<TradeFilter>('all');

  const [records, setRecords] = useState<SiteLaborDailyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const weekDates = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i);
      return {
        ymd: toYmd(d),
        dayIndex: d.getDay(),
        dayName: WEEKDAYS[d.getDay()],
        displayDate: formatShortDate(toYmd(d)),
      };
    });
  }, [weekStart]);

  const fromDate = weekDates[0].ymd;
  const toDate = weekDates[6].ymd;

  const fetchWeekData = useCallback(async () => {
    if (!selectedSiteId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getSiteLaborHistory(selectedSiteId, fromDate, toDate);
      setRecords(data);
    } catch (err) {
      setError(parseAppError(err, 'Failed to load weekly labour records.').message);
    } finally {
      setLoading(false);
    }
  }, [selectedSiteId, fromDate, toDate]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchWeekData();
  }, [fetchWeekData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchWeekData();
    setRefreshing(false);
  };

  const shiftWeek = (deltaWeeks: number) => {
    setWeekStart((prev) => new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + deltaWeeks * 7));
  };

  const recordByDate = useMemo(() => {
    const map = new Map<string, SiteLaborDailyRow>();
    records.forEach((r) => map.set(r.work_date, r));
    return map;
  }, [records]);

  // Masonry daily rows
  const masonryRows = useMemo(() => {
    let workingDays = 0;
    let totalMasonShifts = 0;
    let totalMaleHelperShifts = 0;
    let totalFemaleHelperShifts = 0;
    let totalMasonryCost = 0;

    const rows = weekDates.map((day) => {
      const rec = recordByDate.get(day.ymd);
      const isHoliday = day.dayIndex === holidayDay;
      const masonCount = Number(rec?.mason_count || 0);
      const maleCount = Number(rec?.men_helper_count || 0);
      const femaleCount = Number(rec?.women_helper_count || 0);
      const cost = calculateTradeCost(rec, 'masonry');

      const hasMasonryWork = masonCount > 0 || maleCount > 0 || femaleCount > 0 || cost > 0;
      if (hasMasonryWork) {
        workingDays += 1;
        totalMasonShifts += getRecordRoleShifts(rec, 'mason');
        totalMaleHelperShifts += getRecordRoleShifts(rec, 'men_helper');
        totalFemaleHelperShifts += getRecordRoleShifts(rec, 'women_helper');
        totalMasonryCost += cost;
      }

      return {
        ...day,
        isHoliday,
        hasMasonryWork,
        masonCount,
        maleCount,
        femaleCount,
        cost,
      };
    });

    return {
      rows,
      workingDays,
      totalMasonShifts,
      totalMaleHelperShifts,
      totalFemaleHelperShifts,
      totalMasonryCost: Math.round((totalMasonryCost + Number.EPSILON) * 100) / 100,
    };
  }, [weekDates, recordByDate, holidayDay]);

  // Painting weekly summary
  const paintingSummary = useMemo(() => {
    let totalPainterShifts = 0;
    let daysWorked = 0;
    let totalCost = 0;
    let latestRate = 0;
    let totalPersons = 0;

    weekDates.forEach((day) => {
      const rec = recordByDate.get(day.ymd);
      if (!rec) return;
      const count = Number(rec.painter_count || 0);
      const shifts = getRecordRoleShifts(rec, 'painter');
      const cost = calculateTradeCost(rec, 'painting');
      if (count > 0 || cost > 0) {
        daysWorked += 1;
        totalPersons += count;
        totalPainterShifts += shifts;
        totalCost += cost;
        latestRate = Number(rec.painter_rate || latestRate);
      }
    });

    return {
      daysWorked,
      totalPersons,
      totalPainterShifts,
      avgRate: latestRate,
      totalCost: Math.round((totalCost + Number.EPSILON) * 100) / 100,
    };
  }, [weekDates, recordByDate]);

  // Other trades (Electrical, Plumbing, Carpenter, Others)
  const otherTradesSummary = useMemo(() => {
    const keys: TradeKey[] = ['electrical', 'plumbing', 'carpenter', 'others'];
    return keys.map((key) => {
      const config = LABOR_TRADES.find((t) => t.key === key)!;
      let persons = 0;
      let labourDays = 0;
      let amount = 0;
      let isLumpSum = false;
      let shiftLabel = '1';

      weekDates.forEach((day) => {
        const rec = recordByDate.get(day.ymd);
        if (!rec) return;
        const lumpSums = readLumpSumEntries(rec);
        const ls = lumpSums[key];
        if (ls?.enabled) {
          isLumpSum = true;
          persons += ls.persons;
          labourDays += ls.labourDays || (ls.persons > 0 ? 1 : 0);
          amount += ls.amount;
          shiftLabel = ls.shift || '1';
        } else {
          const tradeCost = calculateTradeCost(rec, key);
          const tradePersons = config.roleKeys.reduce(
            (sum, rk) => sum + Number((rec as Record<string, unknown>)[`${rk}_count`] || 0),
            0
          );
          const tradeShifts = config.roleKeys.reduce(
            (sum, rk) => sum + getRecordRoleShifts(rec, rk),
            0
          );
          if (tradePersons > 0 || tradeCost > 0) {
            persons += tradePersons;
            labourDays += tradeShifts;
            amount += tradeCost;
          }
        }
      });

      return {
        key,
        label: config.label,
        persons,
        shiftLabel,
        labourDays,
        amount: Math.round((amount + Number.EPSILON) * 100) / 100,
        isLumpSum,
      };
    });
  }, [weekDates, recordByDate]);

  const totalOthersCost = useMemo(
    () => otherTradesSummary.reduce((sum, t) => sum + t.amount, 0),
    [otherTradesSummary]
  );

  const grandTotalCost = useMemo(() => {
    if (tradeFilter === 'masonry') return masonryRows.totalMasonryCost;
    if (tradeFilter === 'painting') return paintingSummary.totalCost;
    if (tradeFilter !== 'all') {
      return otherTradesSummary.find((t) => t.key === tradeFilter)?.amount || 0;
    }
    return Math.round((masonryRows.totalMasonryCost + paintingSummary.totalCost + totalOthersCost + Number.EPSILON) * 100) / 100;
  }, [tradeFilter, masonryRows.totalMasonryCost, paintingSummary.totalCost, totalOthersCost, otherTradesSummary]);

  const siteName = sites.find((s) => s.id === selectedSiteId)?.name || 'Site';

  const handleExportPdf = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const masonryHtml = masonryRows.rows
        .map((r) => {
          if (r.isHoliday && !r.hasMasonryWork) {
            return `<tr><td>${escapeHtml(r.dayName)} (${escapeHtml(r.displayDate)})</td><td colspan="4" style="text-align:center;color:#607376;">Holiday (${escapeHtml(WEEKDAYS[holidayDay])} Off)</td></tr>`;
          }
          return `<tr>
            <td>${escapeHtml(r.dayName)} (${escapeHtml(r.displayDate)})</td>
            <td style="text-align:right;">${r.masonCount}</td>
            <td style="text-align:right;">${r.maleCount}</td>
            <td style="text-align:right;">${r.femaleCount}</td>
            <td style="text-align:right;font-weight:bold;">${escapeHtml(formatCurrency(r.cost))}</td>
          </tr>`;
        })
        .join('');

      const othersHtml = otherTradesSummary
        .map(
          (t) => `<tr>
            <td>${escapeHtml(t.label)} (${t.isLumpSum ? 'Lump Sum' : 'Wage'})</td>
            <td style="text-align:right;">${t.persons}</td>
            <td style="text-align:right;">${escapeHtml(t.shiftLabel)}</td>
            <td style="text-align:right;">${t.labourDays}</td>
            <td style="text-align:right;font-weight:bold;">${escapeHtml(formatCurrency(t.amount))}</td>
          </tr>`
        )
        .join('');

      const html = `
        <html>
          <head>
            <style>
              body { font-family: sans-serif; padding: 20px; color: #173C43; }
              h1 { color: #07566A; margin-bottom: 4px; }
              .meta { color: #607376; font-size: 13px; margin-bottom: 16px; }
              table { width: 100%; border-collapse: collapse; margin-bottom: 18px; font-size: 12px; }
              th, td { border: 1px solid #DFE7E3; padding: 8px; }
              th { background: #07566A; color: #FFFFFF; text-align: left; }
              .summary { background: #E8F2F2; padding: 12px; border-radius: 6px; font-weight: bold; font-size: 15px; color: #07566A; }
            </style>
          </head>
          <body>
            <h1>GRN Construction — Weekly Labour Salary</h1>
            <div class="meta">Site: ${escapeHtml(siteName)} | Period: ${escapeHtml(formatShortDate(fromDate))} to ${escapeHtml(formatShortDate(toDate))}</div>
            <h3>Masonry Weekly Attendance</h3>
            <table>
              <thead><tr><th>Day</th><th>Mason</th><th>Male Helper</th><th>Female Helper</th><th>Cost</th></tr></thead>
              <tbody>${masonryHtml}</tbody>
            </table>
            <p><strong>Masonry Working Days:</strong> ${masonryRows.workingDays} | <strong>Masonry Total:</strong> ${escapeHtml(formatCurrency(masonryRows.totalMasonryCost))}</p>
            <h3>Painting Labour</h3>
            <p>Days Worked: ${paintingSummary.daysWorked} | Worker-Shifts: ${paintingSummary.totalPainterShifts} | Total: <strong>${escapeHtml(formatCurrency(paintingSummary.totalCost))}</strong></p>
            <h3>Other Trades</h3>
            <table>
              <thead><tr><th>Trade</th><th>Persons</th><th>Shift</th><th>Labour Days</th><th>Amount</th></tr></thead>
              <tbody>${othersHtml}</tbody>
            </table>
            <div class="summary">Total Weekly Labour Cost: ${escapeHtml(formatCurrency(grandTotalCost))} (Calculated — Unpaid until settled)</div>
          </body>
        </html>
      `;
      await exportHtmlAsPdf(html, `Weekly_Salary_${siteName}_${fromDate}`);
    } catch (err) {
      toast.error('Export Failed', parseAppError(err, 'Could not export PDF').message);
    } finally {
      setExporting(false);
    }
  };

  const handleExportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const headers = ['Section', 'Day / Trade', 'Date / Shift', 'Mason / Persons', 'Male Helper / Days', 'Female Helper', 'Cost (INR)'];
      const rows: (string | number)[][] = [
        ...masonryRows.rows.map((r) => [
          'Masonry',
          r.dayName,
          r.displayDate,
          r.masonCount,
          r.maleCount,
          r.femaleCount,
          r.cost,
        ]),
        ['Painting', 'Painters', `${paintingSummary.daysWorked} days`, paintingSummary.totalPersons, paintingSummary.totalPainterShifts, 0, paintingSummary.totalCost],
        ...otherTradesSummary.map((t) => [
          t.isLumpSum ? 'Lump Sum' : 'Trade',
          t.label,
          t.shiftLabel,
          t.persons,
          t.labourDays,
          0,
          t.amount,
        ]),
        ['TOTAL', siteName, `${fromDate} to ${toDate}`, '', '', '', grandTotalCost],
      ];
      await exportRowsAsCsv(headers, rows, `Weekly_Salary_${siteName}_${fromDate}`);
      toast.success('Excel (CSV) Exported', 'File ready to share');
    } catch (err) {
      toast.error('Export Failed', parseAppError(err, 'Could not export CSV').message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <ScreenWrapper>
      <ScreenHeader title="Weekly Labour Salary" subtitle="Calculated from saved attendance" showBack />

      <View style={styles.controlsWrap}>
        <SiteSelectorBar
          sites={sites}
          selectedSiteId={selectedSiteId}
          onSelectSite={setUserSiteId}
        />

        {/* Week Selector */}
        <View style={styles.weekBar}>
          <Pressable onPress={() => shiftWeek(-1)} style={styles.weekArrow}>
            <ChevronLeft size={18} color={Colors.light.brand} />
          </Pressable>
          <View style={styles.weekCenter}>
            <CalendarIcon size={14} color={Colors.light.brand} />
            <Text style={styles.weekText}>
              {formatShortDate(fromDate)} to {formatShortDate(toDate)}
            </Text>
          </View>
          <Pressable onPress={() => shiftWeek(1)} style={styles.weekArrow}>
            <ChevronRight size={18} color={Colors.light.brand} />
          </Pressable>
        </View>

        {/* Trade Filter */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {([{ key: 'all', label: 'All Trades' }, ...LABOR_TRADES] as { key: TradeFilter; label: string }[]).map((t) => {
            const active = tradeFilter === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => setTradeFilter(t.key)}
                style={[styles.filterChip, active && styles.filterChipActive]}
              >
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {loading && !refreshing ? (
        <View style={styles.loadingWrap}>
          <LoadingSkeleton type="card" height={220} />
          <LoadingSkeleton type="card" height={140} />
        </View>
      ) : error ? (
        <ErrorState title="Unable to load weekly report" message={error} onRetry={fetchWeekData} />
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
          {/* Configurable Weekly Holiday */}
          <View style={styles.holidayCard}>
            <Text style={styles.holidayLabel}>Weekly Holiday:</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.holidayDays}>
              {WEEKDAYS.map((dayName, idx) => {
                const active = holidayDay === idx;
                return (
                  <Pressable
                    key={dayName}
                    onPress={() => setHolidayDay(idx)}
                    style={[styles.holidayChip, active && styles.holidayChipActive]}
                  >
                    <Text style={[styles.holidayChipText, active && styles.holidayChipTextActive]}>
                      {dayName}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {/* Masonry Weekly Table */}
          {(tradeFilter === 'all' || tradeFilter === 'masonry') && (
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Masonry — Weekly Attendance & Salary</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={true}>
                <View style={styles.table}>
                  <View style={styles.tableHeader}>
                    <Text style={[styles.th, styles.colDay]}>Day</Text>
                    <Text style={[styles.th, styles.colNum]}>Mason</Text>
                    <Text style={[styles.th, styles.colNum]}>Male</Text>
                    <Text style={[styles.th, styles.colNum]}>Female</Text>
                    <Text style={[styles.th, styles.colCost]}>Cost</Text>
                  </View>
                  {masonryRows.rows.map((r) => (
                    <View key={r.ymd} style={styles.tableRow}>
                      <View style={styles.colDay}>
                        <Text style={styles.tdBold}>{r.dayName}</Text>
                        <Text style={styles.tdSub}>{r.displayDate}</Text>
                      </View>
                      {r.isHoliday && !r.hasMasonryWork ? (
                        <Text style={styles.holidayCell}>Holiday ({r.dayName} Off)</Text>
                      ) : (
                        <>
                          <Text style={[styles.td, styles.colNum]}>{r.masonCount}</Text>
                          <Text style={[styles.td, styles.colNum]}>{r.maleCount}</Text>
                          <Text style={[styles.td, styles.colNum]}>{r.femaleCount}</Text>
                          <Text style={[styles.tdBold, styles.colCost]}>{formatCurrency(r.cost)}</Text>
                        </>
                      )}
                    </View>
                  ))}
                </View>
              </ScrollView>
              <View style={styles.masonryTotals}>
                <Text style={styles.masonryTotalItem}>
                  Working Days: <Text style={styles.bold}>{masonryRows.workingDays}</Text>
                </Text>
                <Text style={styles.masonryTotalItem}>
                  Masonry Cost: <Text style={styles.boldBrand}>{formatCurrency(masonryRows.totalMasonryCost)}</Text>
                </Text>
              </View>
            </View>
          )}

          {/* Painting Summary */}
          {(tradeFilter === 'all' || tradeFilter === 'painting') && (
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Painting Labour</Text>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>Days Worked</Text>
                <Text style={styles.kvValue}>{paintingSummary.daysWorked} Days</Text>
              </View>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>Total Worker-Shifts</Text>
                <Text style={styles.kvValue}>{paintingSummary.totalPainterShifts}</Text>
              </View>
              {paintingSummary.avgRate > 0 && (
                <View style={styles.kvRow}>
                  <Text style={styles.kvLabel}>Latest Daily Wage</Text>
                  <Text style={styles.kvValue}>{formatCurrency(paintingSummary.avgRate)}</Text>
                </View>
              )}
              <View style={[styles.kvRow, styles.kvTotalRow]}>
                <Text style={styles.kvTotalLabel}>Total Painting Cost</Text>
                <Text style={styles.kvTotalValue}>{formatCurrency(paintingSummary.totalCost)}</Text>
              </View>
            </View>
          )}

          {/* Other Trades Summary */}
          {(tradeFilter === 'all' || ['electrical', 'plumbing', 'carpenter', 'others'].includes(tradeFilter)) && (
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Other Trades (Wage & Lump Sum)</Text>
              <View style={styles.tableHeader}>
                <Text style={[styles.th, { flex: 1.4 }]}>Trade</Text>
                <Text style={[styles.th, { flex: 0.7, textAlign: 'right' }]}>Persons</Text>
                <Text style={[styles.th, { flex: 0.8, textAlign: 'right' }]}>Days</Text>
                <Text style={[styles.th, { flex: 1.1, textAlign: 'right' }]}>Amount</Text>
              </View>
              {otherTradesSummary
                .filter((t) => tradeFilter === 'all' || t.key === tradeFilter)
                .map((t) => (
                  <View key={t.key} style={styles.tableRow}>
                    <View style={{ flex: 1.4 }}>
                      <Text style={styles.tdBold}>{t.label}</Text>
                      <Text style={styles.tdSub}>{t.isLumpSum ? `Lump Sum • Shift ${t.shiftLabel}` : 'Wage Rate'}</Text>
                    </View>
                    <Text style={[styles.td, { flex: 0.7, textAlign: 'right' }]}>{t.persons}</Text>
                    <Text style={[styles.td, { flex: 0.8, textAlign: 'right' }]}>{t.labourDays}</Text>
                    <Text style={[styles.tdBold, { flex: 1.1, textAlign: 'right' }]}>{formatCurrency(t.amount)}</Text>
                  </View>
                ))}
            </View>
          )}

          {/* Grand Total */}
          <View style={styles.grandTotalCard}>
            <View>
              <Text style={styles.grandTotalLabel}>Total Weekly Labour Cost</Text>
              <Text style={styles.grandTotalNote}>Calculated salary — not marked paid automatically</Text>
            </View>
            <Text style={styles.grandTotalValue}>{formatCurrency(grandTotalCost)}</Text>
          </View>

          {/* Exports */}
          <View style={styles.exportRow}>
            <Button
              title="Export PDF"
              variant="outline"
              onPress={handleExportPdf}
              disabled={exporting}
              icon={<FileDown size={16} color={Colors.light.brand} />}
              style={{ flex: 1 }}
            />
            <Button
              title="Export Excel"
              onPress={handleExportCsv}
              disabled={exporting}
              icon={<FileSpreadsheet size={16} color={Colors.light.onPrimary} />}
              style={{ flex: 1 }}
            />
          </View>
        </ScrollView>
      )}
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  controlsWrap: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    gap: 8,
    backgroundColor: Colors.light.background,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    paddingBottom: 8,
  },
  weekBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    height: 42,
    paddingHorizontal: 4,
  },
  weekArrow: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekCenter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  weekText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.text,
  },
  filterRow: {
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  filterChipActive: {
    backgroundColor: Colors.light.brand,
    borderColor: Colors.light.brand,
  },
  filterChipText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  filterChipTextActive: {
    color: Colors.light.onPrimary,
  },
  loadingWrap: {
    padding: Spacing.md,
    gap: Spacing.md,
  },
  scroll: { flex: 1 },
  scrollContent: {
    padding: Spacing.md,
    gap: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  holidayCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.light.surface,
    padding: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  holidayLabel: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.textSecondary,
  },
  holidayDays: {
    gap: 6,
  },
  holidayChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.surfaceMuted,
  },
  holidayChipActive: {
    backgroundColor: Colors.light.accentBg,
    borderWidth: 1,
    borderColor: Colors.light.accent,
  },
  holidayChipText: {
    ...Typography.caption,
    fontSize: 11,
    color: Colors.light.textSecondary,
    fontWeight: '600',
  },
  holidayChipTextActive: {
    color: Colors.light.accentInk,
    fontWeight: '700',
  },
  sectionCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    gap: 8,
    ...Shadows.sm,
  },
  sectionTitle: {
    ...Typography.cardTitle,
    color: Colors.light.brand,
    marginBottom: 4,
  },
  table: {
    minWidth: 340,
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: Colors.light.brandBg,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: Radius.sm,
  },
  th: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
  colDay: { width: 96 },
  colNum: { width: 52, textAlign: 'right' },
  colCost: { width: 88, textAlign: 'right' },
  td: {
    ...Typography.caption,
    color: Colors.light.text,
  },
  tdBold: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.text,
  },
  tdSub: {
    fontSize: 10,
    color: Colors.light.textSecondary,
  },
  holidayCell: {
    flex: 1,
    textAlign: 'center',
    ...Typography.caption,
    color: Colors.light.textSecondary,
    fontStyle: 'italic',
  },
  masonryTotals: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
  },
  masonryTotalItem: {
    ...Typography.secondary,
    color: Colors.light.textSecondary,
  },
  bold: {
    fontWeight: '700',
    color: Colors.light.text,
  },
  boldBrand: {
    fontWeight: '700',
    color: Colors.light.brand,
  },
  kvRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  kvLabel: {
    ...Typography.secondary,
    color: Colors.light.textSecondary,
  },
  kvValue: {
    ...Typography.secondary,
    fontWeight: '600',
    color: Colors.light.text,
  },
  kvTotalRow: {
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    paddingTop: 8,
    marginTop: 4,
  },
  kvTotalLabel: {
    ...Typography.cardTitle,
    fontSize: 14,
    color: Colors.light.text,
  },
  kvTotalValue: {
    ...Typography.cardTitle,
    fontSize: 15,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  grandTotalCard: {
    backgroundColor: Colors.light.brand,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  grandTotalLabel: {
    ...Typography.cardTitle,
    color: Colors.light.onPrimary,
  },
  grandTotalNote: {
    ...Typography.caption,
    fontSize: 11,
    color: Colors.light.primaryBg,
    marginTop: 2,
  },
  grandTotalValue: {
    ...Typography.sectionTitle,
    fontSize: 20,
    fontWeight: '700',
    color: Colors.light.onPrimary,
  },
  exportRow: {
    flexDirection: 'row',
    gap: 10,
  },
});
