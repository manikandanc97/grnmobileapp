import { useState, useMemo, useRef, useEffect } from 'react';
import dayjs from 'dayjs';
import {
  softDeleteMaterial,
  createMaterial,
  updateMaterial,
} from '@/services/materials';
import {
  createExpense,
  updateExpense,
  softDeleteExpense,
  ExpenseWithSite,
} from '@/services/expenses';
import {
  createCashTransaction,
  getTodayLocalDate,
  TransactionType,
} from '@/services/cashBook';
import { networkStatus } from '@/services/networkStatus';
import { offlineQueue, generateUUID } from '@/services/offlineQueue';
import { useAuth } from '@/providers/AuthProvider';
import { MaterialItem } from '@/types/dashboard';
import { toast, createMutationAttemptId } from '@/lib/toast';
import { appDialog } from '@/lib/appDialog';
import {
  MaterialFormValues,
  ExpenseFormValues,
  isMaterialFormChanged as checkMaterialChanged,
  isExpenseFormChanged as checkExpenseChanged,
} from '@/lib/siteDetailsCalculations';

interface UseSiteOperationsModalsParams {
  siteId: string | undefined;
  selectedDate: string;
  refetchMaterials: () => Promise<any>;
  refetchExpenses: () => Promise<any>;
  refetchBudget: () => Promise<any>;
  refetchCashBook?: () => Promise<any>;
}

export function useSiteOperationsModals({
  siteId,
  selectedDate,
  refetchMaterials,
  refetchExpenses,
  refetchBudget,
  refetchCashBook,
}: UseSiteOperationsModalsParams) {
  const { userId } = useAuth();
  const activeUserIdRef = useRef(userId);
  useEffect(() => {
    activeUserIdRef.current = userId;
  }, [userId]);

  // Material modal state
  const mountedRef = useRef(true);
  const savingMaterialRef = useRef(false);
  const deletingMaterialRef = useRef(false);
  const savingExpenseRef = useRef(false);
  const deletingExpenseRef = useRef(false);
  const savingCashRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [showMaterialModal, setShowMaterialModal] = useState(false);
  const [editingMaterialId, setEditingMaterialId] = useState<string | null>(null);
  const [initialMaterialValues, setInitialMaterialValues] = useState<MaterialFormValues | null>(null);
  const [matName, setMatName] = useState('');
  const [matCategory, setMatCategory] = useState('Cement');
  const [matQuantity, setMatQuantity] = useState('1');
  const [matUnit, setMatUnit] = useState('Bags');
  const [matUnitPrice, setMatUnitPrice] = useState('');
  const [isSavingMaterial, setIsSavingMaterial] = useState(false);
  const [materialToDelete, setMaterialToDelete] = useState<MaterialItem | null>(null);
  const [isDeletingMaterial, setIsDeletingMaterial] = useState(false);

  // Expense modal state
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [initialExpenseValues, setInitialExpenseValues] = useState<ExpenseFormValues | null>(null);
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expCategory, setExpCategory] = useState('Fuel');
  const [expPaymentStatus, setExpPaymentStatus] = useState<'Paid' | 'Pending'>('Paid');
  const [isSavingExpense, setIsSavingExpense] = useState(false);
  const [expenseToDelete, setExpenseToDelete] = useState<ExpenseWithSite | null>(null);
  const [isDeletingExpense, setIsDeletingExpense] = useState(false);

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

  const isMaterialFormChanged = useMemo(
    () =>
      checkMaterialChanged(editingMaterialId, initialMaterialValues, {
        name: matName,
        category: matCategory,
        quantity: matQuantity,
        unit: matUnit,
        unitPrice: matUnitPrice,
      }),
    [editingMaterialId, initialMaterialValues, matName, matCategory, matQuantity, matUnit, matUnitPrice]
  );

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

  const hasMaterialUnsavedChanges = useMemo(() => {
    if (editingMaterialId) return isMaterialFormChanged;
    return Boolean(matName.trim() || matQuantity.trim() || matUnitPrice.trim());
  }, [editingMaterialId, isMaterialFormChanged, matName, matQuantity, matUnitPrice]);

  const handleCloseMaterialModal = () => {
    if (isSavingMaterial) return;
    const closeAndReset = () => {
      setShowMaterialModal(false);
      resetMaterialForm();
    };
    if (!hasMaterialUnsavedChanges) {
      closeAndReset();
      return;
    }
    appDialog.alert(
      'Discard Changes?',
      'You have unsaved changes. Are you sure you want to leave?',
      [
        { text: 'Keep Editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: closeAndReset },
      ],
      'warning'
    );
  };

  const handleSaveMaterialModal = async () => {
    if (!siteId || savingMaterialRef.current || isSavingMaterial) return;
    const nameTrimmed = matName.trim();
    if (!nameTrimmed) {
      appDialog.warning('Validation Error', 'Please enter a material name');
      return;
    }
    const qty = parseFloat(matQuantity);
    if (isNaN(qty) || qty <= 0) {
      appDialog.warning('Validation Error', 'Please enter a valid quantity');
      return;
    }
    const price = matUnitPrice.trim() ? parseFloat(matUnitPrice) : 0;
    if (isNaN(price) || price < 0) {
      appDialog.warning('Validation Error', 'Unit price cannot be negative');
      return;
    }
    const total = qty * price;

    const startUserId = activeUserIdRef.current;
    const attemptId = createMutationAttemptId(editingMaterialId ? 'material-modal-update' : 'material-modal-create');
    savingMaterialRef.current = true;
    setIsSavingMaterial(true);
    try {
      if (editingMaterialId) {
        const targetId = editingMaterialId;
        await updateMaterial(targetId, {
          site_id: siteId,
          name: nameTrimmed,
          category: matCategory,
          quantity: qty,
          unit: matUnit,
          unit_price: price,
          total_cost: total,
        });
        if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
        const isOfflineSave = offlineQueue.consumeEnqueuedOffline(targetId) || !networkStatus.getNetworkState().isConnected;
        setShowMaterialModal(false);
        resetMaterialForm();
        toast.success(
          isOfflineSave ? 'Saved locally' : 'Material Updated',
          isOfflineSave
            ? 'Material update will sync when online.'
            : `${qty} ${matUnit} of ${nameTrimmed} (₹${total.toLocaleString('en-IN')})`,
          undefined,
          attemptId
        );
      } else {
        const created = await createMaterial({
          site_id: siteId,
          name: nameTrimmed,
          category: matCategory,
          quantity: qty,
          unit: matUnit,
          status: 'Available',
          received: qty,
          used: 0,
          unit_price: price,
          total_cost: total,
          purchase_date: selectedDate,
          created_at: dayjs(selectedDate).toISOString(),
        });
        if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
        const isOfflineSave = offlineQueue.consumeEnqueuedOffline(created.id) || !networkStatus.getNetworkState().isConnected;
        setShowMaterialModal(false);
        resetMaterialForm();
        toast.success(
          isOfflineSave ? 'Saved locally' : 'Material Added',
          isOfflineSave
            ? 'Material will sync when online.'
            : `${qty} ${matUnit} of ${nameTrimmed} (₹${total.toLocaleString('en-IN')})`,
          undefined,
          attemptId
        );
      }
      await Promise.all([refetchMaterials(), refetchBudget()]);
    } catch (err: any) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      appDialog.error(
        'Error',
        err?.message || (editingMaterialId ? 'Failed to update material' : 'Failed to add material')
      );
    } finally {
      savingMaterialRef.current = false;
      if (mountedRef.current) setIsSavingMaterial(false);
    }
  };

  const handleConfirmDeleteMaterial = async () => {
    if (!materialToDelete || deletingMaterialRef.current || isDeletingMaterial) return;
    const startUserId = activeUserIdRef.current;
    const targetId = materialToDelete.id;
    const attemptId = createMutationAttemptId('material-modal-delete');
    deletingMaterialRef.current = true;
    setIsDeletingMaterial(true);
    try {
      await softDeleteMaterial(targetId);
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      const isOfflineSave = offlineQueue.consumeEnqueuedOffline(targetId) || !networkStatus.getNetworkState().isConnected;
      setMaterialToDelete(null);
      setShowMaterialModal(false);
      resetMaterialForm();
      toast.success(
        isOfflineSave ? 'Saved locally' : 'Material Deleted',
        isOfflineSave ? 'Deletion will sync when online.' : 'Material removed successfully',
        undefined,
        attemptId
      );
      await Promise.all([refetchMaterials(), refetchBudget()]);
    } catch (err: any) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      appDialog.error('Error', err?.message || 'Failed to delete material');
    } finally {
      deletingMaterialRef.current = false;
      if (mountedRef.current) setIsDeletingMaterial(false);
    }
  };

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

  const isExpenseFormChanged = useMemo(
    () =>
      checkExpenseChanged(editingExpenseId, initialExpenseValues, {
        title: expTitle,
        amount: expAmount,
        category: expCategory,
        paymentStatus: expPaymentStatus,
      }),
    [editingExpenseId, initialExpenseValues, expTitle, expAmount, expCategory, expPaymentStatus]
  );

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

  const hasExpenseUnsavedChanges = useMemo(() => {
    if (editingExpenseId) return isExpenseFormChanged;
    return Boolean(expTitle.trim() || expAmount.trim());
  }, [editingExpenseId, isExpenseFormChanged, expTitle, expAmount]);

  const handleCloseExpenseModal = () => {
    if (isSavingExpense) return;
    const closeAndReset = () => {
      setShowExpenseModal(false);
      resetExpenseForm();
    };
    if (!hasExpenseUnsavedChanges) {
      closeAndReset();
      return;
    }
    appDialog.alert(
      'Discard Changes?',
      'You have unsaved changes. Are you sure you want to leave?',
      [
        { text: 'Keep Editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: closeAndReset },
      ],
      'warning'
    );
  };

  const handleSaveExpenseModal = async () => {
    if (!siteId || savingExpenseRef.current || isSavingExpense) return;
    const titleTrimmed = expTitle.trim();
    if (!titleTrimmed) {
      appDialog.warning('Validation Error', 'Please enter an expense title / description');
      return;
    }
    const amt = parseFloat(expAmount);
    if (isNaN(amt) || amt <= 0) {
      appDialog.warning('Validation Error', 'Please enter a valid amount');
      return;
    }

    const startUserId = activeUserIdRef.current;
    const attemptId = createMutationAttemptId(editingExpenseId ? 'expense-modal-update' : 'expense-modal-create');
    savingExpenseRef.current = true;
    setIsSavingExpense(true);
    try {
      if (editingExpenseId) {
        const targetId = editingExpenseId;
        await updateExpense(targetId, {
          site_id: siteId,
          title: titleTrimmed,
          amount: amt,
          category: expCategory,
          payment_status: expPaymentStatus,
        });
        if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
        const isOfflineSave = offlineQueue.consumeEnqueuedOffline(targetId) || !networkStatus.getNetworkState().isConnected;
        setShowExpenseModal(false);
        resetExpenseForm();
        toast.success(
          isOfflineSave ? 'Saved locally' : 'Expense Updated',
          isOfflineSave ? 'Expense update will sync when online.' : `₹${amt.toLocaleString('en-IN')} • ${titleTrimmed}`,
          undefined,
          attemptId
        );
      } else {
        const created = await createExpense({
          site_id: siteId,
          title: titleTrimmed,
          amount: amt,
          category: expCategory,
          expense_date: selectedDate,
          payment_method: 'Cash',
          payment_status: expPaymentStatus,
          notes: '',
        });
        if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
        const isOfflineSave = offlineQueue.consumeEnqueuedOffline(created.id) || !networkStatus.getNetworkState().isConnected;
        setShowExpenseModal(false);
        resetExpenseForm();
        toast.success(
          isOfflineSave ? 'Saved locally' : 'Expense Added',
          isOfflineSave ? 'Expense will sync when online.' : `₹${amt.toLocaleString('en-IN')} • ${titleTrimmed}`,
          undefined,
          attemptId
        );
      }
      await Promise.all([refetchExpenses(), refetchBudget()]);
    } catch (err: any) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      appDialog.error(
        'Error',
        err?.message || (editingExpenseId ? 'Failed to update expense' : 'Failed to add expense')
      );
    } finally {
      savingExpenseRef.current = false;
      if (mountedRef.current) setIsSavingExpense(false);
    }
  };

  const handleConfirmDeleteExpense = async () => {
    if (!expenseToDelete || deletingExpenseRef.current || isDeletingExpense) return;
    const startUserId = activeUserIdRef.current;
    const targetId = expenseToDelete.id;
    const attemptId = createMutationAttemptId('expense-modal-delete');
    deletingExpenseRef.current = true;
    setIsDeletingExpense(true);
    try {
      await softDeleteExpense(targetId);
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      const isOfflineSave = offlineQueue.consumeEnqueuedOffline(targetId) || !networkStatus.getNetworkState().isConnected;
      setExpenseToDelete(null);
      setShowExpenseModal(false);
      resetExpenseForm();
      toast.success(
        isOfflineSave ? 'Saved locally' : 'Expense Deleted',
        isOfflineSave ? 'Deletion will sync when online.' : 'Expense removed successfully',
        undefined,
        attemptId
      );
      await Promise.all([refetchExpenses(), refetchBudget()]);
    } catch (err: any) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      appDialog.error('Error', err?.message || 'Failed to delete expense');
    } finally {
      deletingExpenseRef.current = false;
      if (mountedRef.current) setIsDeletingExpense(false);
    }
  };

  // Cash Entry modal state
  const [showCashModal, setShowCashModal] = useState(false);
  const [cashType, setCashType] = useState<TransactionType>('INWARD');
  const [cashDate, setCashDate] = useState<string>(() => getTodayLocalDate());
  const [cashParticulars, setCashParticulars] = useState('');
  const [cashAmount, setCashAmount] = useState('');
  const [isSavingCash, setIsSavingCash] = useState(false);

  const resetCashForm = () => {
    setCashType('INWARD');
    setCashDate(getTodayLocalDate());
    setCashParticulars('');
    setCashAmount('');
  };

  const handleOpenCashModal = () => {
    resetCashForm();
    setShowCashModal(true);
  };

  const isSaveCashDisabled = useMemo(() => {
    const amt = Number(cashAmount.replace(/[₹,\s]/g, ''));
    return !cashParticulars.trim() || !Number.isFinite(amt) || amt <= 0 || !cashDate || cashDate.trim().length < 10;
  }, [cashParticulars, cashAmount, cashDate]);

  const hasCashUnsavedChanges = useMemo(() => {
    return Boolean(cashParticulars.trim() || cashAmount.trim());
  }, [cashParticulars, cashAmount]);

  const handleCloseCashModal = () => {
    if (isSavingCash) return;
    const closeAndReset = () => {
      setShowCashModal(false);
      resetCashForm();
    };
    if (!hasCashUnsavedChanges) {
      closeAndReset();
      return;
    }
    appDialog.alert(
      'Discard Changes?',
      'You have unsaved changes. Are you sure you want to leave?',
      [
        { text: 'Keep Editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: closeAndReset },
      ],
      'warning'
    );
  };

  const handleSaveCashModal = async () => {
    if (!siteId || savingCashRef.current || isSavingCash) return;
    if (!cashDate || cashDate.trim().length < 10) {
      appDialog.warning('Validation Error', 'Please select a valid date');
      return;
    }
    const trimmedParticulars = cashParticulars.trim();
    if (!trimmedParticulars) {
      appDialog.warning('Validation Error', 'Please enter particulars');
      return;
    }
    const amt = Number(cashAmount.replace(/[₹,\s]/g, ''));
    if (!Number.isFinite(amt) || amt <= 0) {
      appDialog.warning('Validation Error', 'Please enter a valid amount greater than zero');
      return;
    }

    const startUserId = activeUserIdRef.current;
    const attemptId = createMutationAttemptId('cash-modal-create');
    const clientUUID = generateUUID();
    savingCashRef.current = true;
    setIsSavingCash(true);
    try {
      const created = await createCashTransaction({
        id: clientUUID,
        site_id: siteId,
        transaction_type: cashType,
        transaction_date: cashDate,
        particulars: trimmedParticulars,
        amount: amt,
      });
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      const isOfflineSave =
        offlineQueue.consumeEnqueuedOffline(created.id) ||
        !networkStatus.getNetworkState().isConnected;
      setShowCashModal(false);
      resetCashForm();
      toast.success(
        isOfflineSave
          ? 'Saved locally'
          : cashType === 'INWARD'
          ? 'Inward Cash Recorded'
          : 'Outward Cash Recorded',
        isOfflineSave
          ? 'Cash transaction will sync when online.'
          : `₹${amt.toLocaleString('en-IN')} • ${trimmedParticulars}`,
        undefined,
        attemptId
      );
      if (refetchCashBook) {
        await refetchCashBook();
      }
    } catch (err: any) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      appDialog.error('Error', err?.message || 'Failed to save cash transaction');
    } finally {
      savingCashRef.current = false;
      if (mountedRef.current) setIsSavingCash(false);
    }
  };

  return {
    // Material
    showMaterialModal,
    setShowMaterialModal,
    editingMaterialId,
    matName,
    setMatName,
    matCategory,
    setMatCategory,
    matQuantity,
    setMatQuantity,
    matUnit,
    setMatUnit,
    matUnitPrice,
    setMatUnitPrice,
    isSavingMaterial,
    isSaveMaterialDisabled,
    materialToDelete,
    setMaterialToDelete,
    isDeletingMaterial,
    resetMaterialForm,
    handleOpenAddMaterialModal,
    handleOpenEditMaterialModal,
    handleCloseMaterialModal,
    handleSaveMaterialModal,
    handleConfirmDeleteMaterial,
    // Expense
    showExpenseModal,
    setShowExpenseModal,
    editingExpenseId,
    expTitle,
    setExpTitle,
    expAmount,
    setExpAmount,
    expCategory,
    setExpCategory,
    expPaymentStatus,
    setExpPaymentStatus,
    isSavingExpense,
    isSaveExpenseDisabled,
    expenseToDelete,
    setExpenseToDelete,
    isDeletingExpense,
    resetExpenseForm,
    handleOpenAddExpenseModal,
    handleOpenEditExpenseModal,
    handleCloseExpenseModal,
    handleSaveExpenseModal,
    handleConfirmDeleteExpense,
    // Cash Entry
    showCashModal,
    cashType,
    setCashType,
    cashDate,
    setCashDate,
    cashParticulars,
    setCashParticulars,
    cashAmount,
    setCashAmount,
    isSavingCash,
    isSaveCashDisabled,
    handleOpenCashModal,
    handleCloseCashModal,
    handleSaveCashModal,
  };
}
