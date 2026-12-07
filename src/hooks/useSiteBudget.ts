import { useState, useEffect, useCallback, useMemo } from 'react';
import { useMaterials } from './useMaterials';
import { useExpenses } from './useExpenses';
import { useSiteDetails } from './useSites';
import { MaterialItem, SiteItem } from '@/types/dashboard';
import { ExpenseWithSite } from '@/services/expenses';
import { calculateBudgetSummary, BudgetSummary } from '@/lib/finance';
import { getSiteLaborHistory, calculateRecordLaborCost } from '@/services/siteLabor';
import { getSiteMaterialsTotalCost } from '@/services/materials';
import { dataSync } from '@/lib/dataSync';
import { parseBudgetInput } from '@/services/sites';

export interface PreloadedSiteBudgetData {
  site: SiteItem | null;
  siteLoading: boolean;
  refetchSite: () => Promise<void>;
  materials: MaterialItem[];
  materialsLoading: boolean;
  refetchMaterials: () => Promise<void>;
  expenses: ExpenseWithSite[];
  expensesLoading: boolean;
  refetchExpenses: () => Promise<void>;
  expenseTotalOverride?: number | null;
  materialsPaginated?: boolean;
}

export interface UseSiteBudgetResult {
  budgetSummary: BudgetSummary | null;
  loading: boolean;
  refetch: () => Promise<void>;
}

export function useSiteBudget(
  siteId: string | undefined,
  preloaded?: PreloadedSiteBudgetData,
): UseSiteBudgetResult {
  const useOwnHooks = !preloaded;
  const ownSite = useSiteDetails(siteId, { enabled: useOwnHooks });
  const ownMaterials = useMaterials(siteId, { enabled: useOwnHooks });
  const ownExpenses = useExpenses(siteId, { enabled: useOwnHooks });

  const site = preloaded ? preloaded.site : ownSite.site;
  const siteLoading = preloaded ? preloaded.siteLoading : ownSite.loading;
  const refetchSite = preloaded ? preloaded.refetchSite : ownSite.refetch;
  const materials = preloaded ? preloaded.materials : ownMaterials.materials;
  const materialsLoading = preloaded ? preloaded.materialsLoading : ownMaterials.loading;
  const refetchMaterials = preloaded ? preloaded.refetchMaterials : ownMaterials.refetch;
  const expenses = preloaded ? preloaded.expenses : ownExpenses.expenses;
  const expensesLoading = preloaded ? preloaded.expensesLoading : ownExpenses.loading;
  const refetchExpenses = preloaded ? preloaded.refetchExpenses : ownExpenses.refetch;
  
  const [payrollTotal, setPayrollTotal] = useState(0);
  const [payrollLoading, setPayrollLoading] = useState(true);
  const [serverMaterialTotal, setServerMaterialTotal] = useState<number | null>(null);
  const materialsPaginated = Boolean(preloaded?.materialsPaginated);
  const expenseTotalOverride = preloaded?.expenseTotalOverride;

  const fetchPayroll = useCallback(async () => {
    if (!siteId) return;
    setPayrollLoading(true);
    try {
      const [history, matTotal] = await Promise.all([
        getSiteLaborHistory(siteId),
        materialsPaginated ? getSiteMaterialsTotalCost(siteId).catch(() => null) : Promise.resolve(null),
      ]);
      const totalLaborCost = history.reduce((sum, record) => sum + calculateRecordLaborCost(record), 0);
      setPayrollTotal(totalLaborCost);
      if (matTotal !== null) {
        setServerMaterialTotal(matTotal);
      }
    } catch (e) {
      console.warn('Could not fetch site labor history for budget:', e);
    } finally {
      setPayrollLoading(false);
    }
  }, [siteId, materialsPaginated]);

  useEffect(() => {
    let isMounted = true;
    const fetchInitial = async () => {
      if (!siteId) {
        if (isMounted) setPayrollLoading(false);
        return;
      }
      try {
        const [history, matTotal] = await Promise.all([
          getSiteLaborHistory(siteId),
          materialsPaginated ? getSiteMaterialsTotalCost(siteId).catch(() => null) : Promise.resolve(null),
        ]);
        if (isMounted) {
          const totalLaborCost = history.reduce((sum, record) => sum + calculateRecordLaborCost(record), 0);
          setPayrollTotal(totalLaborCost);
          if (matTotal !== null) {
            setServerMaterialTotal(matTotal);
          }
        }
      } catch (e) {
        console.warn('Could not fetch site labor history for budget:', e);
      } finally {
        if (isMounted) {
          setPayrollLoading(false);
        }
      }
    };
    void fetchInitial();
    return () => {
      isMounted = false;
    };
  }, [siteId, materialsPaginated]);

  useEffect(() => {
    const unsubLabor = dataSync.subscribe('site_labor', () => {
      void fetchPayroll();
    });
    const unsubMat = materialsPaginated
      ? dataSync.subscribe('materials', () => {
          if (siteId) {
            void getSiteMaterialsTotalCost(siteId).then((t) => setServerMaterialTotal(t)).catch(() => {});
          }
        })
      : () => {};
    return () => {
      unsubLabor();
      unsubMat();
    };
  }, [fetchPayroll, materialsPaginated, siteId]);

  const budgetSummary = useMemo(() => {
    if (!site) return null;

    const materialCost =
      materialsPaginated && serverMaterialTotal !== null
        ? serverMaterialTotal
        : materials.reduce((acc, m) => acc + m.totalCost, 0);
    const expenseCost =
      expenseTotalOverride !== undefined && expenseTotalOverride !== null
        ? expenseTotalOverride
        : expenses.reduce((acc, e) => acc + e.amount, 0);

    const parsedBudget = site.budget ? parseBudgetInput(site.budget) : 0;

    return calculateBudgetSummary(
      parsedBudget || 0,
      materialCost,
      payrollTotal,
      expenseCost
    );
  }, [site, materials, expenses, payrollTotal, materialsPaginated, serverMaterialTotal, expenseTotalOverride]);

  const loading = siteLoading || materialsLoading || expensesLoading || payrollLoading;

  const refetch = async () => {
    await Promise.all([
      refetchSite(),
      refetchMaterials(),
      refetchExpenses(),
      fetchPayroll()
    ]);
  };

  return { budgetSummary, loading, refetch };
}
