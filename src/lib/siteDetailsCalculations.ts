import dayjs from 'dayjs';
import { MaterialItem } from '@/types/dashboard';
import { ExpenseWithSite } from '@/services/expenses';
import { calculateRecordLaborCost, calculateRecordLaborCount } from '@/services/siteLabor';
import { calculateMaterialCost, fromPaise, roundCurrency, sumCurrency, toPaise } from '@/lib/finance';
import { SiteLaborDailyRow } from '@/types/database';

export interface MaterialFormValues {
  name: string;
  category: string;
  quantity: string;
  unit: string;
  unitPrice: string;
}

export interface ExpenseFormValues {
  title: string;
  amount: string;
  category: string;
  paymentStatus: 'Paid' | 'Pending';
}

export function stepSiteDate(selectedDate: string, days: number, todayStr: string): string {
  const current = new Date(selectedDate);
  current.setDate(current.getDate() + days);
  const y = current.getFullYear();
  const m = String(current.getMonth() + 1).padStart(2, '0');
  const d = String(current.getDate()).padStart(2, '0');
  const nextDateStr = `${y}-${m}-${d}`;
  if (days > 0 && nextDateStr > todayStr) {
    return selectedDate;
  }
  return nextDateStr;
}

export function filterSiteMaterials(materials: MaterialItem[], searchQuery: string): MaterialItem[] {
  if (!searchQuery.trim()) return materials;
  const q = searchQuery.toLowerCase();
  return materials.filter(
    (m) => m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q)
  );
}

export function computeSiteExpenseTotals(expenses: ExpenseWithSite[]) {
  let totalPaise = 0;
  let pendingPaise = 0;
  for (const e of expenses) {
    const amtPaise = toPaise(e.amount);
    totalPaise += amtPaise;
    if (e.payment_status === 'Pending') {
      pendingPaise += amtPaise;
    }
  }
  return {
    totalSiteExpenses: fromPaise(totalPaise),
    pendingSiteExpenses: fromPaise(pendingPaise),
  };
}

export function getSelectedDateExpenses(
  expenses: ExpenseWithSite[],
  selectedDate: string
): ExpenseWithSite[] {
  return expenses.filter((e) => Boolean(e.expense_date && e.expense_date.startsWith(selectedDate)));
}

export function getSelectedDateMaterials(
  materials: MaterialItem[],
  selectedDate: string
): MaterialItem[] {
  return materials.filter((m) => {
    const rawDate = m.purchaseDate || m.createdAt || m.lastUpdated;
    if (!rawDate) return false;
    const trimmed = rawDate.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed === selectedDate;
    const parsed = new Date(trimmed);
    if (!isNaN(parsed.getTime())) {
      const istDate = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(parsed);
      return istDate === selectedDate;
    }
    if (trimmed.startsWith(selectedDate)) return true;
    try {
      return dayjs(trimmed).format('YYYY-MM-DD') === selectedDate;
    } catch {
      return false;
    }
  });
}

export function computeDailySpendMetrics(params: {
  labor: SiteLaborDailyRow | null | undefined;
  selectedDateMaterials: MaterialItem[];
  selectedDateExpenses: ExpenseWithSite[];
  editingMaterialId: string | null;
  matQuantity: string;
  matUnitPrice: string;
  editingExpenseId: string | null;
  expAmount: string;
}) {
  const {
    labor,
    selectedDateMaterials,
    selectedDateExpenses,
    editingMaterialId,
    matQuantity,
    matUnitPrice,
    editingExpenseId,
    expAmount,
  } = params;

  const todayWorkersCount = labor ? calculateRecordLaborCount(labor) : 0;
  const todayLaborCost = labor ? calculateRecordLaborCost(labor) : 0;

  const selectedDateMaterialTotal = sumCurrency(selectedDateMaterials.map((m) => m.totalCost));
  const selectedDateExpenseTotal = sumCurrency(selectedDateExpenses.map((e) => e.amount));

  const dailyTotalSpend = sumCurrency([todayLaborCost, selectedDateMaterialTotal, selectedDateExpenseTotal]);

  const materialEntryTotal = calculateMaterialCost(parseFloat(matQuantity) || 0, parseFloat(matUnitPrice) || 0);
  const editingMaterialTotal = editingMaterialId
    ? selectedDateMaterials.find((item) => item.id === editingMaterialId)?.totalCost || 0
    : 0;
  const projectedMaterialDailyTotal = Math.max(
    0,
    fromPaise(toPaise(dailyTotalSpend) - toPaise(editingMaterialTotal) + toPaise(materialEntryTotal))
  );

  const expenseEntryTotal = roundCurrency(parseFloat(expAmount) || 0);
  const editingExpenseTotal = editingExpenseId
    ? selectedDateExpenses.find((item) => item.id === editingExpenseId)?.amount || 0
    : 0;
  const projectedExpenseDailyTotal = Math.max(
    0,
    fromPaise(toPaise(dailyTotalSpend) - toPaise(editingExpenseTotal) + toPaise(expenseEntryTotal))
  );

  return {
    todayWorkersCount,
    todayLaborCost,
    selectedDateMaterialTotal,
    selectedDateExpenseTotal,
    dailyTotalSpend,
    materialEntryTotal,
    projectedMaterialDailyTotal,
    expenseEntryTotal,
    projectedExpenseDailyTotal,
  };
}

export function isMaterialFormChanged(
  editingMaterialId: string | null,
  initial: MaterialFormValues | null,
  current: MaterialFormValues
): boolean {
  if (!editingMaterialId || !initial) return true;
  const nameDiff = current.name.trim() !== initial.name;
  const catDiff = current.category !== initial.category;
  const unitDiff = current.unit !== initial.unit;

  const currentQty = parseFloat(current.quantity);
  const initialQty = parseFloat(initial.quantity);
  const qtyDiff =
    isNaN(currentQty) || isNaN(initialQty)
      ? current.quantity.trim() !== initial.quantity
      : currentQty !== initialQty || current.quantity.trim() !== initial.quantity;

  const currentPrice = parseFloat(current.unitPrice) || 0;
  const initialPrice = parseFloat(initial.unitPrice) || 0;
  const priceDiff =
    currentPrice !== initialPrice || current.unitPrice.trim() !== initial.unitPrice;

  return nameDiff || catDiff || unitDiff || qtyDiff || priceDiff;
}

export function isExpenseFormChanged(
  editingExpenseId: string | null,
  initial: ExpenseFormValues | null,
  current: ExpenseFormValues
): boolean {
  if (!editingExpenseId || !initial) return true;
  const titleDiff = current.title.trim() !== initial.title;
  const catDiff = current.category !== initial.category;
  const statusDiff = current.paymentStatus !== initial.paymentStatus;

  const currentAmount = parseFloat(current.amount);
  const initialAmount = parseFloat(initial.amount);
  const amountDiff =
    isNaN(currentAmount) || isNaN(initialAmount)
      ? current.amount.trim() !== initial.amount
      : currentAmount !== initialAmount || current.amount.trim() !== initial.amount;

  return titleDiff || catDiff || statusDiff || amountDiff;
}
