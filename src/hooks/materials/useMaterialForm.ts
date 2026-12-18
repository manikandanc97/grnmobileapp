import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import { router, useNavigation, usePathname } from 'expo-router';
import { safeGoBack, type StackNavigationLike } from '@/lib/navigationHistory';
import { useSites } from '@/hooks/useSites';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { generateUUID, offlineQueue } from '@/services/offlineQueue';
import {
  createMaterial,
  updateMaterial,
  getMaterialById,
  CreateMaterialParams,
} from '@/services/materials';
import { useMasterData, mergeUniqueCategories } from '@/hooks/useMasterData';
import { MaterialItem, MaterialCategory, MaterialUnit, MaterialStatus } from '@/types/dashboard';
import { calculateMaterialCost } from '@/lib/finance';
import { parseSafeDate } from '@/lib/dateUtils';
import { appDialog } from '@/lib/appDialog';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { toast, createMutationAttemptId } from '@/lib/toast';
import type { SelectOption } from '@/components/ui/SelectField';

function formatLocalYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface UseMaterialFormParams {
  mode: 'create' | 'edit';
  materialId?: string;
  initialData?: Partial<CreateMaterialParams & { purchaseDate?: Date; supplier?: string; notes?: string }>;
  onSuccess?: (material: MaterialItem) => void;
}

export function useMaterialForm({
  mode,
  materialId,
  initialData,
  onSuccess,
}: UseMaterialFormParams) {
  const isEdit = mode === 'edit';
  const pathname = usePathname();
  const navigation = useNavigation();

  const { sites, loading: sitesLoading } = useSites();
  const { categories, units, addCategory, deleteCategory } = useMasterData();
  const { isOffline } = useNetworkStatus();

  const [name, setName] = useState(initialData?.name ?? '');
  const [category, setCategory] = useState<MaterialCategory>(
    (initialData?.category as MaterialCategory) ?? '',
  );
  const [siteId, setSiteId] = useState<string>(initialData?.site_id ?? '');
  const [quantity, setQuantity] = useState(
    initialData?.quantity !== undefined ? String(initialData.quantity) : '',
  );
  const [unit, setUnit] = useState<MaterialUnit>(
    (initialData?.unit as MaterialUnit) ?? '',
  );
  const [status, setStatus] = useState<MaterialStatus>(
    initialData?.status ?? 'Available',
  );
  const [used, setUsed] = useState(
    initialData?.used !== undefined ? String(initialData.used) : '0',
  );
  const [received, setReceived] = useState(
    initialData?.received !== undefined ? String(initialData.received) : '',
  );
  const initialQtyRef = useRef<number | null>(
    initialData?.quantity !== undefined ? Number(initialData.quantity) : null,
  );
  const initialReceivedRef = useRef<number | null>(
    initialData?.received !== undefined ? Number(initialData.received) : null,
  );
  const [unitPrice, setUnitPrice] = useState(
    initialData?.unit_price !== undefined ? String(initialData.unit_price) : '',
  );
  const [purchaseDate, setPurchaseDate] = useState<Date>(
    initialData?.purchaseDate ?? new Date(),
  );
  const [supplier, setSupplier] = useState(initialData?.supplier ?? '');
  const [notes, setNotes] = useState(initialData?.notes ?? '');

  const [initialSnapshot, setInitialSnapshot] = useState(() => {
    if (!isEdit || !initialData) return null;
    const initDate = initialData.purchaseDate ?? new Date();
    return {
      name: (initialData.name ?? '').trim(),
      category: (initialData.category as MaterialCategory) ?? '',
      siteId: initialData.site_id ?? '',
      quantity: initialData.quantity !== undefined ? String(initialData.quantity).trim() : '',
      unit: (initialData.unit as MaterialUnit) ?? '',
      status: initialData.status ?? ('Available' as MaterialStatus),
      used: initialData.used !== undefined ? String(initialData.used).trim() : '0',
      received: initialData.received !== undefined ? String(initialData.received).trim() : '',
      unitPrice: initialData.unit_price !== undefined ? String(initialData.unit_price).trim() : '',
      purchaseDate: formatLocalYmd(initDate),
      supplier: (initialData.supplier ?? '').trim(),
      notes: (initialData.notes ?? '').trim(),
    };
  });

  const [isLoadingInitial, setIsLoadingInitial] = useState(isEdit && !initialData);
  const [notFound, setNotFound] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [errorDialogMessage, setErrorDialogMessage] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<'load' | 'save' | null>(null);
  const [showAddCategoryModal, setShowAddCategoryModal] = useState(false);
  const [showCreateSiteModal, setShowCreateSiteModal] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [savedLocally, setSavedLocally] = useState(false);
  const [savedMaterialName, setSavedMaterialName] = useState('');

  const isMountedRef = useRef(true);
  const savingRef = useRef(false);
  const pendingCreateIdRef = useRef<string | null>(null);
  const submittedCreateRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (initialData?.site_id) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSiteId(initialData.site_id);
    }
  }, [initialData?.site_id]);

  const effectiveSiteId = siteId || initialData?.site_id || '';

  useEffect(() => {
    if (!isEdit || !materialId || initialData) return;
    let isMounted = true;
    (async () => {
      try {
        setIsLoadingInitial(true);
        setNotFound(false);
        const data = await getMaterialById(materialId);
        if (!isMounted) return;
        if (!data) {
          setNotFound(true);
          return;
        }
        const loadedQty = String(data.quantity);
        const loadedUsed = String(data.used ?? 0);
        const loadedReceived = String(data.received ?? data.quantity);
        const loadedUnitPrice = String(data.unitPrice ?? 0);
        const loadedSupplier = data.supplier ?? '';
        const loadedNotes = data.remarks ?? '';
        setName(data.name);
        setCategory(data.category);
        setSiteId(data.siteId);
        setQuantity(loadedQty);
        setUnit(data.unit);
        setStatus(data.status);
        setUsed(loadedUsed);
        setReceived(loadedReceived);
        initialQtyRef.current = data.quantity;
        initialReceivedRef.current = data.received ?? data.quantity;
        setUnitPrice(loadedUnitPrice);
        const parsedDate = parseSafeDate(data.purchaseDate ?? data.createdAt);
        if (parsedDate) setPurchaseDate(parsedDate);
        if (data.supplier) setSupplier(data.supplier);
        if (data.remarks) setNotes(data.remarks);
        setInitialSnapshot({
          name: data.name.trim(),
          category: data.category,
          siteId: data.siteId,
          quantity: loadedQty.trim(),
          unit: data.unit,
          status: data.status,
          used: loadedUsed.trim(),
          received: loadedReceived.trim(),
          unitPrice: loadedUnitPrice.trim(),
          purchaseDate: formatLocalYmd(parsedDate ?? new Date()),
          supplier: loadedSupplier.trim(),
          notes: loadedNotes.trim(),
        });
      } catch (err) {
        console.error('[MaterialForm] Load error:', err);
        if (isMounted) {
          setErrorKind('load');
          setErrorDialogMessage('Failed to load material details.');
        }
      } finally {
        if (isMounted) setIsLoadingInitial(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [isEdit, materialId, initialData]);

  const totalCost = useMemo(
    () => calculateMaterialCost(Number(quantity), Number(unitPrice)),
    [quantity, unitPrice],
  );

  const validateForm = useCallback(() => {
    const newErrors: Record<string, string> = {};
    if (!name.trim()) newErrors.name = 'Material Name is required';
    if (!category) newErrors.category = 'Category is required';
    if (!unit) newErrors.unit = 'Unit is required';
    if (!effectiveSiteId) newErrors.siteId = 'Site is required';
    const qtyTrimmed = quantity.trim();
    const qtyVal = Number(qtyTrimmed);
    if (!qtyTrimmed || !/^\d+(\.\d+)?$/.test(qtyTrimmed) || !Number.isFinite(qtyVal) || qtyVal <= 0) {
      newErrors.quantity = 'Enter a valid positive quantity';
    }
    if (isEdit) {
      const usedTrimmed = used.trim();
      const usedVal = Number(usedTrimmed);
      if (usedTrimmed && (!/^\d+(\.\d+)?$/.test(usedTrimmed) || !Number.isFinite(usedVal) || usedVal < 0)) {
        newErrors.used = 'Used amount must be non-negative';
      }
    }
    const priceTrimmed = unitPrice.trim();
    const priceVal = Number(priceTrimmed);
    if (priceTrimmed && (!/^\d+(\.\d+)?$/.test(priceTrimmed) || !Number.isFinite(priceVal) || priceVal < 0)) {
      newErrors.unitPrice = 'Enter a valid non-negative price';
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }, [name, category, unit, effectiveSiteId, quantity, isEdit, used, unitPrice]);

  const handleSave = useCallback(async () => {
    if (savingRef.current || isSaving || (!isEdit && submittedCreateRef.current) || !validateForm()) return;

    savingRef.current = true;
    setIsSaving(true);
    const materialName = name.trim();
    const qtyNum = Number(quantity);
    const usedNum = used.trim() !== '' ? Number(used) : 0;
    const priceNum = unitPrice.trim() !== '' ? Number(unitPrice) : 0;
    const shouldSyncReceived =
      initialReceivedRef.current === null ||
      initialQtyRef.current === null ||
      initialReceivedRef.current === initialQtyRef.current;
    const receivedNum = shouldSyncReceived
      ? qtyNum
      : (received.trim() !== '' ? Number(received) : qtyNum);

    try {
      let result: MaterialItem;
      if (isEdit) {
        if (!materialId) {
          throw new Error('Material ID is required for editing.');
        }
        result = await updateMaterial(materialId, {
          name: materialName,
          category,
          site_id: effectiveSiteId,
          quantity: qtyNum,
          unit,
          status,
          used: usedNum,
          received: receivedNum,
          unit_price: priceNum,
          total_cost: calculateMaterialCost(qtyNum, priceNum),
          supplier: supplier.trim() || undefined,
          remarks: notes.trim() || undefined,
          purchase_date: purchaseDate ? formatLocalYmd(purchaseDate) : undefined,
        });
      } else {
        if (!pendingCreateIdRef.current) {
          pendingCreateIdRef.current = generateUUID();
        }
        const payload: CreateMaterialParams = {
          id: pendingCreateIdRef.current,
          name: materialName,
          category,
          site_id: effectiveSiteId,
          quantity: qtyNum,
          unit,
          status,
          received: qtyNum,
          used: 0,
          unit_price: priceNum,
          total_cost: calculateMaterialCost(qtyNum, priceNum),
          supplier: supplier.trim() || undefined,
          remarks: notes.trim() || undefined,
          purchase_date: purchaseDate ? formatLocalYmd(purchaseDate) : undefined,
          created_at: purchaseDate ? purchaseDate.toISOString() : undefined,
        };
        result = await createMaterial(payload);
        submittedCreateRef.current = true;
      }

      if (!isMountedRef.current) return;

      Keyboard.dismiss();
      savingRef.current = false;
      setIsSaving(false);
      setSavedLocally(offlineQueue.consumeEnqueuedOffline(result.id) || isOffline);
      setSavedMaterialName(materialName);
      setShowSuccess(true);
      onSuccess?.(result);
    } catch (err) {
      savingRef.current = false;
      if (!isMountedRef.current) return;
      const msg =
        err instanceof Error
          ? err.message
          : isEdit
            ? 'Failed to update material.'
            : 'Failed to save material.';
      setErrorKind('save');
      setErrorDialogMessage(msg);
      setIsSaving(false);
    }
  }, [
    isSaving,
    isEdit,
    validateForm,
    name,
    quantity,
    used,
    unitPrice,
    received,
    materialId,
    category,
    effectiveSiteId,
    unit,
    status,
    supplier,
    notes,
    purchaseDate,
    isOffline,
    onSuccess,
  ]);

  const handleConfirmAddCategory = useCallback(
    async (rawCategory: string) => {
      const res = await addCategory(rawCategory);
      if (res.success && res.category) {
        setCategory(res.category as MaterialCategory);
        setErrors((e) => (e.category ? { ...e, category: '' } : e));
        setShowAddCategoryModal(false);
        toast.success(
          'Category Added',
          `"${res.category}" added to material categories.`,
          undefined,
          createMutationAttemptId('category-add'),
        );
      } else if (res.message) {
        appDialog.warning('Invalid Category', res.message);
      }
    },
    [addCategory],
  );

  const handleDeleteCategory = useCallback(
    async (cat: string) => {
      const result = await deleteCategory(cat);
      if (!result.success) {
        appDialog.error('Cannot Delete', result.message);
      } else if (category === cat) {
        setCategory('' as MaterialCategory);
      }
    },
    [deleteCategory, category],
  );

  const siteOptions: SelectOption[] = useMemo(
    () =>
      sites
        .filter((s) => (isEdit ? s.status !== 'Completed' || s.id === effectiveSiteId : s.status !== 'Completed'))
        .map((s) => ({ label: s.name, value: s.id, sublabel: s.location })),
    [sites, isEdit, effectiveSiteId],
  );
  const categoryOptions: SelectOption[] = useMemo(
    () =>
      mergeUniqueCategories(categories, category ? [category] : []).map((c) => ({
        label: c,
        value: c,
      })),
    [categories, category],
  );
  const unitOptions: SelectOption[] = useMemo(
    () => units.map((u) => ({ label: u, value: u })),
    [units],
  );

  const isFormValid =
    name.trim().length > 0 &&
    Boolean(category) &&
    Boolean(unit) &&
    Boolean(effectiveSiteId) &&
    Boolean(quantity);

  const hasChanges = useMemo(() => {
    if (!isEdit) return true;
    if (!initialSnapshot) return false;
    return (
      name.trim() !== initialSnapshot.name ||
      category !== initialSnapshot.category ||
      effectiveSiteId !== initialSnapshot.siteId ||
      quantity.trim() !== initialSnapshot.quantity ||
      unit !== initialSnapshot.unit ||
      status !== initialSnapshot.status ||
      used.trim() !== initialSnapshot.used ||
      received.trim() !== initialSnapshot.received ||
      unitPrice.trim() !== initialSnapshot.unitPrice ||
      formatLocalYmd(purchaseDate) !== initialSnapshot.purchaseDate ||
      supplier.trim() !== initialSnapshot.supplier ||
      notes.trim() !== initialSnapshot.notes
    );
  }, [
    isEdit,
    initialSnapshot,
    name,
    category,
    effectiveSiteId,
    quantity,
    unit,
    status,
    used,
    received,
    unitPrice,
    purchaseDate,
    supplier,
    notes,
  ]);

  const hasUnsavedChanges = isEdit
    ? hasChanges
    : Boolean(
        name.trim() ||
          category ||
          quantity.trim() ||
          unit ||
          unitPrice.trim() ||
          received.trim() ||
          (used.trim() && used.trim() !== '0') ||
          supplier.trim() ||
          notes.trim(),
      );

  const { confirmDiscard, allowNextNavigation } = useUnsavedChangesGuard({
    hasUnsavedChanges: hasUnsavedChanges && !showSuccess,
    isSubmitting: isSaving,
  });

  const navigateBack = useCallback(() => {
    safeGoBack(router, pathname, '/(app)/materials', navigation as unknown as StackNavigationLike);
  }, [pathname, navigation]);

  const handleSuccessClose = useCallback(() => {
    allowNextNavigation();
    setShowSuccess(false);
    navigateBack();
  }, [allowNextNavigation, navigateBack]);

  const handleCancel = useCallback(() => {
    confirmDiscard(navigateBack);
  }, [confirmDiscard, navigateBack]);

  const clearFieldError = useCallback((field: string) => {
    setErrors((e) => (e[field] ? { ...e, [field]: '' } : e));
  }, []);

  const isSubmitDisabled = !isFormValid || !hasChanges || isSaving || (!isEdit && showSuccess);

  return {
    isEdit,
    sitesLoading,
    categories,
    name,
    setName,
    category,
    setCategory,
    siteId,
    setSiteId,
    effectiveSiteId,
    quantity,
    setQuantity,
    unit,
    setUnit,
    status,
    setStatus,
    used,
    setUsed,
    unitPrice,
    setUnitPrice,
    totalCost,
    purchaseDate,
    setPurchaseDate,
    supplier,
    setSupplier,
    notes,
    setNotes,
    isLoadingInitial,
    notFound,
    isSaving,
    errors,
    clearFieldError,
    errorDialogMessage,
    errorKind,
    dismissErrorDialog: () => {
      setErrorDialogMessage(null);
      setErrorKind(null);
    },
    showAddCategoryModal,
    setShowAddCategoryModal,
    showCreateSiteModal,
    setShowCreateSiteModal,
    showSuccess,
    savedLocally,
    savedMaterialName,
    siteOptions,
    categoryOptions,
    unitOptions,
    isSubmitDisabled,
    handleSave,
    handleSuccessClose,
    handleCancel,
    navigateBack,
    handleConfirmAddCategory,
    handleDeleteCategory,
  };
}
