import { useState, useMemo } from 'react';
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
import { MaterialItem } from '@/types/dashboard';
import { toast } from '@/lib/toast';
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
}

export function useSiteOperationsModals({
  siteId,
  selectedDate,
  refetchMaterials,
  refetchExpenses,
  refetchBudget,
}: UseSiteOperationsModalsParams) {
  // Material modal state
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
    if (!siteId) return;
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

    setIsSavingMaterial(true);
    try {
      if (editingMaterialId) {
        await updateMaterial(editingMaterialId, {
          site_id: siteId,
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
        setShowMaterialModal(false);
        resetMaterialForm();
        toast.success(
          'Material Added',
          `${qty} ${matUnit} of ${nameTrimmed} (₹${total.toLocaleString('en-IN')})`
        );
      }
      await Promise.all([refetchMaterials(), refetchBudget()]);
    } catch (err: any) {
      appDialog.error(
        'Error',
        err?.message || (editingMaterialId ? 'Failed to update material' : 'Failed to add material')
      );
    } finally {
      setIsSavingMaterial(false);
    }
  };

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
      appDialog.error('Error', err?.message || 'Failed to delete material');
    } finally {
      setIsDeletingMaterial(false);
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
    if (!siteId) return;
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

    setIsSavingExpense(true);
    try {
      if (editingExpenseId) {
        await updateExpense(editingExpenseId, {
          site_id: siteId,
          title: titleTrimmed,
          amount: amt,
          category: expCategory,
          payment_status: expPaymentStatus,
        });
        setShowExpenseModal(false);
        resetExpenseForm();
        toast.success('Expense Updated', `₹${amt.toLocaleString('en-IN')} • ${titleTrimmed}`);
      } else {
        await createExpense({
          site_id: siteId,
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
        toast.success('Expense Added', `₹${amt.toLocaleString('en-IN')} • ${titleTrimmed}`);
      }
      await Promise.all([refetchExpenses(), refetchBudget()]);
    } catch (err: any) {
      appDialog.error(
        'Error',
        err?.message || (editingExpenseId ? 'Failed to update expense' : 'Failed to add expense')
      );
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
      appDialog.error('Error', err?.message || 'Failed to delete expense');
    } finally {
      setIsDeletingExpense(false);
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
  };
}
