import { UiStyles } from '@/constants/uiStyles';
import { SiteSpendingChart } from '@/components/sites/SiteSpendingChart';
import { LaborShiftInput } from '@/components/labor/LaborShiftInput';
import { LabourAttendanceGrid } from '@/components/labor/LabourAttendanceGrid';
import { LabourShiftSelector, ShiftOptionValue, SHIFT_OPTIONS } from '@/components/labor/LabourShiftSelector';
import { LabourAttendanceSummary, SummaryBreakdownLine } from '@/components/labor/LabourAttendanceSummary';
import { LaborShiftDraft, readLaborShiftDraft, createLaborDraft, buildLaborPayload, getRecordRoleShifts, getLaborShiftSummary, LABOR_TRADES, TradeKey, getDraftRoleTotals } from '@/lib/laborShifts';
import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  Modal,
  Alert,
  KeyboardAvoidingView,
  Platform,
  BackHandler,
  ActivityIndicator,
} from 'react-native';
import { useLocalSearchParams, router, usePathname } from 'expo-router';
import { navigateBack } from '@/lib/navigationHistory';
import {
  Building2,
  Camera,
  MapPin,
  Calendar,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  Package,
  ShoppingCart,
  Boxes,
  Users,
  Tag,
  Coins,
  IndianRupee,
  Pencil,
  Check,
  CheckCircle2,
  RotateCcw,
  Trash2,
  X,
  ArrowRight,
  ArrowLeft,
  AlertTriangle,
} from 'lucide-react-native';

import { useSiteDetails } from '@/hooks/useSites';
import { useMaterials } from '@/hooks/useMaterials';
import { useSiteLabor } from '@/hooks/useSiteLabor';
import {
  WORKER_ROLES,
  calculateRecordLaborCost,
  calculateRecordLaborCount,
  saveSiteWageRates,
} from '@/services/siteLabor';
import { useExpenses } from '@/hooks/useExpenses';
import { useSiteBudget } from '@/hooks/useSiteBudget';
import { useCashBook } from '@/hooks/useCashBook';
import { softDeleteSite, updateSite } from '@/services/sites';
import {
  pickAndCompressSiteImage,
  uploadAndAttachSiteCoverImage,
  removeSiteCoverImage,
} from '@/services/siteImages';
import { SiteCoverImage } from '@/components/sites/SiteCoverImage';
import { SiteImageActionSheet } from '@/components/sites/SiteImageActionSheet';
import {
  softDeleteMaterial,
  createMaterial,
  updateMaterial,
  getMaterialMovements,
  computeSiteStockSummary,
} from '@/services/materials';
import { createExpense, updateExpense, softDeleteExpense, ExpenseWithSite } from '@/services/expenses';
import { MaterialItem } from '@/types/dashboard';
import { MaterialMovementRow } from '@/types/database';
import { toast } from '@/lib/toast';

import DateTimePicker from 'react-native-ui-datepicker';
import dayjs from 'dayjs';
import { datePickerStyles } from '@/constants/datePickerTheme';

import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { EntityActionMenu } from '@/components/actions/EntityActionMenu';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { Money } from '@/components/ui/Money';
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { parseAppError } from '@/lib/errorHandler';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Colors, Spacing, Typography, Radius, Shadows, IconSizes } from '@/constants/theme';

type SiteTab = 'overview' | 'materials' | 'labor' | 'rates' | 'cost';

function formatDateHuman(dateStr: string) {
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' });
}

function getTodayStr() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getYesterdayStr() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDateDisplay(dateStr: string) {
  const today = getTodayStr();
  const yesterday = getYesterdayStr();
  if (dateStr === today) return `Today • ${formatDateHuman(dateStr)}`;
  if (dateStr === yesterday) return `Yesterday • ${formatDateHuman(dateStr)}`;
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
}

export default function SiteDetailsScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();

  // Core Data Hooks
  const { site, loading, error, isOffline, isCached, lastUpdated, refetch: refetchSite } = useSiteDetails(id);
  const { materials, loading: materialsLoading, refetch: refetchMaterials } = useMaterials(id);
  const { budgetSummary, loading: budgetLoading, refetch: refetchBudget } = useSiteBudget(id);
  const { expenses: siteExpenses, refetch: refetchExpenses } = useExpenses(id);
  const { transactions: cashTransactions, summary: cashSummary } = useCashBook(id);

  // Active Tab
  const [activeTab, setActiveTab] = useState<SiteTab>('overview');
  const [photoSheetVisible, setPhotoSheetVisible] = useState(false);
  const [photoPreviewVisible, setPhotoPreviewVisible] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [materialSubTab, setMaterialSubTab] = useState<'stock' | 'history'>('stock');
  const [materialMovements, setMaterialMovements] = useState<MaterialMovementRow[]>([]);

  useEffect(() => {
    if (!id) return;
    getMaterialMovements(id).then(setMaterialMovements).catch(() => {});
  }, [id, materials]);

  const siteStockList = useMemo(
    () => computeSiteStockSummary(materials, materialMovements),
    [materials, materialMovements]
  );

  // Labor Hooks & State
  const {
    labor,
    loading: laborLoading,
    refetch: refetchLabor,
    addLabor,
    editLabor,
    getRecentRates,
    selectedDate,
    setSelectedDate,
  } = useSiteLabor(id);

  // Labour Attendance State (Supports all worker roles)
  const [isEditingAttendance, setIsEditingAttendance] = useState(false);
  const [isSavingAttendance, setIsSavingAttendance] = useState(false);
  const [workerCounts, setWorkerCounts] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    WORKER_ROLES.forEach((r) => { init[r.key] = '0'; });
    return init;
  });

  const [workerRates, setWorkerRates] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    WORKER_ROLES.forEach((r) => { init[r.key] = String(r.defaultRate); });
    return init;
  });

  const [workerShiftCounts, setWorkerShiftCounts] = useState<LaborShiftDraft>({});
  const [modalTrade, setModalTrade] = useState<TradeKey>('masonry');
  const [modalShift, setModalShift] = useState<ShiftOptionValue>('1');
  const [rateEditorRoleKey, setRateEditorRoleKey] = useState<string | null>(null);
  const [editingRates, setEditingRates] = useState<Record<string, boolean>>({});
  const rateInputRefs = useRef<Record<string, TextInput | null>>({});

  // Rates State & Modal
  const [showRatesModal, setShowRatesModal] = useState(false);
  const [isSavingRates, setIsSavingRates] = useState(false);
  const [cachedRecentRates, setCachedRecentRates] = useState<any | null>(null);



  // Operation Popups State
  const [showMaterialModal, setShowMaterialModal] = useState(false);
  const [editingMaterialId, setEditingMaterialId] = useState<string | null>(null);
  const [initialMaterialValues, setInitialMaterialValues] = useState<{
    name: string;
    category: string;
    quantity: string;
    unit: string;
    unitPrice: string;
  } | null>(null);
  const [matName, setMatName] = useState('');
  const [matCategory, setMatCategory] = useState('Cement');
  const [matQuantity, setMatQuantity] = useState('1');
  const [matUnit, setMatUnit] = useState('Bags');
  const [matUnitPrice, setMatUnitPrice] = useState('');
  const [isSavingMaterial, setIsSavingMaterial] = useState(false);

  const [showLabourModal, setShowLabourModal] = useState(false);
  const [targetedRoleKey, setTargetedRoleKey] = useState<string | null>(null);
  const [roleToDelete, setRoleToDelete] = useState<{ key: string; label: string } | null>(null);
  const [isDeletingRole, setIsDeletingRole] = useState(false);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);

  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [initialExpenseValues, setInitialExpenseValues] = useState<{
    title: string;
    amount: string;
    category: string;
    paymentStatus: 'Paid' | 'Pending';
  } | null>(null);
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expCategory, setExpCategory] = useState('Fuel');
  const [expPaymentStatus, setExpPaymentStatus] = useState<'Paid' | 'Pending'>('Paid');
  const [isSavingExpense, setIsSavingExpense] = useState(false);
  const [expenseToDelete, setExpenseToDelete] = useState<ExpenseWithSite | null>(null);
  const [isDeletingExpense, setIsDeletingExpense] = useState(false);

  // Material Search filter on Materials tab
  const [materialSearchQuery, setMaterialSearchQuery] = useState('');
  const [materialToDelete, setMaterialToDelete] = useState<MaterialItem | null>(null);
  const [isDeletingMaterial, setIsDeletingMaterial] = useState(false);

  // Site Delete & Status states
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);
  const [showCompleteConfirm, setShowCompleteConfirm] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDatePickerModal, setShowDatePickerModal] = useState(false);
  const [showDeleteSuccess, setShowDeleteSuccess] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletedSiteName, setDeletedSiteName] = useState('');
  const [isDeleted, setIsDeleted] = useState(false);

  // Load site-specific wage rates for defaults (isolated per site)
  useEffect(() => {
    let cancelled = false;
    if (id) {
      getRecentRates().then((res) => {
        if (!cancelled) {
          setCachedRecentRates(res ?? null);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [id, getRecentRates]);

  // Sync inputs when labor entry or modal changes
  useEffect(() => {
    if (showLabourModal || isEditingAttendance) return;
    const nextCounts: Record<string, string> = {};
    const nextRates: Record<string, string> = {};

    WORKER_ROLES.forEach((role) => {
      if (labor) {
        nextCounts[role.key] = readLaborShiftDraft(labor).counts[role.key];
        nextRates[role.key] = String(
          (labor as any)[role.rateKey] ??
          (cachedRecentRates as any)?.[role.rateKey] ??
          role.defaultRate
        );
      } else {
        nextCounts[role.key] = '0';
        nextRates[role.key] = String(
          (cachedRecentRates as any)?.[role.rateKey] ?? role.defaultRate
        );
      }
    });

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWorkerCounts(nextCounts);
    setWorkerShiftCounts(readLaborShiftDraft(labor).extras);
    setWorkerRates(nextRates);
  }, [labor, cachedRecentRates, selectedDate, showLabourModal, isEditingAttendance]);

  // Handle Date Navigation (restricted up to today)
  const changeDate = (days: number) => {
    const current = new Date(selectedDate);
    current.setDate(current.getDate() + days);
    const y = current.getFullYear();
    const m = String(current.getMonth() + 1).padStart(2, '0');
    const d = String(current.getDate()).padStart(2, '0');
    const nextDateStr = `${y}-${m}-${d}`;
    const todayStr = getTodayStr();
    if (days > 0 && nextDateStr > todayStr) {
      return;
    }
    setSelectedDate(nextDateStr);
    setIsEditingAttendance(false);
  };

  // Open & Close Labour Attendance Modal helpers
  const handleOpenLabourModal = (targetRoleKey?: string) => {
    setTargetedRoleKey(targetRoleKey || null);
    const nextCounts: Record<string, string> = {};
    const nextRates: Record<string, string> = {};

    WORKER_ROLES.forEach((role) => {
      if (labor) {
        nextCounts[role.key] = readLaborShiftDraft(labor).counts[role.key];
        nextRates[role.key] = String(
          (labor as any)[role.rateKey] ??
          (cachedRecentRates as any)?.[role.rateKey] ??
          role.defaultRate
        );
      } else {
        nextCounts[role.key] = '0';
        nextRates[role.key] = String(
          (cachedRecentRates as any)?.[role.rateKey] ?? role.defaultRate
        );
      }
    });

    setWorkerCounts(nextCounts);
    setWorkerShiftCounts(readLaborShiftDraft(labor).extras);
    setWorkerRates(nextRates);
    setEditingRates({});
    setRateEditorRoleKey(null);
    if (targetRoleKey) {
      const matchedTrade = LABOR_TRADES.find((t) => t.roleKeys.includes(targetRoleKey));
      if (matchedTrade) setModalTrade(matchedTrade.key);
    } else {
      setModalTrade('masonry');
    }
    setModalShift('1');
    setShowLabourModal(true);
  };

  const handleCloseLabourModal = () => {
    setTargetedRoleKey(null);
    setEditingRates({});
    setRateEditorRoleKey(null);
    setShowLabourModal(false);
  };

  const handleConfirmDeleteRole = async () => {
    if (!roleToDelete || !labor || isDeletingRole) return;
    setIsDeletingRole(true);
    try {
      const draft = readLaborShiftDraft(labor);
      const nextCounts = { ...draft.counts, [roleToDelete.key]: '0' };
      const nextExtras = { ...draft.extras };
      delete nextExtras[roleToDelete.key];
      const payload = buildLaborPayload(nextCounts, workerRates, nextExtras);
      await editLabor(labor.id, payload);
      toast.success('Worker Removed', `Removed ${roleToDelete.label} from today's attendance`);
      setRoleToDelete(null);
      await Promise.all([refetchLabor(), refetchBudget()]);
    } catch (err: any) {
      toast.error('Failed to remove worker', err?.message || 'Failed to remove worker');
    } finally {
      setIsDeletingRole(false);
    }
  };

  // Save Attendance
  const handleSaveAttendance = async () => {
    if (!id || isSavingAttendance) return;
    setIsSavingAttendance(true);
    try {
      const payload = buildLaborPayload(workerCounts, workerRates, workerShiftCounts);

      if (labor) {
        await editLabor(labor.id, payload);
      } else {
        await addLabor(payload);
      }

      setCachedRecentRates((prev: any) => ({
        ...prev,
        ...payload,
      }));

      setEditingRates({});
      setIsEditingAttendance(false);
      setShowLabourModal(false);
      const totalSavedWorkers = calculateRecordLaborCount(payload);
      toast.success(
        'Labor Attendance Saved',
        `${totalSavedWorkers} worker${totalSavedWorkers === 1 ? '' : 's'} recorded for ${dayjs(selectedDate).format('DD MMM')}`
      );
      await Promise.all([refetchLabor(), refetchBudget()]);
    } catch (err: any) {
      const message = String(err?.message || 'Failed to save daily labor');
      setAttendanceError(
        message.includes('Update the attendance database')
          ? 'Half-day and extra-shift attendance is not enabled yet. Please update the attendance setup and try again.'
          : message
      );
    } finally {
      setIsSavingAttendance(false);
    }
  };

  const toggleEditRate = (roleKey: string) => {
    setEditingRates((prev) => {
      const isNowEditing = !prev[roleKey];
      if (isNowEditing) {
        setTimeout(() => rateInputRefs.current[roleKey]?.focus(), 80);
      }
      return { ...prev, [roleKey]: isNowEditing };
    });
  };

  const attendanceDraft = useMemo(() => createLaborDraft(workerCounts, workerRates, workerShiftCounts), [workerCounts, workerRates, workerShiftCounts]);
  const modalTotalWorkers = calculateRecordLaborCount(attendanceDraft);
  const modalTotalWages = calculateRecordLaborCost(attendanceDraft);

  // Material Modal Handlers (Add & In-Place Edit)
  const resetMaterialForm = () => {
    setEditingMaterialId(null);
    setInitialMaterialValues(null);
    setMatName('');
    setMatCategory('Cement');
    setMatQuantity('1');
    setMatUnit('Bags');
    setMatUnitPrice('');
  };

  const handleOpenAddMaterialModal = () => {
    resetMaterialForm();
    setShowMaterialModal(true);
  };

  const handleOpenEditMaterialModal = (mat: MaterialItem) => {
    const rawName = (mat.name || '').trim();
    const rawCat = mat.category || 'Cement';
    const rawQty = String(mat.quantity || '1');
    const rawUnit = mat.unit || 'Bags';
    const rawPrice = mat.unitPrice ? String(mat.unitPrice) : '';

    setEditingMaterialId(mat.id);
    setMatName(rawName);
    setMatCategory(rawCat);
    setMatQuantity(rawQty);
    setMatUnit(rawUnit);
    setMatUnitPrice(rawPrice);
    setInitialMaterialValues({
      name: rawName,
      category: rawCat,
      quantity: rawQty,
      unit: rawUnit,
      unitPrice: rawPrice,
    });
    setShowMaterialModal(true);
  };

  const isMaterialFormChanged = useMemo(() => {
    if (!editingMaterialId || !initialMaterialValues) return true;
    const nameDiff = matName.trim() !== initialMaterialValues.name;
    const catDiff = matCategory !== initialMaterialValues.category;
    const unitDiff = matUnit !== initialMaterialValues.unit;

    const currentQty = parseFloat(matQuantity);
    const initialQty = parseFloat(initialMaterialValues.quantity);
    const qtyDiff =
      isNaN(currentQty) || isNaN(initialQty)
        ? matQuantity.trim() !== initialMaterialValues.quantity
        : currentQty !== initialQty || matQuantity.trim() !== initialMaterialValues.quantity;

    const currentPrice = parseFloat(matUnitPrice) || 0;
    const initialPrice = parseFloat(initialMaterialValues.unitPrice) || 0;
    const priceDiff =
      currentPrice !== initialPrice || matUnitPrice.trim() !== initialMaterialValues.unitPrice;

    return nameDiff || catDiff || unitDiff || qtyDiff || priceDiff;
  }, [editingMaterialId, initialMaterialValues, matName, matCategory, matQuantity, matUnit, matUnitPrice]);

  const isMaterialValid = useMemo(() => {
    const trimmed = matName.trim();
    const qty = parseFloat(matQuantity);
    return trimmed.length > 0 && !isNaN(qty) && qty > 0;
  }, [matName, matQuantity]);

  const isSaveMaterialDisabled = useMemo(() => {
    if (isSavingMaterial) return true;
    if (!isMaterialValid) return true;
    if (editingMaterialId && !isMaterialFormChanged) return true;
    return false;
  }, [isSavingMaterial, isMaterialValid, editingMaterialId, isMaterialFormChanged]);

  const handleSaveMaterialModal = async () => {
    if (!id || !site) return;
    const nameTrimmed = matName.trim();
    if (!nameTrimmed) {
      Alert.alert('Validation Error', 'Please enter a material name');
      return;
    }
    const qty = parseFloat(matQuantity);
    if (isNaN(qty) || qty <= 0) {
      Alert.alert('Validation Error', 'Please enter a valid quantity');
      return;
    }
    const price = parseFloat(matUnitPrice) || 0;
    const total = qty * price;

    setIsSavingMaterial(true);
    try {
      if (editingMaterialId) {
        await updateMaterial(editingMaterialId, {
          site_id: site.id,
          name: nameTrimmed,
          category: matCategory,
          quantity: qty,
          unit: matUnit,
          unit_price: price,
          total_cost: total,
        });
        setShowMaterialModal(false);
        resetMaterialForm();
        toast.success(
          'Material Updated',
          `${qty} ${matUnit} of ${nameTrimmed} (₹${total.toLocaleString('en-IN')})`
        );
      } else {
        await createMaterial({
          site_id: site.id,
          name: nameTrimmed,
          category: matCategory,
          quantity: qty,
          unit: matUnit,
          status: 'Available',
          received: qty,
          used: 0,
          unit_price: price,
          total_cost: total,
          created_at: dayjs(selectedDate).toISOString(),
        });
        setShowMaterialModal(false);
        resetMaterialForm();
        toast.success(
          'Material Added',
          `${qty} ${matUnit} of ${nameTrimmed} (₹${total.toLocaleString('en-IN')})`
        );
      }
      await Promise.all([refetchMaterials(), refetchBudget()]);
    } catch (err: any) {
      Alert.alert('Error', err?.message || (editingMaterialId ? 'Failed to update material' : 'Failed to add material'));
    } finally {
      setIsSavingMaterial(false);
    }
  };


  // Expense Modal Handlers (Add & In-Place Edit)
  const resetExpenseForm = () => {
    setEditingExpenseId(null);
    setInitialExpenseValues(null);
    setExpTitle('');
    setExpAmount('');
    setExpCategory('Fuel');
    setExpPaymentStatus('Paid');
  };

  const handleOpenAddExpenseModal = () => {
    resetExpenseForm();
    setShowExpenseModal(true);
  };

  const handleOpenEditExpenseModal = (exp: ExpenseWithSite) => {
    const rawTitle = (exp.title || exp.notes || exp.category || '').trim();
    const rawAmount = exp.amount ? String(exp.amount) : '';
    const rawCategory = exp.category || 'Fuel';
    const rawStatus = (exp.payment_status as any) === 'Pending' ? 'Pending' : 'Paid';

    setEditingExpenseId(exp.id);
    setExpTitle(rawTitle);
    setExpAmount(rawAmount);
    setExpCategory(rawCategory);
    setExpPaymentStatus(rawStatus);
    setInitialExpenseValues({
      title: rawTitle,
      amount: rawAmount,
      category: rawCategory,
      paymentStatus: rawStatus,
    });
    setShowExpenseModal(true);
  };

  const isExpenseFormChanged = useMemo(() => {
    if (!editingExpenseId || !initialExpenseValues) return true;
    const titleDiff = expTitle.trim() !== initialExpenseValues.title;
    const catDiff = expCategory !== initialExpenseValues.category;
    const statusDiff = expPaymentStatus !== initialExpenseValues.paymentStatus;

    const currentAmount = parseFloat(expAmount);
    const initialAmount = parseFloat(initialExpenseValues.amount);
    const amountDiff =
      isNaN(currentAmount) || isNaN(initialAmount)
        ? expAmount.trim() !== initialExpenseValues.amount
        : currentAmount !== initialAmount || expAmount.trim() !== initialExpenseValues.amount;

    return titleDiff || catDiff || statusDiff || amountDiff;
  }, [editingExpenseId, initialExpenseValues, expTitle, expAmount, expCategory, expPaymentStatus]);

  const isExpenseValid = useMemo(() => {
    const trimmed = expTitle.trim();
    const amt = parseFloat(expAmount);
    return trimmed.length > 0 && !isNaN(amt) && amt > 0;
  }, [expTitle, expAmount]);

  const isSaveExpenseDisabled = useMemo(() => {
    if (isSavingExpense) return true;
    if (!isExpenseValid) return true;
    if (editingExpenseId && !isExpenseFormChanged) return true;
    return false;
  }, [isSavingExpense, isExpenseValid, editingExpenseId, isExpenseFormChanged]);

  const handleSaveExpenseModal = async () => {
    if (!id || !site) return;
    const titleTrimmed = expTitle.trim();
    if (!titleTrimmed) {
      Alert.alert('Validation Error', 'Please enter an expense title / description');
      return;
    }
    const amt = parseFloat(expAmount);
    if (isNaN(amt) || amt <= 0) {
      Alert.alert('Validation Error', 'Please enter a valid amount');
      return;
    }

    setIsSavingExpense(true);
    try {
      if (editingExpenseId) {
        await updateExpense(editingExpenseId, {
          site_id: site.id,
          title: titleTrimmed,
          amount: amt,
          category: expCategory,
          payment_status: expPaymentStatus,
        });
        setShowExpenseModal(false);
        resetExpenseForm();
        toast.success(
          'Expense Updated',
          `₹${amt.toLocaleString('en-IN')} • ${titleTrimmed}`
        );
      } else {
        await createExpense({
          site_id: site.id,
          title: titleTrimmed,
          amount: amt,
          category: expCategory,
          expense_date: selectedDate,
          payment_method: 'Cash',
          payment_status: expPaymentStatus,
          notes: '',
        });
        setShowExpenseModal(false);
        resetExpenseForm();
        toast.success(
          'Expense Added',
          `₹${amt.toLocaleString('en-IN')} • ${titleTrimmed}`
        );
      }
      await Promise.all([refetchExpenses(), refetchBudget()]);
    } catch (err: any) {
      Alert.alert('Error', err?.message || (editingExpenseId ? 'Failed to update expense' : 'Failed to add expense'));
    } finally {
      setIsSavingExpense(false);
    }
  };


  const handleConfirmDeleteExpense = async () => {
    if (!expenseToDelete) return;
    setIsDeletingExpense(true);
    try {
      await softDeleteExpense(expenseToDelete.id);
      setExpenseToDelete(null);
      setShowExpenseModal(false);
      resetExpenseForm();
      toast.success('Expense Deleted', 'Expense removed successfully');
      await Promise.all([refetchExpenses(), refetchBudget()]);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to delete expense');
    } finally {
      setIsDeletingExpense(false);
    }
  };

  // Open Rates Modal with this site's configured rates
  const handleOpenRatesModal = () => {
    const nextRates: Record<string, string> = {};
    WORKER_ROLES.forEach((role) => {
      const r =
        (cachedRecentRates as any)?.[role.rateKey] ??
        (labor as any)?.[role.rateKey] ??
        role.defaultRate;
      nextRates[role.key] = String(r);
    });
    setWorkerRates(nextRates);
    setShowRatesModal(true);
  };

  // Save Rates - Updates rates exclusively for THIS site
  const handleSaveRates = async () => {
    if (!id || !site || isSavingRates) return;
    setIsSavingRates(true);
    try {
      const payload: Record<string, number> = {};
      WORKER_ROLES.forEach((role) => {
        const r = Number(workerRates[role.key] || '0');
        if (!Number.isFinite(r) || r < 0) throw new Error(`${role.label}: enter a valid rate per shift.`);
        payload[role.rateKey] = r;
      });

      // 1. Persist site-specific rate master for THIS site only
      await saveSiteWageRates(id, payload);

      // 2. Also update currently active labor entry if present, or create placeholder
      if (labor) {
        await editLabor(labor.id, payload);
      } else {
        const insertPayload: any = { ...payload };
        WORKER_ROLES.forEach((role) => {
          insertPayload[role.countKey] = 0;
        });
        await addLabor(insertPayload);
      }

      setCachedRecentRates((prev: any) => ({
        ...prev,
        ...payload,
      }));

      setShowRatesModal(false);
      toast.success(
        'Site Rates Updated',
        `Labour wage rates updated for ${site.name}`
      );
      await Promise.all([refetchLabor(), refetchBudget()]);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to update rates');
    } finally {
      setIsSavingRates(false);
    }
  };

  // Delete Material
  const handleConfirmDeleteMaterial = async () => {
    if (!materialToDelete) return;
    setIsDeletingMaterial(true);
    try {
      await softDeleteMaterial(materialToDelete.id);
      setMaterialToDelete(null);
      setShowMaterialModal(false);
      resetMaterialForm();
      toast.success('Material Deleted', 'Material removed successfully');
      await Promise.all([refetchMaterials(), refetchBudget()]);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to delete material');
    } finally {
      setIsDeletingMaterial(false);
    }
  };

  // Delete Site
  const handleDeleteConfirm = async () => {
    if (!site) return;
    setIsDeleting(true);
    const siteName = site.name;
    setDeletedSiteName(siteName);
    try {
      setIsDeleted(true);
      await softDeleteSite(site.id);
      setShowConfirmDelete(false);
      setIsDeleting(false);
      setShowDeleteSuccess(true);
    } catch (err) {
      setIsDeleting(false);
      setIsDeleted(false);
      const msg = err instanceof Error ? err.message : 'Failed to delete site.';
      setDeleteError(msg);
    }
  };

  const handleDeleteSuccessClose = () => {
    setShowDeleteSuccess(false);
    if (from === 'home') {
      router.replace('/(app)');
    } else {
      router.replace('/(app)/sites');
    }
  };

  // Toggle Site Status (Mark Completed / Reopen)
  const handleToggleSiteStatus = async (newStatus: 'Completed' | 'In Progress') => {
    if (!site || !id) return;
    setIsUpdatingStatus(true);
    try {
      await updateSite(id, { status: newStatus });
      setShowCompleteConfirm(false);
      if (newStatus === 'Completed') {
        toast.success(
          'Site Completed',
          `"${site.name}" has been marked as completed.`
        );
      } else {
        toast.success(
          'Site Reopened',
          `"${site.name}" is now marked as active.`
        );
      }
      await refetchSite();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to update site status');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  // Computed Values
  const filteredMaterials = useMemo(() => {
    if (!materialSearchQuery.trim()) return materials;
    const q = materialSearchQuery.toLowerCase();
    return materials.filter(
      (m) => m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q)
    );
  }, [materials, materialSearchQuery]);

  const totalSiteExpenses = useMemo(
    () => siteExpenses.reduce((sum, e) => sum + e.amount, 0),
    [siteExpenses]
  );
  const pendingSiteExpenses = useMemo(
    () => siteExpenses.filter((e) => e.payment_status === 'Pending').reduce((sum, e) => sum + e.amount, 0),
    [siteExpenses]
  );

  const totalMaterialValue = useMemo(
    () => materials.reduce((sum, m) => sum + m.totalCost, 0),
    [materials]
  );
  const lowStockCount = useMemo(
    () => materials.filter((m) => m.status === 'Low Stock' || m.status === 'Out of Stock').length,
    [materials]
  );

  const todayWorkersCount = useMemo(() => {
    if (!labor) return 0;
    return calculateRecordLaborCount(labor);
  }, [labor]);

  const todayLaborCost = useMemo(() => {
    if (!labor) return 0;
    return calculateRecordLaborCost(labor);
  }, [labor]);


  const selectedDateExpenses = useMemo(() => {
    return siteExpenses.filter((e) => {
      if (!e.expense_date) return false;
      return e.expense_date.startsWith(selectedDate);
    });
  }, [siteExpenses, selectedDate]);

  const selectedDateExpenseTotal = useMemo(() => {
    return selectedDateExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);
  }, [selectedDateExpenses]);

  const selectedDateMaterials = useMemo(() => {
    return materials.filter((m) => {
      const dateStr = m.createdAt || m.lastUpdated;
      if (!dateStr) return false;
      if (dateStr.startsWith(selectedDate)) return true;
      try {
        return dayjs(dateStr).format('YYYY-MM-DD') === selectedDate;
      } catch {
        return false;
      }
    });
  }, [materials, selectedDate]);

  const selectedDateMaterialTotal = useMemo(() => {
    return selectedDateMaterials.reduce((sum, m) => sum + (m.totalCost || 0), 0);
  }, [selectedDateMaterials]);

  const dailyTotalSpend = useMemo(() => {
    return todayLaborCost + selectedDateMaterialTotal + selectedDateExpenseTotal;
  }, [todayLaborCost, selectedDateMaterialTotal, selectedDateExpenseTotal]);

  const materialEntryTotal = (parseFloat(matQuantity) || 0) * (parseFloat(matUnitPrice) || 0);
  const editingMaterialTotal = editingMaterialId
    ? selectedDateMaterials.find((item) => item.id === editingMaterialId)?.totalCost || 0
    : 0;
  const projectedMaterialDailyTotal = Math.max(0, dailyTotalSpend - editingMaterialTotal + materialEntryTotal);

  const expenseEntryTotal = parseFloat(expAmount) || 0;
  const editingExpenseTotal = editingExpenseId
    ? selectedDateExpenses.find((item) => item.id === editingExpenseId)?.amount || 0
    : 0;
  const projectedExpenseDailyTotal = Math.max(0, dailyTotalSpend - editingExpenseTotal + expenseEntryTotal);
  const projectedLabourDailyTotal = Math.max(0, dailyTotalSpend - todayLaborCost + modalTotalWages);

  const pathname = usePathname();
  const handleBack = useCallback(() => {
    if (from === 'home') {
      router.replace('/(app)');
    } else {
      navigateBack(router, pathname);
    }
  }, [from, pathname]);

  useEffect(() => {
    const onBackPress = () => {
      if (from === 'home') {
        router.replace('/(app)');
        return true;
      }
      if (router.canGoBack()) {
        return false;
      }
      navigateBack(router, pathname);
      return true;
    };

    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [from, pathname]);

  if (isDeleted && showDeleteSuccess) {
    return (
      <ScreenWrapper>
        <SuccessDialog
          visible={showDeleteSuccess}
          title="Site Deleted"
          message={`"${deletedSiteName || 'Site'}" has been removed from active projects.`}
          buttonText="Done"
          onClose={handleDeleteSuccessClose}
        />
      </ScreenWrapper>
    );
  }

  if (loading) {
    return (
      <ScreenWrapper>
        <ScreenHeader title="Loading..." showBack onBack={handleBack} />
        <View style={styles.loadingContainer}>
          <LoadingSkeleton type="card" height={100} />
          <LoadingSkeleton type="card" height={160} />
          <View style={styles.flexRow}>
            <LoadingSkeleton type="card" height={120} width="48%" />
            <LoadingSkeleton type="card" height={120} width="48%" />
          </View>
        </View>
      </ScreenWrapper>
    );
  }

  if (!site || error) {
    if (!site && (isOffline || (error && parseAppError(error).isNetworkError))) {
      return (
        <ScreenWrapper>
          <ScreenHeader title="Offline" showBack onBack={handleBack} />
          <NoInternetScreen onRetry={refetchSite} />
        </ScreenWrapper>
      );
    }
    const parsed = error ? parseAppError(error) : { title: 'Site not found', message: 'The requested site could not be found.' };
    return (
      <ScreenWrapper>
        <ScreenHeader title={parsed.title} showBack onBack={handleBack} />
        <View style={styles.errorContainer}>
          <ErrorState
            title={parsed.title}
            message={parsed.message}
            onRetry={refetchSite}
            retryLabel="Retry"
          />
        </View>
      </ScreenWrapper>
    );
  }

  return (
    <ScreenWrapper>
      {/* Top Header */}
      <ScreenHeader
        title={site.name}
        subtitle={
          site.status === 'Completed'
            ? `Completed • ${site.type} • ${site.location}`
            : `${site.type} • ${site.location}`
        }
        showBack
        onBack={handleBack}
        actionButton={
          <EntityActionMenu
            title={site.name}
            subtitle={`${site.type} • ${site.location}`}
            onEdit={() => router.push({ pathname: '/(app)/sites/edit', params: { id: site.id } })}
            onDelete={() => setShowConfirmDelete(true)}
            editLabel="Edit Site"
            deleteLabel="Delete Site"
            customActions={[
              site.status === 'Completed'
                ? {
                    key: 'reopen',
                    label: 'Reopen Site (Active)',
                    icon: <RotateCcw size={16} color={Colors.light.brand} />,
                    onPress: () => handleToggleSiteStatus('In Progress'),
                  }
                : {
                    key: 'complete',
                    label: 'Mark as Completed',
                    icon: <CheckCircle2 size={16} color={Colors.light.success} />,
                    onPress: () => setShowCompleteConfirm(true),
                  },
            ]}
          />
        }
      />

      {isCached && (
        <OfflineIndicator
          lastUpdated={lastUpdated}
          onRetry={refetchSite}
          style={{ marginHorizontal: Spacing.md, marginTop: Spacing.sm }}
        />
      )}

      {/* 4-Tab Site Navigation Bar (Overview | Labour | Materials | Expenses) */}
      <View style={styles.siteTabBar}>
        {(
          [
            { key: 'overview', label: 'Overview' },
            { key: 'labor', label: 'Labour' },
            { key: 'materials', label: 'Materials' },
            { key: 'cost', label: 'Expenses' },
          ] as { key: SiteTab; label: string }[]
        ).map((tab) => {
          const isActive = activeTab === tab.key || (tab.key === 'labor' && activeTab === 'rates');
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              onPress={() => setActiveTab(tab.key)}
              style={[styles.siteTabItem, isActive && styles.siteTabItemActive]}
            >
              <Text style={[styles.siteTabText, isActive && styles.siteTabTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {activeTab === 'rates' && (
          <Pressable style={styles.backToOverviewBtn} onPress={() => setActiveTab('overview')}>
            <ArrowLeft size={14} color={Colors.light.brand} />
            <Text style={styles.backToOverviewText}>Back to Overview</Text>
          </Pressable>
        )}

        {activeTab === 'overview' && (
          <>
            {/* Completion Banner & Action */}
            {site.status === 'Completed' ? (
              <View style={styles.completedBannerCard}>
                <View style={styles.completedBannerLeft}>
                  <View style={styles.completedBannerIconWrap}>
                    <CheckCircle2 size={20} color={Colors.light.success} />
                  </View>
                  <View style={styles.completedBannerTextWrap}>
                    <Text style={styles.completedBannerTitle}>Project Completed</Text>
                    <Text style={styles.completedBannerSub}>
                      This site is finished and closed from active operations.
                    </Text>
                  </View>
                </View>
                <Pressable
                  style={styles.reopenButton}
                  onPress={() => handleToggleSiteStatus('In Progress')}
                  disabled={isUpdatingStatus}
                >
                  <RotateCcw size={13} color={Colors.light.success} />
                  <Text style={styles.reopenButtonText}>Reopen</Text>
                </Pressable>
              </View>

            ) : null
            }

            {/* Site Cover Image Card (16:9) */}
            <View style={styles.heroBannerCard}>
              {site.coverImagePath || site.imageUrl ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="View site cover photo"
                  onPress={() => setPhotoPreviewVisible(true)}
                  style={styles.heroBannerMediaWrap}
                >
                  <SiteCoverImage
                    coverImagePath={site.coverImagePath}
                    fallbackUrl={site.imageUrl}
                    containerStyle={styles.heroBannerImg}
                  />
                  <View style={styles.heroOverlayBottom}>
                    <Text style={styles.heroOverlayTitle} numberOfLines={1}>
                      {site.name}
                    </Text>
                    <Text style={styles.heroOverlaySub} numberOfLines={1}>
                      {site.type} Project
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Change site cover photo"
                    onPress={(e) => {
                      e.stopPropagation();
                      setPhotoSheetVisible(true);
                    }}
                    style={styles.heroCameraBtn}
                    hitSlop={8}
                  >
                    <Camera size={16} color={Colors.light.onPrimary} />
                  </Pressable>
                </Pressable>
              ) : (
                <View style={styles.heroBannerPlaceholder}>
                  <View style={styles.heroBannerIconCircle}>
                    <Building2 size={32} color={Colors.light.brand} strokeWidth={1.8} />
                  </View>
                  <Text style={styles.heroBannerTitle}>{site.name}</Text>
                  <Text style={styles.heroBannerSub}>{site.type} Project</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Add site cover photo"
                    onPress={() => setPhotoSheetVisible(true)}
                    style={({ pressed }) => [styles.addPhotoChip, pressed && { opacity: 0.78 }]}
                  >
                    <Camera size={14} color={Colors.light.onPrimary} />
                    <Text style={styles.addPhotoChipText}>Add Photo</Text>
                  </Pressable>
                </View>
              )}
              {uploadingCover && (
                <View style={styles.heroUploadingOverlay}>
                  <ActivityIndicator size="small" color={Colors.light.onPrimary} />
                  <Text style={styles.heroUploadingText}>Updating photo...</Text>
                </View>
              )}
            </View>

            {/* Site Info Key-Value Card */}
            <View style={styles.infoKvCard}>
              <View style={styles.infoKvRow}>
                <View style={styles.infoKvLabelWrap}>
                  <MapPin size={15} color={Colors.light.brand} />
                  <Text style={styles.infoKvLabel}>Location</Text>
                </View>
                <Text style={styles.infoKvColon}>:</Text>
                <Text style={styles.infoKvValue} numberOfLines={1}>{site.location || 'N/A'}</Text>
              </View>

              <View style={styles.infoKvRow}>
                <View style={styles.infoKvLabelWrap}>
                  <Calendar size={15} color={Colors.light.brand} />
                  <Text style={styles.infoKvLabel}>Start Date</Text>
                </View>
                <Text style={styles.infoKvColon}>:</Text>
                <Text style={styles.infoKvValue}>{site.startDate || 'Not set'}</Text>
              </View>

              <View style={styles.infoKvRow}>
                <View style={styles.infoKvLabelWrap}>
                  <CalendarIcon size={15} color={Colors.light.brand} />
                  <Text style={styles.infoKvLabel}>Expected End</Text>
                </View>
                <Text style={styles.infoKvColon}>:</Text>
                <Text style={styles.infoKvValue}>{site.expectedCompletion || 'Not set'}</Text>
              </View>

              <View style={[styles.infoKvRow, { borderBottomWidth: 0 }]}>
                <View style={styles.infoKvLabelWrap}>
                  <CheckCircle2 size={15} color={Colors.light.brand} />
                  <Text style={styles.infoKvLabel}>Status</Text>
                </View>
                <Text style={styles.infoKvColon}>:</Text>
                <View style={styles.infoKvStatusWrap}>
                  <StatusBadge status={site.status} />
                </View>
              </View>
            </View>

            {/* Financial Summary & Cost Breakdown Circle Graph */}
            {budgetSummary && (
              <View style={[styles.section, { marginTop: Spacing.sm }]}>
                <View style={[styles.sectionHeaderRow, { marginBottom: Spacing.sm }]}>
                  <Text style={styles.sectionTitle}>Project Budget</Text>
                </View>
                <View style={styles.financeCard}>
                  <View style={styles.financeTop}>
                    <View style={styles.financeMain}>
                      <Text style={styles.financeMainLabel}>Total Budget</Text>
                      <Money amount={budgetSummary.totalBudget} style={styles.financeMainValue} />
                    </View>
                    <View style={[styles.financeMain, { alignItems: 'flex-end' }]}>
                      <Text style={styles.financeMainLabel}>Remaining</Text>
                      <Money amount={budgetSummary.remainingBudget} style={styles.financeMainValueHighlight} />
                    </View>
                  </View>
                  {budgetLoading ? <LoadingSkeleton type="card" height={148} /> : <SiteSpendingChart
                    materialCost={budgetSummary.materialCost}
                    laborCost={budgetSummary.laborCost}
                    expenseCost={budgetSummary.expenseCost}
                    onSelect={setActiveTab}
                  />}
                </View>
              </View>
            )}

            <View style={{ marginTop: Spacing.md }}>
              <Button
                title="View Full Report"
                onPress={() => router.push({ pathname: '/(app)/reports', params: { siteId: site.id } } as never)}
                icon={<ArrowRight size={16} color={Colors.light.onPrimary} />}
              />
            </View>

          </>
        )}

        {/* ========================================================================= */}
        {/* TAB 2: MATERIALS */}
        {/* ========================================================================= */}
        {activeTab === 'materials' && (
          <View style={styles.tabContent}>
            {/* Stock | Purchase History Sub-Tabs */}
            <View style={styles.matSubTabBar}>
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: materialSubTab === 'stock' }}
                onPress={() => setMaterialSubTab('stock')}
                style={[styles.matSubTabItem, materialSubTab === 'stock' && styles.matSubTabItemActive]}
              >
                <Text style={[styles.matSubTabText, materialSubTab === 'stock' && styles.matSubTabTextActive]}>
                  Stock
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: materialSubTab === 'history' }}
                onPress={() => setMaterialSubTab('history')}
                style={[styles.matSubTabItem, materialSubTab === 'history' && styles.matSubTabItemActive]}
              >
                <Text style={[styles.matSubTabText, materialSubTab === 'history' && styles.matSubTabTextActive]}>
                  Purchase History
                </Text>
              </Pressable>
            </View>

            {materialsLoading ? (
              <LoadingSkeleton type="card" height={160} />
            ) : materialSubTab === 'stock' ? (
              siteStockList.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Boxes size={40} color={Colors.light.textMuted} />
                  <Text style={styles.emptyTitle}>No material stock yet</Text>
                  <Text style={styles.emptySub}>
                    Record your first material purchase for {site.name}.
                  </Text>
                </View>
              ) : (
                <View style={styles.matStockList}>
                  {siteStockList.map((item) => (
                    <Pressable
                      key={item.key}
                      style={styles.matStockCard}
                      onPress={() =>
                        router.push({ pathname: '/(app)/materials', params: { siteId: site.id } } as never)
                      }
                    >
                      <View style={styles.matStockThumb}>
                        <Package size={24} color={Colors.light.brand} />
                      </View>
                      <View style={styles.matStockInfo}>
                        <Text style={styles.matStockName} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <View style={styles.matStockPill}>
                          <Text style={styles.matStockPillText}>
                            Stock : {item.availableQuantity} {item.unit}
                          </Text>
                        </View>
                      </View>
                    </Pressable>
                  ))}
                </View>
              )
            ) : (
              <>
                <View style={styles.searchRow}>
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Search purchases by name or category..."
                    placeholderTextColor={Colors.light.textMuted}
                    value={materialSearchQuery}
                    onChangeText={setMaterialSearchQuery}
                  />
                  {materialSearchQuery.length > 0 && (
                    <Pressable onPress={() => setMaterialSearchQuery('')} style={styles.clearSearchBtn}>
                      <X size={16} color={Colors.light.textMuted} />
                    </Pressable>
                  )}
                </View>

                {filteredMaterials.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Boxes size={40} color={Colors.light.textMuted} />
                    <Text style={styles.emptyTitle}>No matching purchases</Text>
                    <Text style={styles.emptySub}>
                      Add a purchase or adjust your search query.
                    </Text>
                  </View>
                ) : (
                  filteredMaterials.map((mat) => (
                    <Pressable
                      key={mat.id}
                      style={styles.itemCard}
                      onPress={() => handleOpenEditMaterialModal(mat)}
                    >
                      <View style={styles.itemCardHeader}>
                        <View style={styles.itemCardTitleWrap}>
                          <Text style={styles.itemTitle}>{mat.name}</Text>
                          <Text style={styles.itemCategory}>
                            {mat.category} • {mat.purchaseDate || mat.lastUpdated}
                          </Text>
                        </View>
                        <Money amount={mat.totalCost} style={styles.itemMetricValueHighlight} />
                      </View>

                      <View style={styles.itemMetricsRow}>
                        <View style={styles.itemMetricCol}>
                          <Text style={styles.itemMetricLabel}>Quantity</Text>
                          <Text style={styles.itemMetricValue}>
                            {mat.quantity} {mat.unit}
                          </Text>
                        </View>
                        <View style={styles.itemMetricCol}>
                          <Text style={styles.itemMetricLabel}>Unit Rate</Text>
                          <Text style={styles.itemMetricValue}>₹{mat.unitPrice} / {mat.unit}</Text>
                        </View>
                      </View>

                      <View style={styles.itemCardActions}>
                        <Pressable
                          style={styles.itemActionBtn}
                          onPress={(e) => {
                            e.stopPropagation();
                            handleOpenEditMaterialModal(mat);
                          }}
                        >
                          <Pencil size={14} color={Colors.light.primary} />
                          <Text style={styles.itemActionText}>Edit</Text>
                        </Pressable>
                        <Pressable
                          style={styles.itemActionBtn}
                          onPress={(e) => {
                            e.stopPropagation();
                            setMaterialToDelete(mat);
                          }}
                        >
                          <Trash2 size={14} color={Colors.light.error} />
                          <Text style={[styles.itemActionText, { color: Colors.light.error }]}>Delete</Text>
                        </Pressable>
                      </View>
                    </Pressable>
                  ))
                )}
              </>
            )}

            <Button
              title="Add Purchase"
              onPress={handleOpenAddMaterialModal}
              icon={<ShoppingCart size={16} color={Colors.light.onPrimary} />}
            />
          </View>
        )}

        {/* ========================================================================= */}
        {/* TAB 3: LABOUR */}
        {/* ========================================================================= */}
        {activeTab === 'labor' && (
          <View style={styles.tabContent}>
            {/* Date Selector */}
            <View style={styles.dateSelectorCard}>
              <Pressable onPress={() => changeDate(-1)} style={styles.dateNavBtn}>
                <ChevronLeft size={IconSizes.md} color={Colors.light.text} />
              </Pressable>
              <Pressable onPress={() => setShowDatePickerModal(true)} style={styles.dateDisplayWrap}>
                <CalendarIcon size={16} color={Colors.light.brand} style={{ marginRight: 6 }} />
                <Text style={styles.dateDisplayText}>
                  {selectedDate === getTodayStr() ? 'Today • ' : ''}
                  {formatDateHuman(selectedDate)}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => changeDate(1)}
                style={[styles.dateNavBtn, selectedDate >= getTodayStr() && styles.dateNavBtnDisabled]}
                disabled={selectedDate >= getTodayStr()}
              >
                <ChevronRight
                  size={IconSizes.md}
                  color={selectedDate >= getTodayStr() ? Colors.light.textMuted : Colors.light.text}
                />
              </Pressable>
            </View>

            {laborLoading ? (
              <LoadingSkeleton type="card" height={200} />
            ) : (
              <>
                {/* Category | Count | Amount Table */}
                <View style={styles.labourTableCard}>
                  <View style={styles.labourTableHeader}>
                    <Text style={[styles.labourTh, { flex: 1.4 }]}>Category</Text>
                    <Text style={[styles.labourTh, { flex: 0.7, textAlign: 'center' }]}>Count</Text>
                    <Text style={[styles.labourTh, { flex: 1, textAlign: 'right' }]}>Amount</Text>
                  </View>

                  {todayWorkersCount === 0 ? (
                    <View style={styles.labourEmptyRow}>
                      <Users size={26} color={Colors.light.textMuted} />
                      <Text style={styles.labourEmptyText}>
                        No attendance recorded for {formatDateHuman(selectedDate)}
                      </Text>
                    </View>
                  ) : (
                    WORKER_ROLES.map((role) => {
                      const count = Number((labor as any)?.[role.countKey] ?? 0);
                      if (count === 0) return null;
                      const rate =
                        (labor as any)?.[role.rateKey] ??
                        (cachedRecentRates as any)?.[role.rateKey] ??
                        role.defaultRate;
                      const amt = getRecordRoleShifts(labor, role.key) * rate;
                      return (
                        <View key={role.key} style={styles.labourTableRow}>
                          <View style={{ flex: 1.4 }}>
                            <Text style={styles.labourTdTitle}>{role.label}</Text>
                            <Text style={styles.labourTdSub}>
                              {getLaborShiftSummary(labor, role.key)}
                            </Text>
                          </View>
                          <Text style={[styles.labourTdCount, { flex: 0.7 }]}>{count}</Text>
                          <Money amount={amt} style={[styles.labourTdAmount, { flex: 1 }]} />
                        </View>
                      );
                    })
                  )}

                  <View style={styles.labourTableFooter}>
                    <Text style={[styles.labourTotalLabel, { flex: 1.4 }]}>Total</Text>
                    <Text style={[styles.labourTotalCount, { flex: 0.7 }]}>{todayWorkersCount}</Text>
                    <Money amount={todayLaborCost} style={[styles.labourTotalAmount, { flex: 1 }]} />
                  </View>
                </View>

                {/* Primary + Add / Edit Attendance Button (opens popup modal) */}
                <Button
                  title={todayWorkersCount > 0 ? 'Edit Attendance' : 'Add Attendance'}
                  onPress={() => handleOpenLabourModal()}
                  icon={<Plus size={16} color={Colors.light.onPrimary} />}
                />

                {/* Secondary Weekly Salary Button */}
                <Button
                  title="Weekly Salary Report"
                  variant="outline"
                  onPress={() =>
                    router.push({
                      pathname: '/(app)/labor/weekly',
                      params: { siteId: site.id },
                    } as never)
                  }
                  icon={<ArrowRight size={15} color={Colors.light.brand} />}
                />
              </>
            )}
          </View>
        )}

        {/* ========================================================================= */}
        {/* TAB 4: RATES */}
        {/* ========================================================================= */}
        {activeTab === 'rates' && (
          <View style={styles.tabContent}>
            {/* Labour Wage Rates */}
            <View style={styles.subHeaderCard}>
              <View style={styles.subHeaderRow}>
                <View>
                  <Text style={styles.subHeaderTitle}>Labour Wage Rates</Text>
                  <Text style={styles.subHeaderSubtitle}>Daily wages configured for {site.name}</Text>
                </View>
                <Button
                  title="Update Rates"
                  onPress={handleOpenRatesModal}
                  icon={<Pencil size={15} color={Colors.light.surface} />}
                  style={{ height: 38, paddingHorizontal: 12 }}
                />
              </View>

              <View style={styles.rateGrid}>
                {WORKER_ROLES.map((role) => {
                  const rate =
                    (cachedRecentRates as any)?.[role.rateKey] ??
                    (labor as any)?.[role.rateKey] ??
                    role.defaultRate;
                  return (
                    <View key={role.key} style={styles.rateCard}>
                      <Text style={styles.rateRole}>{role.label}</Text>
                      <Text style={styles.rateAmount}>₹{rate}</Text>
                      <Text style={styles.rateUnit}>per shift</Text>
                    </View>
                  );
                })}
              </View>
            </View>

            {/* Material Standard Unit Rates */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Material Unit Purchase Rates</Text>
              {materials.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Tag size={36} color={Colors.light.textMuted} />
                  <Text style={styles.emptyTitle}>No Material Rates Logged</Text>
                  <Text style={styles.emptySub}>
                    Materials added to this site with unit prices will show up here as your site rate master.
                  </Text>
                </View>
              ) : (
                materials.map((mat) => (
                  <View key={mat.id} style={styles.rateListItem}>
                    <View style={styles.rateListLeft}>
                      <Text style={styles.rateListName}>{mat.name}</Text>
                      <Text style={styles.rateListCategory}>{mat.category}</Text>
                    </View>
                    <View style={styles.rateListRight}>
                      <Text style={styles.rateListPrice}>₹{mat.unitPrice}</Text>
                      <Text style={styles.rateListPerUnit}>per {mat.unit}</Text>
                    </View>
                  </View>
                ))
              )}
            </View>
          </View>
        )}

        {/* ========================================================================= */}
        {/* TAB 5: COST & CASH */}
        {/* ========================================================================= */}
        {activeTab === 'cost' && (
          <View style={styles.tabContent}>
            {/* Overall Budget vs Spend */}
            {budgetSummary && (
              <View style={styles.subHeaderCard}>
                <View style={styles.subHeaderRow}>
                  <View>
                    <Text style={styles.subHeaderTitle}>Total Project Cost</Text>
                    <Text style={styles.subHeaderSubtitle}>
                      Spent ₹{budgetSummary.totalSpent.toLocaleString('en-IN')} of ₹{budgetSummary.totalBudget.toLocaleString('en-IN')}
                    </Text>
                  </View>
                  <Text style={styles.budgetPercentBadge}>{budgetSummary.usagePercent.toFixed(1)}%</Text>
                </View>

                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.financeProgressFill,
                      { width: `${Math.min(100, Math.max(0, budgetSummary.usagePercent))}%` },
                      budgetSummary.status === 'Exceeded' && { backgroundColor: Colors.light.error },
                      budgetSummary.status === 'Near Limit' && { backgroundColor: Colors.light.warning },
                    ]}
                  />
                </View>

                <View style={styles.costSplitRow}>
                  <View style={styles.costSplitItem}>
                    <Text style={styles.costSplitLabel}>Materials</Text>
                    <Money amount={budgetSummary.materialCost} style={styles.costSplitValue} />
                  </View>
                  <View style={styles.costSplitItem}>
                    <Text style={styles.costSplitLabel}>Labour</Text>
                    <Money amount={budgetSummary.laborCost} style={styles.costSplitValue} />
                  </View>
                  <View style={styles.costSplitItem}>
                    <Text style={styles.costSplitLabel}>Expenses</Text>
                    <Money amount={budgetSummary.expenseCost} style={styles.costSplitValue} />
                  </View>
                </View>
              </View>
            )}

            {/* Petty Cash Book Module */}
            <View style={styles.moduleSection}>
              <View style={styles.sectionHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Coins size={18} color={Colors.light.success} style={{ marginRight: 6 }} />
                  <Text style={styles.sectionTitle}>Site Petty Cash Book</Text>
                </View>
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/(app)/cash-book',
                      params: { siteId: site.id, siteName: site.name },
                    })
                  }
                >
                  <Text style={styles.seeAllText}>View Ledger &gt;</Text>
                </Pressable>
              </View>

              <View style={styles.cashBookCard}>
                <View style={styles.cashOnHandRow}>
                  <View>
                    <Text style={styles.cashOnHandLabel}>Cash on Hand</Text>
                    <Money amount={cashSummary?.cashOnHand ?? 0} style={styles.cashOnHandValue} />
                  </View>
                  <Button
                    title="+ Cash Entry"
                    onPress={() =>
                      router.push({
                        pathname: '/(app)/cash-book/add',
                        params: { siteId: site.id, siteName: site.name },
                      })
                    }
                    icon={<Plus size={15} color={Colors.light.surface} />}
                    style={{ height: 38, paddingHorizontal: 12 }}
                  />
                </View>

                <View style={styles.cashFlowRow}>
                  <View style={styles.cashFlowCol}>
                    <Text style={styles.cashFlowLabel}>Total Inward (+)</Text>
                    <Money amount={cashSummary?.totalInward ?? 0} style={styles.cashInwardVal} />
                  </View>
                  <View style={styles.cashFlowCol}>
                    <Text style={styles.cashFlowLabel}>Total Outward (-)</Text>
                    <Money amount={cashSummary?.totalOutward ?? 0} style={styles.cashOutwardVal} />
                  </View>
                </View>

                {/* Recent Cash Transactions */}
                {cashTransactions.length > 0 && (
                  <View style={styles.recentTxList}>
                    <Text style={styles.recentTxTitle}>Recent Cash Transactions</Text>
                    {cashTransactions.slice(0, 3).map((tx) => (
                      <View key={tx.id} style={styles.recentTxItem}>
                        <View style={styles.recentTxLeft}>
                          <Text style={styles.recentTxParticulars} numberOfLines={1}>
                            {tx.particulars}
                          </Text>
                          <Text style={styles.recentTxDate}>{formatDateHuman(tx.transaction_date)}</Text>
                        </View>
                        <Text
                          style={[
                            styles.recentTxAmount,
                            tx.transaction_type === 'INWARD' ? styles.txInward : styles.txOutward,
                          ]}
                        >
                          {tx.transaction_type === 'INWARD' ? '+ ' : '- '}₹{tx.amount.toLocaleString('en-IN')}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            </View>

            {/* Other Expenses Module */}
            <View style={styles.moduleSection}>
              <View style={styles.sectionHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <IndianRupee size={18} color={Colors.light.error} style={{ marginRight: 6 }} />
                  <Text style={styles.sectionTitle}>Project Expenses & Bills</Text>
                </View>
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/(app)/expenses',
                      params: { siteId: site.id },
                    })
                  }
                >
                  <Text style={styles.seeAllText}>View All &gt;</Text>
                </Pressable>
              </View>

              <View style={styles.expenseSummaryCard}>
                <View style={styles.cashOnHandRow}>
                  <View>
                    <Text style={styles.cashOnHandLabel}>Total Expenses</Text>
                    <Money amount={totalSiteExpenses} style={styles.cashOnHandValue} />
                    <Text style={styles.pendingExpenseLabel}>
                      {pendingSiteExpenses > 0 ? `₹${pendingSiteExpenses.toLocaleString('en-IN')} Pending` : 'All Bills Paid'}
                    </Text>
                  </View>
                  <Button
                    title="+ Add Expense"
                    onPress={handleOpenAddExpenseModal}
                    icon={<Plus size={15} color={Colors.light.surface} />}
                    style={{ height: 38, paddingHorizontal: 12 }}
                  />
                </View>

                {siteExpenses.length > 0 && (
                  <View style={styles.recentTxList}>
                    <Text style={styles.recentTxTitle}>Recent Project Expenses</Text>
                    {siteExpenses.slice(0, 3).map((exp) => (
                      <Pressable
                        key={exp.id}
                        style={styles.recentTxItem}
                        onPress={() => handleOpenEditExpenseModal(exp)}
                      >
                        <View style={styles.recentTxLeft}>
                          <Text style={styles.recentTxParticulars} numberOfLines={1}>
                            {exp.title}
                          </Text>
                          <Text style={styles.recentTxDate}>
                            {exp.category} • {exp.payment_status}
                          </Text>
                        </View>
                        <Money amount={exp.amount} style={styles.recentTxExpenseVal} />
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>
            </View>
          </View>
        )}
      </ScrollView>

      {/* ========================================================================= */}
      {/* RATES UPDATE MODAL */}
      {/* ========================================================================= */}
      <Modal visible={showRatesModal} transparent animationType="slide">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalCardWide}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Update Site Daily Wage Rates</Text>
                <Text style={styles.modalSubtitle}>
                  Set default daily wage rates for workers on {site.name}.
                </Text>
              </View>
              <Pressable onPress={() => setShowRatesModal(false)} hitSlop={10} style={styles.modalCloseBtn}>
                <X size={20} color={Colors.light.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={styles.modalScrollBody}
            >
              {WORKER_ROLES.map((role) => (
                <View key={role.key} style={styles.modalField}>
                  <Text style={styles.modalFieldLabel}>{role.label} Rate per shift (₹)</Text>
                  <TextInput
                    style={styles.modalInput}
                    keyboardType="number-pad"
                    value={workerRates[role.key] || ''}
                    onChangeText={(val) =>
                      setWorkerRates((prev) => ({
                        ...prev,
                        [role.key]: val.replace(/[^0-9.]/g, ''),
                      }))
                    }
                    placeholder={`e.g. ${role.defaultRate}`}
                  />
                </View>
              ))}
            </ScrollView>

            <View style={styles.modalBtnRow}>
              <Button
                title="Cancel"
                variant="secondary"
                onPress={() => setShowRatesModal(false)}
                style={{ flex: 1, marginRight: 8 }}
                disabled={isSavingRates}
              />
              <Button
                title={isSavingRates ? 'Saving...' : 'Save Rates'}
                onPress={handleSaveRates}
                style={{ flex: 1 }}
                disabled={isSavingRates}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ========================================================================= */}
      {/* QUICK ADD MATERIAL MODAL */}
      {/* ========================================================================= */}
      <Modal visible={showMaterialModal} transparent animationType="slide">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalCardWide}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderTitleWrap}>
                <View style={[styles.modalHeaderIconBox, { backgroundColor: Colors.light.brandBg }]}>
                  <Package size={18} color={Colors.light.brand} />
                </View>
                <View>
                  <Text style={styles.modalTitle}>
                    {editingMaterialId ? 'Edit Material' : 'Add Material'}
                  </Text>
                  <Text style={styles.modalSubtitle}>
                    {formatDateHuman(selectedDate)} • {site.name}
                  </Text>
                </View>
              </View>
              <Pressable
                onPress={() => {
                  setShowMaterialModal(false);
                  resetMaterialForm();
                }}
                hitSlop={10}
                style={styles.modalCloseBtn}
              >
                <X size={18} color={Colors.light.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={styles.modalScrollBody}
            >
              {/* Material Name */}
              <View style={styles.modalField}>
                <Text style={styles.modalFieldLabel}>Material Name *</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="e.g. Ultratech Cement, 12mm Steel, Sand"
                  placeholderTextColor={Colors.light.textMuted}
                  value={matName}
                  onChangeText={setMatName}
                />
              </View>

              {/* Category selector */}
              <View style={styles.modalField}>
                <Text style={styles.modalFieldLabel}>Category</Text>
                <View style={styles.modalChipRow}>
                  {['Cement', 'Sand', 'Steel', 'Aggregate', 'Bricks', 'Tiles', 'Electrical', 'Plumbing', 'Paint', 'Other'].map((cat) => (
                    <Pressable
                      key={cat}
                      style={[styles.modalChip, matCategory === cat && styles.modalChipActive]}
                      onPress={() => setMatCategory(cat)}
                    >
                      <Text style={[styles.modalChipText, matCategory === cat && styles.modalChipTextActive]}>
                        {cat}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {/* Quantity & Unit Row */}
              <View style={styles.modalRowFields}>
                <View style={[styles.modalField, { flex: 1, marginRight: 8 }]}>
                  <Text style={styles.modalFieldLabel}>Quantity *</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="e.g. 50"
                    placeholderTextColor={Colors.light.textMuted}
                    keyboardType="numeric"
                    value={matQuantity}
                    onChangeText={setMatQuantity}
                  />
                </View>
                <View style={[styles.modalField, { flex: 1 }]}>
                  <Text style={styles.modalFieldLabel}>Unit Rate (₹ / unit)</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="e.g. 380"
                    placeholderTextColor={Colors.light.textMuted}
                    keyboardType="numeric"
                    value={matUnitPrice}
                    onChangeText={setMatUnitPrice}
                  />
                </View>
              </View>

              {/* Unit chips */}
              <View style={styles.modalField}>
                <Text style={styles.modalFieldLabel}>Unit</Text>
                <View style={styles.modalChipRow}>
                  {['Bags', 'Loads', 'Tons', 'Kg', 'Nos', 'Sq.ft', 'Cft'].map((u) => (
                    <Pressable
                      key={u}
                      style={[styles.modalChip, matUnit === u && styles.modalChipActive]}
                      onPress={() => setMatUnit(u)}
                    >
                      <Text style={[styles.modalChipText, matUnit === u && styles.modalChipTextActive]}>
                        {u}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {/* Summary Calculation Box */}
              <View style={styles.modalSummaryBox}>
                <View style={styles.modalSummaryRow}>
                  <Text style={styles.modalSummaryLabel}>This material total</Text>
                  <Money
                    amount={materialEntryTotal}
                    style={styles.modalSummaryValue}
                  />
                </View>
                <View style={[styles.modalSummaryRow, styles.projectedTotalRow]}>
                  <Text style={styles.projectedTotalLabel}>Daily total after save</Text>
                  <Money amount={projectedMaterialDailyTotal} style={styles.projectedTotalValue} />
                </View>
              </View>
            </ScrollView>

            <View style={styles.modalBtnRow}>
              <Button
                title="Cancel"
                variant="secondary"
                onPress={() => {
                  setShowMaterialModal(false);
                  resetMaterialForm();
                }}
                style={{ flex: 1, marginRight: 8 }}
                disabled={isSavingMaterial}
              />
              <Button
                title={
                  isSavingMaterial
                    ? 'Saving...'
                    : editingMaterialId
                    ? 'Update Material'
                    : 'Save Material'
                }
                onPress={handleSaveMaterialModal}
                style={{ flex: 1 }}
                disabled={isSaveMaterialDisabled}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ========================================================================= */}
      {/* QUICK LABOUR ATTENDANCE MODAL */}
      {/* ========================================================================= */}
      <Modal visible={showLabourModal} transparent animationType="slide">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalCardWide}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderTitleWrap}>
                <View style={[styles.modalHeaderIconBox, { backgroundColor: Colors.light.warningBg }]}>
                  <Users size={18} color={Colors.light.warning} />
                </View>
                <View>
                  <Text style={styles.modalTitle}>Labour Attendance</Text>
                  <Text style={styles.modalSubtitle}>
                    {formatDateHuman(selectedDate)} • {site.name}
                  </Text>
                </View>
              </View>
              <Pressable
                onPress={handleCloseLabourModal}
                hitSlop={10}
                style={styles.modalCloseBtn}
              >
                <X size={18} color={Colors.light.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="always"
              style={styles.modalScrollBody}
              contentContainerStyle={{ gap: 10, paddingBottom: 8 }}
            >
              {/* Trade Tabs */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.modalTradeTabs}
              >
                {LABOR_TRADES.map((trade) => {
                  const active = trade.key === modalTrade;
                  return (
                    <Pressable
                      key={trade.key}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      onPress={() => setModalTrade(trade.key)}
                      style={[styles.modalTradeTab, active && styles.modalTradeTabActive]}
                    >
                      <Text style={[styles.modalTradeTabText, active && styles.modalTradeTabTextActive]}>
                        {trade.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* Compact Labour Grid */}
              {(() => {
                const tradeConfig = LABOR_TRADES.find((t) => t.key === modalTrade) || LABOR_TRADES[0];
                const tradeRoles = WORKER_ROLES.filter((r) => tradeConfig.roleKeys.includes(r.key));
                const gridItems = tradeRoles.map((role) => {
                  const countForShift =
                    modalShift === '1'
                      ? parseInt(workerCounts[role.key] || '0', 10) || 0
                      : parseInt(workerShiftCounts[role.key]?.[modalShift] || '0', 10) || 0;
                  const rateNum = Number(workerRates[role.key] ?? role.defaultRate) || 0;
                  return {
                    key: role.key,
                    label: role.label,
                    count: countForShift,
                    rate: rateNum,
                  };
                });
                const shiftLabel = SHIFT_OPTIONS.find((s) => s.value === modalShift)?.label || '1 Shift';

                return (
                  <LabourAttendanceGrid
                    items={gridItems}
                    shiftLabel={shiftLabel}
                    disabled={isSavingAttendance}
                    onChangeCount={(roleKey, nextCount) => {
                      if (modalShift === '1') {
                        setWorkerCounts((prev) => ({ ...prev, [roleKey]: String(nextCount) }));
                      } else {
                        setWorkerShiftCounts((prev) => ({
                          ...prev,
                          [roleKey]: {
                            ...(prev[roleKey] || {}),
                            [modalShift]: String(nextCount),
                          },
                        }));
                      }
                    }}
                    onPressRate={(roleKey) =>
                      setRateEditorRoleKey((prev) => (prev === roleKey ? null : roleKey))
                    }
                  />
                );
              })()}

              {/* Compact Wage Rate Editor (when tapped on a card) */}
              {rateEditorRoleKey && (() => {
                const role = WORKER_ROLES.find((r) => r.key === rateEditorRoleKey);
                if (!role) return null;
                return (
                  <View style={styles.compactRateEditor}>
                    <Text style={styles.compactRateLabel}>{role.label} Wage (₹/shift):</Text>
                    <TextInput
                      style={styles.compactRateInput}
                      keyboardType="decimal-pad"
                      value={workerRates[role.key] ?? String(role.defaultRate)}
                      onChangeText={(txt) =>
                        setWorkerRates((prev) => ({
                          ...prev,
                          [role.key]: txt.replace(/[^0-9.]/g, ''),
                        }))
                      }
                      selectTextOnFocus
                      autoFocus
                    />
                    <Pressable
                      onPress={() => setRateEditorRoleKey(null)}
                      style={styles.compactRateDone}
                    >
                      <Check size={14} color={Colors.light.onPrimary} />
                    </Pressable>
                  </View>
                );
              })()}

              {/* Shared Shift Selector */}
              <LabourShiftSelector
                selectedShift={modalShift}
                onSelectShift={setModalShift}
                disabled={isSavingAttendance}
              />

              {/* Concise Summary with Expandable Shift Breakdown */}
              {(() => {
                const breakdown: SummaryBreakdownLine[] = [];
                WORKER_ROLES.forEach((role) => {
                  const rateNum = Number(workerRates[role.key] ?? role.defaultRate) || 0;
                  const totals = getDraftRoleTotals(workerCounts[role.key] || '0', workerShiftCounts[role.key]);
                  if (totals.workers > 0) {
                    const parts: string[] = [];
                    const c1 = parseInt(workerCounts[role.key] || '0', 10) || 0;
                    if (c1 > 0) parts.push(`${c1} × 1 shift`);
                    (['0.5', '1.5', '2'] as const).forEach((s) => {
                      const cs = parseInt(workerShiftCounts[role.key]?.[s] || '0', 10) || 0;
                      if (cs > 0) parts.push(`${cs} × ${s} shifts`);
                    });
                    breakdown.push({
                      key: role.key,
                      label: role.label,
                      detail: `${parts.join(' · ')} @ ₹${rateNum}`,
                      amount: Math.round((totals.shifts * rateNum + Number.EPSILON) * 100) / 100,
                    });
                  }
                });
                return (
                  <LabourAttendanceSummary
                    totalWorkers={modalTotalWorkers}
                    totalWages={modalTotalWages}
                    breakdown={breakdown}
                  />
                );
              })()}
            </ScrollView>

            <View style={styles.modalBtnRow}>
              <Button
                title="Cancel"
                variant="secondary"
                onPress={handleCloseLabourModal}
                style={{ flex: 1, marginRight: 8 }}
                disabled={isSavingAttendance}
              />
              <Button
                title={isSavingAttendance ? 'Saving...' : 'Save Attendance'}
                onPress={handleSaveAttendance}
                style={{ flex: 1 }}
                disabled={isSavingAttendance}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ========================================================================= */}
      {/* QUICK ADD EXPENSE MODAL */}
      {/* ========================================================================= */}
      <Modal visible={showExpenseModal} transparent animationType="slide">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalCardWide}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderTitleWrap}>
                <View style={[styles.modalHeaderIconBox, { backgroundColor: Colors.light.errorBg }]}>
                  <IndianRupee size={18} color={Colors.light.error} />
                </View>
                <View>
                  <Text style={styles.modalTitle}>
                    {editingExpenseId ? 'Edit Expense' : 'Add Expense'}
                  </Text>
                  <Text style={styles.modalSubtitle}>
                    {formatDateHuman(selectedDate)} • {site.name}
                  </Text>
                </View>
              </View>
              <Pressable
                onPress={() => {
                  setShowExpenseModal(false);
                  resetExpenseForm();
                }}
                hitSlop={10}
                style={styles.modalCloseBtn}
              >
                <X size={18} color={Colors.light.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={styles.modalScrollBody}
            >
              {/* Expense Title */}
              <View style={styles.modalField}>
                <Text style={styles.modalFieldLabel}>Expense Title / Particulars *</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="e.g. Generator Diesel, Tea, Safety Helmets"
                  placeholderTextColor={Colors.light.textMuted}
                  value={expTitle}
                  onChangeText={setExpTitle}
                />
              </View>

              {/* Amount */}
              <View style={styles.modalField}>
                <Text style={styles.modalFieldLabel}>Amount (₹) *</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="e.g. 1500"
                  placeholderTextColor={Colors.light.textMuted}
                  keyboardType="numeric"
                  value={expAmount}
                  onChangeText={setExpAmount}
                />
              </View>

              {/* Category selector */}
              <View style={styles.modalField}>
                <Text style={styles.modalFieldLabel}>Category</Text>
                <View style={styles.modalChipRow}>
                  {[
                    { label: 'Fuel', value: 'Fuel' },
                    { label: 'Transport', value: 'Transport' },
                    { label: 'Food / Tea', value: 'Food / Refreshments' },
                    { label: 'Tools', value: 'Tools' },
                    { label: 'Equipment', value: 'Equipment Rental' },
                    { label: 'Repair', value: 'Repair / Maintenance' },
                    { label: 'Other', value: 'Miscellaneous' },
                  ].map((item) => (
                    <Pressable
                      key={item.value}
                      style={[styles.modalChip, expCategory === item.value && styles.modalChipActive]}
                      onPress={() => setExpCategory(item.value)}
                    >
                      <Text style={[styles.modalChipText, expCategory === item.value && styles.modalChipTextActive]}>
                        {item.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {/* Payment Status */}
              <View style={styles.modalField}>
                <Text style={styles.modalFieldLabel}>Payment Status</Text>
                <View style={styles.modalChipRow}>
                  {(['Paid', 'Pending'] as const).map((st) => (
                    <Pressable
                      key={st}
                      style={[
                        styles.modalChip,
                        expPaymentStatus === st && (st === 'Paid' ? styles.modalChipPaid : styles.modalChipPending),
                      ]}
                      onPress={() => setExpPaymentStatus(st)}
                    >
                      <Text
                        style={[
                          styles.modalChipText,
                          expPaymentStatus === st && (st === 'Paid' ? styles.modalChipPaidText : styles.modalChipPendingText),
                        ]}
                      >
                        {st}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View style={styles.modalSummaryBox}>
                <View style={styles.modalSummaryRow}>
                  <Text style={styles.modalSummaryLabel}>This expense total</Text>
                  <Money amount={expenseEntryTotal} style={styles.modalSummaryValue} />
                </View>
                <View style={[styles.modalSummaryRow, styles.projectedTotalRow]}>
                  <Text style={styles.projectedTotalLabel}>Daily total after save</Text>
                  <Money amount={projectedExpenseDailyTotal} style={styles.projectedTotalValue} />
                </View>
              </View>
            </ScrollView>

            <View style={styles.modalBtnRow}>
              <Button
                title="Cancel"
                variant="secondary"
                onPress={() => {
                  setShowExpenseModal(false);
                  resetExpenseForm();
                }}
                style={{ flex: 1, marginRight: 8 }}
                disabled={isSavingExpense}
              />
              <Button
                title={
                  isSavingExpense
                    ? 'Saving...'
                    : editingExpenseId
                    ? 'Update Expense'
                    : 'Save Expense'
                }
                onPress={handleSaveExpenseModal}
                style={{ flex: 1 }}
                disabled={isSaveExpenseDisabled}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Confirmation Dialog: Delete Material */}
      <ConfirmDeleteDialog
        visible={Boolean(materialToDelete)}
        title="Delete Material?"
        message={`Are you sure you want to delete "${materialToDelete?.name}" from this site?`}
        confirmText="Delete Material"
        loading={isDeletingMaterial}
        onConfirm={handleConfirmDeleteMaterial}
        onCancel={() => setMaterialToDelete(null)}
      />

      {/* Confirmation Dialog: Delete Expense */}
      <ConfirmDeleteDialog
        visible={Boolean(expenseToDelete)}
        title="Delete Expense?"
        message={`Are you sure you want to delete "${expenseToDelete?.title || 'this expense'}"${expenseToDelete?.amount ? ` (₹${expenseToDelete.amount.toLocaleString('en-IN')})` : ''}?`}
        confirmText="Delete Expense"
        loading={isDeletingExpense}
        onConfirm={handleConfirmDeleteExpense}
        onCancel={() => setExpenseToDelete(null)}
      />

      {/* Confirmation Dialog: Remove Worker from Attendance */}
      <ConfirmDeleteDialog
        visible={Boolean(roleToDelete)}
        title={`Remove ${roleToDelete?.label || 'Workers'}?`}
        message={`Are you sure you want to remove ${roleToDelete?.label || 'these workers'} from today's attendance (${formatDateHuman(selectedDate)})?`}
        confirmText="Remove Workers"
        loading={isDeletingRole}
        onConfirm={handleConfirmDeleteRole}
        onCancel={() => setRoleToDelete(null)}
      />

      {/* Confirmation Dialog: Delete Site */}
      <ConfirmDeleteDialog
        visible={showConfirmDelete}
        title="Delete Site?"
        message={`Are you sure you want to delete "${site.name}"?\nAll related site information will be safely preserved in history, but will no longer appear in the active project list.`}
        confirmText="Delete Site"
        loading={isDeleting}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setShowConfirmDelete(false)}
      />

      {/* Success Feedback Dialog */}
      <SuccessDialog
        visible={showDeleteSuccess}
        title="Site Deleted"
        message={`"${deletedSiteName || 'Site'}" has been successfully removed.`}
        buttonText="Done"
        onClose={handleDeleteSuccessClose}
      />

      {/* Error Dialog */}
      <ErrorDialog
        visible={Boolean(attendanceError)}
        title="Attendance not saved"
        message={attendanceError || 'Unable to save attendance.'}
        closeText="Back to attendance"
        onClose={() => setAttendanceError(null)}
      />

      <ErrorDialog
        visible={Boolean(deleteError)}
        message={deleteError || 'Failed to delete site.'}
        onClose={() => setDeleteError(null)}
        onRetry={handleDeleteConfirm}
      />

      {/* Mark Completed Confirmation Modal */}
      <Modal
        visible={showCompleteConfirm}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCompleteConfirm(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setShowCompleteConfirm(false)}
        >
          <Pressable style={styles.completeConfirmCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.completeConfirmIconWrap}>
              <CheckCircle2 size={32} color={Colors.light.success} />
            </View>
            <Text style={styles.completeConfirmTitle}>Mark Site as Completed?</Text>
            <Text style={styles.completeConfirmMessage}>
              {`Are you sure you want to mark "${site.name}" as completed?\n\nThis site will be archived from Active Sites on your dashboard. You can view all records under the Completed filter or reopen it at any time.`}
            </Text>

            <View style={styles.completeConfirmBtnRow}>
              <Pressable
                style={styles.completeConfirmCancelBtn}
                onPress={() => setShowCompleteConfirm(false)}
                disabled={isUpdatingStatus}
              >
                <Text style={styles.completeConfirmCancelText}>Cancel</Text>
              </Pressable>

              <Pressable
                style={styles.completeConfirmActionBtn}
                onPress={() => handleToggleSiteStatus('Completed')}
                disabled={isUpdatingStatus}
              >
                <Text style={styles.completeConfirmActionText}>
                  {isUpdatingStatus ? 'Updating...' : 'Mark as Completed'}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Enterprise Date Picker Modal */}
      <Modal
        visible={showDatePickerModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDatePickerModal(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setShowDatePickerModal(false)}>
          <Pressable style={styles.datePickerCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Select Site Date</Text>
                <Text style={styles.modalDateSubtitle}>
                  {formatDateDisplay(selectedDate)}
                </Text>
              </View>
              <Pressable
                onPress={() => setShowDatePickerModal(false)}
                hitSlop={8}
                style={styles.modalCloseBtn}
              >
                <X size={18} color={Colors.light.textSecondary} />
              </Pressable>
            </View>
            <View style={{ marginTop: 10 }}>
              <DateTimePicker
                mode="single"
                date={dayjs(selectedDate).toDate()}
                maxDate={dayjs().toDate()}
                styles={datePickerStyles}
                components={{
                  IconNext: <ChevronRight size={18} color={Colors.light.text} />,
                  IconPrev: <ChevronLeft size={18} color={Colors.light.text} />,
                }}
                onChange={(params: any) => {
                  if (params.date) {
                    const chosen = dayjs(params.date).format('YYYY-MM-DD');
                    const today = getTodayStr();
                    setSelectedDate(chosen > today ? today : chosen);
                    setIsEditingAttendance(false);
                    setShowDatePickerModal(false);
                  }
                }}
              />
            </View>

            {/* Quick Action Footer */}
            <View style={styles.modalDateFooter}>
              <Pressable
                style={[
                  styles.modalQuickDateChip,
                  selectedDate === getTodayStr() && styles.modalQuickDateChipActive,
                ]}
                onPress={() => {
                  setSelectedDate(getTodayStr());
                  setIsEditingAttendance(false);
                  setShowDatePickerModal(false);
                }}
              >
                <Text
                  style={[
                    styles.modalQuickDateChipText,
                    selectedDate === getTodayStr() && styles.modalQuickDateChipTextActive,
                  ]}
                >
                  Today
                </Text>
              </Pressable>

              <Pressable
                style={[
                  styles.modalQuickDateChip,
                  selectedDate === getYesterdayStr() && styles.modalQuickDateChipActive,
                ]}
                onPress={() => {
                  setSelectedDate(getYesterdayStr());
                  setIsEditingAttendance(false);
                  setShowDatePickerModal(false);
                }}
              >
                <Text
                  style={[
                    styles.modalQuickDateChipText,
                    selectedDate === getYesterdayStr() && styles.modalQuickDateChipTextActive,
                  ]}
                >
                  Yesterday
                </Text>
              </Pressable>

              <Pressable
                style={styles.modalCancelDateBtn}
                onPress={() => setShowDatePickerModal(false)}
              >
                <Text style={styles.modalCancelDateBtnText}>Cancel</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Site Cover Photo Action Sheet */}
      <SiteImageActionSheet
        visible={photoSheetVisible}
        hasImage={Boolean(site.coverImagePath || site.imageUrl)}
        onClose={() => setPhotoSheetVisible(false)}
        onTakePhoto={async () => {
          try {
            const picked = await pickAndCompressSiteImage('camera');
            if (!picked) return;
            setUploadingCover(true);
            await uploadAndAttachSiteCoverImage(site.id, picked.uri, site.coverImagePath);
            await refetchSite();
            toast.success('Photo Updated', 'Site cover photo saved.');
          } catch (err) {
            Alert.alert('Upload Failed', err instanceof Error ? err.message : 'Could not upload photo.');
          } finally {
            setUploadingCover(false);
          }
        }}
        onChooseGallery={async () => {
          try {
            const picked = await pickAndCompressSiteImage('gallery');
            if (!picked) return;
            setUploadingCover(true);
            await uploadAndAttachSiteCoverImage(site.id, picked.uri, site.coverImagePath);
            await refetchSite();
            toast.success('Photo Updated', 'Site cover photo saved.');
          } catch (err) {
            Alert.alert('Upload Failed', err instanceof Error ? err.message : 'Could not upload photo.');
          } finally {
            setUploadingCover(false);
          }
        }}
        onRemovePhoto={() => {
          Alert.alert('Remove Site Photo?', 'This will remove the cover photo for this site.', [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Remove',
              style: 'destructive',
              onPress: async () => {
                try {
                  setUploadingCover(true);
                  await removeSiteCoverImage(site.id, site.coverImagePath);
                  await refetchSite();
                  toast.success('Photo Removed', 'Site cover photo removed.');
                } catch (err) {
                  Alert.alert('Remove Failed', err instanceof Error ? err.message : 'Could not remove photo.');
                } finally {
                  setUploadingCover(false);
                }
              },
            },
          ]);
        }}
      />

      {/* Full-Screen Cover Image Preview */}
      <Modal
        visible={photoPreviewVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPhotoPreviewVisible(false)}
      >
        <View style={styles.fullPreviewBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close full screen preview"
            onPress={() => setPhotoPreviewVisible(false)}
            style={styles.fullPreviewClose}
          >
            <X size={24} color={Colors.light.onPrimary} />
          </Pressable>
          <SiteCoverImage
            coverImagePath={site.coverImagePath}
            fallbackUrl={site.imageUrl}
            contentFit="contain"
            containerStyle={styles.fullPreviewImg}
          />
        </View>
      </Modal>
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  flexRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  errorContainer: {
    flex: 1,
    padding: Spacing.xl,
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xl,
  },

  backToOverviewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: `${Colors.light.brand}10`,
    borderRadius: Radius.md,
    alignSelf: 'flex-start',
    marginBottom: Spacing.md,
  },
  backToOverviewText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
  },

  // Quick Action Buttons Bar

  // Enterprise Date Hub
  dateHubCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    ...Shadows.sm,
  },
  dateNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  dateNavArrow: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    backgroundColor: `${Colors.light.brand}12`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateNavArrowDisabled: {
    backgroundColor: Colors.light.surfaceMuted,
    opacity: 0.35,
  },
  dateCenterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surfaceMuted,
  },
  dateCenterText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.text,
  },
  todayBadge: {
    backgroundColor: Colors.light.brand,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.sm,
  },
  todayBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: Colors.light.onPrimary,
    letterSpacing: 0.5,
  },
  quickDateChipsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  quickDateChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surfaceMuted,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  quickDateChipActive: {
    backgroundColor: `${Colors.light.brand}15`,
    borderColor: Colors.light.brand,
  },
  quickDateChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  quickDateChipTextActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },

  // Daily Expense Table Card

  // Table Column Headers

  // Table Section Headers (Labour / Expenses)

  // Table Data Row

  // Subtotal Row

  // Expense specific row extras
  statusPaidText: {
    color: Colors.light.success,
  },
  statusPendingText: {
    color: Colors.light.warning,
  },

  // Grand Total Row

  // Inline Attendance Editor (Inside table)

  // Project Lifetime Overview
  projectLifetimeHeader: {
    marginTop: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  projectLifetimeTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.text,
    textTransform: 'none',
    letterSpacing: 0.5,
  },
  projectLifetimeSubtitle: {
    fontSize: 11,
    color: Colors.light.textMuted,
    marginTop: 2,
  },

  // KPI Container & Cards
  kpiContainer: {
    gap: 10,
    marginBottom: Spacing.md,
  },
  kpiHeroCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  kpiHeroHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  kpiHeroLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  kpiHeroIconBox: {
    width: 28,
    height: 28,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiHeroLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    fontWeight: '700',
  },
  kpiHeroBadge: {
    backgroundColor: Colors.light.primaryBg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
  },
  kpiHeroBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  kpiHeroValuesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  kpiHeroValue: {
    ...Typography.sectionTitle,
    fontSize: 22,
    fontWeight: '700',
    color: Colors.light.text,
  },
  kpiHeroSub: {
    fontSize: 12,
    color: Colors.light.textMuted,
    fontWeight: '500',
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 10,
  },
  kpiHalfCard: {
    ...UiStyles.card,
    flex: 1,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  kpiHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  kpiLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    fontWeight: '600',
  },
  kpiValueText: {
    ...Typography.sectionTitle,
    fontWeight: '700',
    color: Colors.light.text,
  },
  kpiSub: {
    fontSize: 10,
    color: Colors.light.textMuted,
    marginTop: 4,
    fontWeight: '500',
  },

  // Identity / Status
  identityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  identityType: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.textSecondary,
    backgroundColor: Colors.light.surfaceMuted,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  statusCompletedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.light.successBg,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.successBg,
  },
  statusCompletedBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.light.success,
  },
  statusActiveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.brandBg,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.brandBg,
  },
  statusActiveBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  completedBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.successBg,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.light.successBg,
    gap: Spacing.sm,
  },
  completedBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
  },
  completedBannerIconWrap: {
    width: 36,
    height: 36,
    borderRadius: Radius.lg,
    backgroundColor: Colors.light.successBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  completedBannerTextWrap: {
    flex: 1,
  },
  completedBannerTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.success,
  },
  completedBannerSub: {
    fontSize: 11,
    color: Colors.light.success,
    marginTop: 2,
  },
  reopenButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.success,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.md,
  },
  reopenButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.success,
  },
  markCompleteBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    gap: Spacing.sm,
    ...Shadows.sm,
  },
  markCompleteBannerLeft: {
    flex: 1,
  },
  markCompleteBannerTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.light.text,
  },
  markCompleteBannerSub: {
    fontSize: 11,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  markCompleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.light.success,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.md,
  },
  markCompleteBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.onPrimary,
  },
  completeConfirmCard: {
    ...UiStyles.card,
    width: '90%',
    maxWidth: 400,
    padding: Spacing.xl,
    alignItems: 'center',
    ...Shadows.lg,
  },
  completeConfirmIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: Colors.light.successBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
  },
  completeConfirmTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  completeConfirmMessage: {
    fontSize: 13,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: Spacing.lg,
  },
  completeConfirmBtnRow: {
    flexDirection: 'row',
    gap: Spacing.md,
    width: '100%',
  },
  completeConfirmCancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  completeConfirmCancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  completeConfirmActionBtn: {
    flex: 1,
    height: 44,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
  completeConfirmActionText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.onPrimary,
  },

  // Overview Grid
  overviewGrid: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: Spacing.md,
  },
  overviewItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    padding: Spacing.sm,
    borderRadius: Radius.lg,
    ...Shadows.sm,
  },
  overviewIconContainer: {
    width: 34,
    height: 34,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.sm,
  },
  overviewTextWrap: {
    flex: 1,
  },
  overviewLabel: {
    fontSize: 10,
    color: Colors.light.textSecondary,
  },
  overviewValue: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.text,
  },

  // Sections
  section: {
    marginBottom: Spacing.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  sectionTitle: {
    ...UiStyles.sectionTitle,
  },
  seeAllText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.primary,
  },

  // Financial Card
  financeCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  financeTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: Spacing.md,
  },
  financeMain: {
    flex: 1,
  },
  financeMainLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    fontWeight: '600',
    marginBottom: 2,
  },
  financeMainValue: {
    ...Typography.sectionTitle,
    fontWeight: '700',
    color: Colors.light.text,
  },
  financeMainValueHighlight: {
    ...Typography.sectionTitle,
    fontWeight: '700',
    color: Colors.light.success,
  },
  financeProgressContainer: {
    marginBottom: Spacing.md,
    paddingBottom: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
  progressHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: Spacing.xs,
  },
  progressTrack: {
    height: 8,
    backgroundColor: Colors.light.border,
    borderRadius: Radius.full,
    overflow: 'hidden',
  },
  financeProgressLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  financeProgressSpent: {
    ...Typography.body,
    fontWeight: '700',
  },
  financeProgressPercent: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.text,
  },
  financeProgressFill: {
    height: '100%',
    backgroundColor: Colors.light.primary,
    borderRadius: Radius.full,
  },
  financeChartDivider: {
    height: 1,
    backgroundColor: Colors.light.borderSubtle,
    marginVertical: Spacing.md,
  },

  // Tab Content Common
  tabContent: {
    gap: Spacing.md,
  },
  subHeaderCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  subHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  subHeaderTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.text,
  },
  subHeaderSubtitle: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.light.errorBg,
    padding: 8,
    borderRadius: Radius.md,
    marginTop: Spacing.sm,
  },
  alertBannerText: {
    ...Typography.caption,
    color: Colors.light.error,
    fontWeight: '700',
  },

  // Materials tab specific
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: Spacing.md,
    height: 44,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: Colors.light.text,
  },
  clearSearchBtn: {
    padding: 4,
  },
  itemCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  itemCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: Spacing.sm,
  },
  itemCardTitleWrap: {
    flex: 1,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.light.text,
  },
  itemCategory: {
    ...Typography.caption,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  itemMetricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.surfaceMuted,
    padding: 10,
    borderRadius: Radius.md,
    marginBottom: Spacing.sm,
  },
  itemMetricCol: {
    flex: 1,
  },
  itemMetricLabel: {
    fontSize: 10,
    color: Colors.light.textSecondary,
  },
  itemMetricValue: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: 2,
  },
  itemMetricValueHighlight: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.light.brand,
    marginTop: 2,
  },
  itemCardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.md,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  itemActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  itemActionText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  fullScreenLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: Spacing.md,
    backgroundColor: Colors.light.surfaceMuted,
    borderRadius: Radius.lg,
    marginTop: Spacing.sm,
  },
  fullScreenLinkText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
  },

  // Empty Card
  emptyCard: {
    ...UiStyles.card,
    padding: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    ...Typography.body,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: Spacing.sm,
  },
  emptySub: {
    ...Typography.caption,
    color: Colors.light.textMuted,
    textAlign: 'center',
    marginTop: 4,
    maxWidth: 260,
  },

  // Labour tab specific
  dateSelectorCard: {
    ...UiStyles.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.sm,
    ...Shadows.sm,
  },
  dateNavBtn: {
    padding: 8,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surfaceMuted,
  },
  dateNavBtnDisabled: {
    opacity: 0.35,
  },
  dateDisplayWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dateDisplayText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.text,
  },
  laborSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  laborSummaryCol: {
    flex: 1,
  },
  laborSummaryLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    fontWeight: '600',
  },
  laborSummaryVal: {
    ...Typography.sectionTitle,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: 2,
  },
  laborSummaryCost: {
    ...Typography.sectionTitle,
    fontWeight: '700',
    color: Colors.light.primary,
    marginTop: 2,
  },
  breakdownCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    gap: Spacing.sm,
    ...Shadows.sm,
  },
  breakdownCardTitle: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.textMuted,
    textTransform: 'none',
  },
  categoryDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
  catTitle: {
    ...Typography.body,
    fontWeight: '700',
    color: Colors.light.text,
  },
  catSub: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  catTotal: {
    ...Typography.body,
    fontWeight: '700',
    color: Colors.light.text,
  },

  // Attendance Editor Card
  editCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  editCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.brand,
    marginBottom: Spacing.md,
  },
  editRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.md,
  },
  editInfo: {
    flex: 1,
  },
  editCatName: {
    ...Typography.body,
    fontWeight: '700',
    color: Colors.light.text,
  },
  editRateHint: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  editInput: {
    width: 80,
    height: 44,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.md,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.text,
    backgroundColor: Colors.light.surfaceMuted,
  },
  editBtnRow: {
    flexDirection: 'row',
    marginTop: Spacing.sm,
  },

  // Rates tab specific
  rateGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: Spacing.md,
  },
  rateCard: {
    width: '48%',
    backgroundColor: Colors.light.surfaceMuted,
    padding: 10,
    borderRadius: Radius.md,
    alignItems: 'center',
  },
  rateRole: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  rateAmount: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.brand,
    marginVertical: 4,
  },
  rateUnit: {
    fontSize: 10,
    color: Colors.light.textMuted,
  },
  rateListItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    padding: Spacing.md,
    borderRadius: Radius.lg,
    marginBottom: 8,
    ...Shadows.sm,
  },
  rateListLeft: {
    flex: 1,
  },
  rateListName: {
    ...Typography.body,
    fontWeight: '700',
    color: Colors.light.text,
  },
  rateListCategory: {
    ...Typography.caption,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  rateListRight: {
    alignItems: 'flex-end',
  },
  rateListPrice: {
    ...Typography.body,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  rateListPerUnit: {
    fontSize: 10,
    color: Colors.light.textMuted,
  },

  // Cost & Cash tab specific
  budgetPercentBadge: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  costSplitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: Spacing.md,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  costSplitItem: {
    flex: 1,
  },
  costSplitLabel: {
    fontSize: 10,
    color: Colors.light.textSecondary,
  },
  costSplitValue: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: 2,
  },
  moduleSection: {
    marginBottom: Spacing.md,
  },
  cashBookCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  cashOnHandRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  cashOnHandLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    fontWeight: '600',
  },
  cashOnHandValue: {
    fontSize: 22,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: 2,
  },
  pendingExpenseLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.error,
    marginTop: 2,
  },
  cashFlowRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.surfaceMuted,
    padding: 10,
    borderRadius: Radius.md,
    marginBottom: Spacing.md,
  },
  cashFlowCol: {
    flex: 1,
  },
  cashFlowLabel: {
    fontSize: 10,
    color: Colors.light.textSecondary,
  },
  cashInwardVal: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.success,
    marginTop: 2,
  },
  cashOutwardVal: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.error,
    marginTop: 2,
  },
  recentTxList: {
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  recentTxTitle: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.textMuted,
    marginBottom: 8,
  },
  recentTxItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  recentTxLeft: {
    flex: 1,
    marginRight: 12,
  },
  recentTxParticulars: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.text,
  },
  recentTxDate: {
    fontSize: 10,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  recentTxAmount: {
    fontSize: 13,
    fontWeight: '700',
  },
  recentTxExpenseVal: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.light.text,
  },
  txInward: {
    color: Colors.light.success,
  },
  txOutward: {
    color: Colors.light.error,
  },
  expenseSummaryCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    ...Shadows.sm,
  },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: Colors.light.backdrop,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    ...UiStyles.card,
    width: '100%',
    maxWidth: 390,
    padding: Spacing.lg,
    ...Shadows.lg,
  },
  datePickerCard: {
    ...UiStyles.card,
    width: '100%',
    maxWidth: 380,
    padding: Spacing.lg,
    ...Shadows.lg,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.surfaceMuted,
  },
  modalDateSubtitle: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.brand,
    marginTop: 2,
  },
  modalDateFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: Spacing.sm,
    marginTop: Spacing.md,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  modalQuickDateChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  modalQuickDateChipActive: {
    backgroundColor: `${Colors.light.brand}15`,
    borderColor: Colors.light.brand,
  },
  modalQuickDateChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  modalQuickDateChipTextActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
  modalCancelDateBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  modalCancelDateBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.text,
  },
  modalSubtitle: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginVertical: Spacing.sm,
  },
  modalField: {
    marginBottom: Spacing.md,
  },
  modalFieldLabel: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.text,
    marginBottom: 4,
  },
  modalInput: {
    height: 44,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    fontSize: 14,
    color: Colors.light.text,
    backgroundColor: Colors.light.surfaceMuted,
  },
  modalBtnRow: {
    flexDirection: 'row',
    marginTop: Spacing.sm,
  },
  modalCardWide: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '85%',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    ...Shadows.lg,
  },
  modalHeaderTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  modalHeaderIconBox: {
    width: 36,
    height: 36,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalScrollBody: {
    maxHeight: 440,
    marginVertical: Spacing.sm,
  },
  modalRowFields: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  modalChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  modalChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  modalChipActive: {
    backgroundColor: `${Colors.light.brand}15`,
    borderColor: Colors.light.brand,
  },
  modalChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  modalChipTextActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
  modalChipPaid: {
    backgroundColor: Colors.light.successBg,
    borderColor: Colors.light.success,
  },
  modalChipPaidText: {
    color: Colors.light.success,
    fontWeight: '700',
  },
  modalChipPending: {
    backgroundColor: Colors.light.warningBg,
    borderColor: Colors.light.warning,
  },
  modalChipPendingText: {
    color: Colors.light.warning,
    fontWeight: '700',
  },
  modalSummaryBox: {
    backgroundColor: Colors.light.background,
    borderRadius: Radius.md,
    padding: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.light.borderSubtle,
    marginTop: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  modalSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 3,
  },
  modalSummaryLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  modalSummaryValue: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.light.text,
  },
  projectedTotalRow: {
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    marginTop: Spacing.xs,
    paddingTop: Spacing.sm,
  },
  projectedTotalLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.light.text,
  },
  projectedTotalValue: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.light.brand,
  },
  modalLaborCard: {
    backgroundColor: Colors.light.background,
    borderRadius: Radius.md,
    padding: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.light.borderSubtle,
    marginBottom: Spacing.sm,
  },
  modalLaborCardTargeted: {
    borderColor: Colors.light.brand,
    borderWidth: 1.5,
    backgroundColor: Colors.light.brandBg,
  },
  modalLaborHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  modalLaborRole: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.light.text,
  },
  modalLaborRate: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  modalLaborRateWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  modalLaborRateEditBtn: {
    width: 26,
    height: 26,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalLaborRateEditBtnActive: {
    backgroundColor: Colors.light.successBg,
    borderColor: Colors.light.success,
  },
  modalLaborRateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 3,
    gap: 3,
  },
  modalLaborRateBadgeActive: {
    borderColor: Colors.light.brand,
    backgroundColor: Colors.light.warningBg,
  },
  modalLaborRateCurrency: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.light.textSecondary,
  },
  modalLaborRateText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.light.brand,
    minWidth: 32,
    textAlign: 'center',
  },
  modalLaborRateInput: {
    minWidth: 44,
    height: 20,
    padding: 0,
    fontSize: 12,
    fontWeight: '700',
    color: Colors.light.brand,
    textAlign: 'center',
  },
  modalLaborRateUnit: {
    fontSize: 10,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  modalStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalStepperBtn: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalStepperBtnPressed: {
    backgroundColor: Colors.light.surfaceMuted,
    opacity: 0.7,
  },
  modalStepperInput: {
    flex: 1,
    height: 36,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.sm,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.text,
    backgroundColor: Colors.light.surface,
  },
  modalLaborAmountWrap: {
    minWidth: 70,
    alignItems: 'flex-end',
  },
  modalLaborAmount: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.light.text,
  },
  modalHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalHeaderDeleteBtn: {
    width: 32,
    height: 32,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.errorBg,
  },
  siteTabBar: {
    flexDirection: 'row',
    backgroundColor: Colors.light.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    paddingHorizontal: Spacing.md,
  },
  siteTabItem: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  siteTabItemActive: {
    borderBottomColor: Colors.light.brand,
  },
  siteTabText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  siteTabTextActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
  heroBannerCard: {
    borderRadius: Radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    marginBottom: Spacing.sm + 4,
    position: 'relative',
    ...Shadows.sm,
  },
  heroBannerMediaWrap: {
    position: 'relative',
    width: '100%',
    aspectRatio: 16 / 9,
  },
  heroBannerImg: {
    width: '100%',
    height: '100%',
  },
  heroOverlayBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    backgroundColor: 'rgba(23, 60, 67, 0.72)',
  },
  heroOverlayTitle: {
    ...Typography.cardTitle,
    color: Colors.light.onPrimary,
    fontWeight: '700',
  },
  heroOverlaySub: {
    ...Typography.caption,
    color: Colors.light.primaryBg,
  },
  heroCameraBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    backgroundColor: 'rgba(7, 86, 106, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
  },
  heroBannerPlaceholder: {
    paddingVertical: 18,
    backgroundColor: Colors.light.brandBg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: Spacing.md,
  },
  addPhotoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.brand,
  },
  addPhotoChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.light.onPrimary,
  },
  heroUploadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: Colors.light.backdrop,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  heroUploadingText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.onPrimary,
  },
  fullPreviewBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  fullPreviewClose: {
    position: 'absolute',
    top: 48,
    right: 20,
    width: 44,
    height: 44,
    borderRadius: Radius.full,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  fullPreviewImg: {
    width: '100%',
    height: '75%',
  },
  heroBannerIconCircle: {
    width: 60,
    height: 60,
    borderRadius: Radius.xl,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  heroBannerTitle: {
    ...Typography.cardTitle,
    color: Colors.light.brand,
    fontWeight: '700',
  },
  heroBannerSub: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  infoKvCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: Colors.light.border,
    marginBottom: Spacing.md,
    ...Shadows.sm,
  },
  infoKvRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
  infoKvLabelWrap: {
    width: 118,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoKvLabel: {
    ...Typography.secondary,
    color: Colors.light.textSecondary,
    fontWeight: '600',
  },
  infoKvColon: {
    width: 14,
    textAlign: 'center',
    color: Colors.light.textSecondary,
    fontWeight: '600',
  },
  infoKvValue: {
    flex: 1,
    ...Typography.secondary,
    color: Colors.light.text,
    fontWeight: '700',
  },
  infoKvStatusWrap: {
    flex: 1,
    alignItems: 'flex-start',
  },
  todayCardsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: Spacing.md,
  },
  todayMiniCard: {
    flex: 1,
    borderRadius: Radius.lg,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  todayMiniLabour: {
    backgroundColor: Colors.light.brandBg,
  },
  todayMiniMaterial: {
    backgroundColor: Colors.light.successBg,
  },
  todayMiniExpense: {
    backgroundColor: Colors.light.accentBg,
  },
  todayMiniIcon: {
    width: 34,
    height: 34,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayMiniLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    fontWeight: '600',
  },
  todayMiniValue: {
    ...Typography.cardTitle,
    fontSize: 15,
    fontWeight: '700',
    color: Colors.light.text,
  },
  labourTableCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
    ...Shadows.sm,
  },
  labourTableHeader: {
    flexDirection: 'row',
    backgroundColor: Colors.light.brandBg,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  labourTh: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  labourTableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
  labourTdTitle: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.text,
  },
  labourTdSub: {
    ...Typography.caption,
    fontSize: 11,
    color: Colors.light.textSecondary,
    marginTop: 1,
  },
  labourTdCount: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'center',
  },
  labourTdAmount: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'right',
  },
  labourEmptyRow: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xl,
    paddingHorizontal: Spacing.md,
    gap: 8,
  },
  labourEmptyText: {
    ...Typography.secondary,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  labourTableFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    backgroundColor: Colors.light.surfaceMuted,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
  },
  labourTotalLabel: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.text,
  },
  labourTotalCount: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'center',
  },
  labourTotalAmount: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.brand,
    textAlign: 'right',
  },
  matSubTabBar: {
    flexDirection: 'row',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  matSubTabItem: {
    flex: 1,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  matSubTabItemActive: {
    borderBottomColor: Colors.light.brand,
    backgroundColor: Colors.light.brandBg,
  },
  matSubTabText: {
    ...Typography.secondary,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  matSubTabTextActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
  matStockList: {
    gap: 10,
  },
  matStockCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    padding: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    ...Shadows.sm,
  },
  matStockThumb: {
    width: 56,
    height: 56,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.brandBg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  matStockInfo: {
    flex: 1,
    gap: 6,
    alignItems: 'flex-start',
  },
  matStockName: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.text,
  },
  matStockPill: {
    backgroundColor: Colors.light.successBg,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  matStockPillText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.success,
  },
  modalTradeTabs: {
    gap: 6,
    paddingVertical: 2,
  },
  modalTradeTab: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  modalTradeTabActive: {
    backgroundColor: Colors.light.brand,
    borderColor: Colors.light.brand,
  },
  modalTradeTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  modalTradeTabTextActive: {
    color: Colors.light.onPrimary,
    fontWeight: '700',
  },
  compactRateEditor: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.brand,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  compactRateLabel: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.text,
  },
  compactRateInput: {
    width: 72,
    height: 34,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surfaceMuted,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.text,
  },
  compactRateDone: {
    width: 34,
    height: 34,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
