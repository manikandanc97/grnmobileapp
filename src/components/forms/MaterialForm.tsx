import React, { ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, TextInput, View } from 'react-native';
import { router, useNavigation, usePathname } from 'expo-router';
import { safeGoBack, type StackNavigationLike } from '@/lib/navigationHistory';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { Text } from '@/components/primitives/text';
import { cn } from '@/lib/utils';
import { useSites } from '@/hooks/useSites';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { generateUUID, offlineQueue } from '@/services/offlineQueue';
import {
  createMaterial,
  updateMaterial,
  getMaterialById,
  CreateMaterialParams,
} from '@/services/materials';
import { useMasterData, validateCategoryName, mergeUniqueCategories } from '@/hooks/useMasterData';
import { MaterialItem, MaterialCategory, MaterialUnit, MaterialStatus } from '@/types/dashboard';
import { calculateMaterialCost } from '@/lib/finance';
import { parseSafeDate } from '@/lib/dateUtils';
import { appDialog } from '@/lib/appDialog';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';

import { Money } from '@/components/ui/Money';

// Shared UI Architecture
import { FormScreen } from '@/components/ui/FormScreen';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { MaterialFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { OptionalDetails } from '@/components/ui/OptionalDetails';
import { FormField } from '@/components/ui/FormField';
import { TextField } from '@/components/ui/TextField';
import { SelectField, SelectOption } from '@/components/ui/SelectField';
import { DateField } from '@/components/ui/DateField';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { Button } from '@/components/ui/Button';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { TextPromptModal } from '@/components/ui/TextPromptModal';
import { SiteFormModal } from '@/components/sites/SiteFormModal';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast, createMutationAttemptId } from '@/lib/toast';

function formatLocalYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const MATERIAL_STATUSES: MaterialStatus[] = [
  'Available',
  'Low Stock',
  'Pending',
  'Out of Stock',
];

export interface MaterialFormProps {
  mode: 'create' | 'edit';
  materialId?: string;
  lockSite?: boolean;
  initialData?: Partial<CreateMaterialParams & { purchaseDate?: Date; supplier?: string; notes?: string }>;
  onSuccess?: (material: MaterialItem) => void;
}

export function MaterialForm({
  mode,
  materialId,
  lockSite = false,
  initialData,
  onSuccess,
}: MaterialFormProps) {
  const isEdit = mode === 'edit';

  const { sites, loading: sitesLoading } = useSites();
  const { categories, units, addCategory, deleteCategory } = useMasterData();
  const { isOffline } = useNetworkStatus();

  const [name, setName] = useState(initialData?.name ?? '');
  const [category, setCategory] = useState<MaterialCategory>(
    (initialData?.category as MaterialCategory) ?? ''
  );
  const [siteId, setSiteId] = useState<string>(initialData?.site_id ?? '');
  const [quantity, setQuantity] = useState(
    initialData?.quantity !== undefined ? String(initialData.quantity) : ''
  );
  const [unit, setUnit] = useState<MaterialUnit>(
    (initialData?.unit as MaterialUnit) ?? ''
  );
  const [status, setStatus] = useState<MaterialStatus>(
    initialData?.status ?? 'Available'
  );
  const [used, setUsed] = useState(
    initialData?.used !== undefined ? String(initialData.used) : '0'
  );
  const [received, setReceived] = useState(
    initialData?.received !== undefined ? String(initialData.received) : ''
  );
  const initialQtyRef = useRef<number | null>(
    initialData?.quantity !== undefined ? Number(initialData.quantity) : null
  );
  const initialReceivedRef = useRef<number | null>(
    initialData?.received !== undefined ? Number(initialData.received) : null
  );
  const [unitPrice, setUnitPrice] = useState(
    initialData?.unit_price !== undefined ? String(initialData.unit_price) : ''
  );

  const totalCost = useMemo(() => {
    return calculateMaterialCost(Number(quantity), Number(unitPrice));
  }, [quantity, unitPrice]);

  const [purchaseDate, setPurchaseDate] = useState<Date>(
    initialData?.purchaseDate ?? new Date()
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

  // Input refs for focus chaining
  const quantityInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const usedInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const supplierInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const notesInputRef = useRef<ComponentRef<typeof TextInput>>(null);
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

  // New entries default to initialData.site_id if provided, or allow selecting from active sites
  const effectiveSiteId = siteId || initialData?.site_id || '';

  // Fetch initial material data if editing and not provided
  useEffect(() => {
    if (isEdit && materialId && !initialData) {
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
          if (data) {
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
          }
        } catch (err) {
          console.error('[MaterialForm] Load error:', err);
          if (isMounted) {
            setErrorKind('load');
            setErrorDialogMessage('Failed to load material details.');
          }
        } finally {
          if (isMounted) {
            setIsLoadingInitial(false);
          }
        }
      })();

      return () => {
        isMounted = false;
      };
    }
  }, [isEdit, materialId, initialData]);

  const validateForm = () => {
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
  };

  const handleSave = async () => {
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
      if (onSuccess) {
        onSuccess(result);
      }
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
  };

  const pathname = usePathname();
  const navigation = useNavigation();

  const handleSuccessClose = () => {
    allowNextNavigation();
    setShowSuccess(false);
    safeGoBack(router, pathname, '/(app)/materials', navigation as unknown as StackNavigationLike);
  };

  const handleAddCategory = () => {
    setShowAddCategoryModal(true);
  };

  const handleConfirmAddCategory = async (rawCategory: string) => {
    const res = await addCategory(rawCategory);
    if (res.success && res.category) {
      setCategory(res.category as MaterialCategory);
      if (errors.category) setErrors((e) => ({ ...e, category: '' }));
      setShowAddCategoryModal(false);
      toast.success('Category Added', `"${res.category}" added to material categories.`, undefined, createMutationAttemptId('category-add'));
    } else if (res.message) {
      appDialog.warning('Invalid Category', res.message);
    }
  };

  const handleDeleteCategory = async (cat: string) => {
    const result = await deleteCategory(cat);
    if (!result.success) {
      appDialog.error('Cannot Delete', result.message);
    } else {
      if (category === cat) setCategory('' as MaterialCategory);
    }
  };

  const siteOptions: SelectOption[] = useMemo(
    () =>
      sites
        .filter((s) => (isEdit ? s.status !== 'Completed' || s.id === effectiveSiteId : s.status !== 'Completed'))
        .map((s) => ({ label: s.name, value: s.id, sublabel: s.location })),
    [sites, isEdit, effectiveSiteId]
  );
  const categoryOptions: SelectOption[] = useMemo(
    () =>
      mergeUniqueCategories(categories, category ? [category] : []).map((c) => ({
        label: c,
        value: c,
      })),
    [categories, category]
  );
  const unitOptions: SelectOption[] = useMemo(
    () => units.map((u) => ({ label: u, value: u })),
    [units]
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
          notes.trim()
      );

  const { confirmDiscard, allowNextNavigation } = useUnsavedChangesGuard({
    hasUnsavedChanges: hasUnsavedChanges && !showSuccess,
    isSubmitting: isSaving,
  });

  const handleCancel = () => {
    confirmDiscard(() =>
      safeGoBack(router, pathname, '/(app)/materials', navigation as unknown as StackNavigationLike),
    );
  };

  if (isLoadingInitial) {
    return (
      <FormScreen
        title="Edit Material"
        subtitle="Update the stock or purchase details."
        showBack
        fallback="/(app)/materials"
      >
        <MaterialFormSkeleton />
      </FormScreen>
    );
  }

  if (isEdit && notFound) {
    return (
      <FormScreen
        title="Material Not Found"
        subtitle="This material record is no longer available."
        showBack
        fallback="/(app)/materials"
      >
        <EmptyState
          title="Material not found"
          description="It may have been deleted or belongs to a removed site."
          actionLabel="Go Back"
          onAction={() =>
            safeGoBack(router, pathname, '/(app)/materials', navigation as unknown as StackNavigationLike)
          }
        />
      </FormScreen>
    );
  }

  const isSubmitDisabled = !isFormValid || !hasChanges || isSaving || (!isEdit && showSuccess);
  const showMutedDisabled = isSubmitDisabled && !isSaving;

  return (
    <FormScreen
      title={isEdit ? 'Edit Material' : 'Add Material'}
      subtitle={
        isEdit
          ? 'Update the stock or purchase details.'
          : 'Choose a site and enter the material quantity.'
      }
      showBack
      onBack={handleCancel}
      fallback="/(app)/materials"
      bottomBar={
        <BottomActionBar>
          <Button
            title="Cancel"
            variant="outline"
            icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
            onPress={handleCancel}
            disabled={isSaving}
            className="flex-1"
          />
          <Button
            title={isEdit ? 'Save Changes' : 'Save Material'}
            variant="primary"
            icon={
              <AppIcon
                name="save"
                size={IconSizes.sm}
                tone={showMutedDisabled ? 'muted' : 'onPrimary'}
              />
            }
            onPress={handleSave}
            loading={isSaving}
            disabled={isSubmitDisabled}
            className={cn(
              'flex-1',
              showMutedDisabled && 'bg-surface-muted border border-border opacity-100',
            )}
            textClassName={showMutedDisabled ? 'text-muted' : undefined}
          />
        </BottomActionBar>
      }
    >
      <View className="pt-xs">
        <FormField id="name" label="Material Name" required error={errors.name}>
          <TextField
            id="name"
            placeholder="e.g. Ramco Cement Grade 43"
            value={name}
            onChangeText={(v) => {
              setName(v);
              if (errors.name) setErrors((e) => ({ ...e, name: '' }));
            }}
            leftIcon={
              <AppIcon
                name="materials"
                size={IconSizes.md}
                tone={errors.name ? 'error' : 'secondary'}
              />
            }
            error={errors.name}
            returnKeyType="next"
            editable={!isSaving}
          />
        </FormField>

        <View className="flex-row gap-smd mb-smd">
          <View className="flex-1">
            <FormField id="category" label="Category" required error={errors.category} className="mb-0">
              <SelectField
                value={category}
                options={categoryOptions}
                onChange={(v) => {
                  setCategory(v as MaterialCategory);
                  if (errors.category) setErrors((e) => ({ ...e, category: '' }));
                }}
                placeholder="Select Category"
                onAddOption={handleAddCategory}
                onDeleteOption={handleDeleteCategory}
                manageLabel="Add Category"
                error={errors.category}
                disabled={isSaving}
              />
            </FormField>
          </View>

          <View className="flex-1">
            <FormField id="unit" label="Unit" required error={errors.unit} className="mb-0">
              <SelectField
                value={unit}
                options={unitOptions}
                onChange={(v) => {
                  setUnit(v as MaterialUnit);
                  if (errors.unit) setErrors((e) => ({ ...e, unit: '' }));
                }}
                placeholder="Select Unit"
                error={errors.unit}
                disabled={isSaving}
              />
            </FormField>
          </View>
        </View>

        <FormField id="siteId" label="Site" required error={errors.siteId}>
          {((!isEdit && initialData?.site_id) || lockSite) ? (
            <TextField
              value={siteOptions.find((option) => option.value === effectiveSiteId)?.label || (sitesLoading ? 'Loading site...' : 'Selected site')}
              editable={false}
              leftIcon={<AppIcon name="site" size={IconSizes.md} tone="secondary" />}
            />
          ) : !sitesLoading && siteOptions.length === 0 ? (
            <View className="gap-sm">
              <Text variant="small" className="text-foreground-secondary">
                No active sites available. Create an active site before adding materials.
              </Text>
              <Button
                title="Create Site"
                variant="outline"
                icon={<AppIcon name="create" size={IconSizes.sm} tone="brand" />}
                onPress={() => setShowCreateSiteModal(true)}
              />
            </View>
          ) : (
            <SelectField
              value={effectiveSiteId}
              options={siteOptions}
              onChange={(v) => {
                setSiteId(v);
                if (errors.siteId) setErrors((e) => ({ ...e, siteId: '' }));
              }}
              placeholder={sitesLoading ? 'Loading sites...' : 'Select Site'}
              leftIcon={<AppIcon name="site" size={IconSizes.md} tone="secondary" />}
              error={errors.siteId}
              disabled={isSaving}
            />
          )}
        </FormField>

        {isEdit ? (
          <FormField label="Inventory Status">
            <SegmentedControl<MaterialStatus>
              variant="subtle"
              disabled={isSaving}
              value={status}
              onChange={setStatus}
              options={MATERIAL_STATUSES.map((st) => ({
                key: st,
                label: st,
              }))}
            />
          </FormField>
        ) : null}

        <View className="flex-row gap-smd mb-smd">
          <View className="flex-1">
            <FormField id="quantity" label="Total Stock" required error={errors.quantity} className="mb-0">
              <TextField
                ref={quantityInputRef}
                id="quantity"
                placeholder="0.00"
                keyboardType="numeric"
                value={quantity}
                onChangeText={(v) => {
                  setQuantity(v);
                  if (errors.quantity) setErrors((e) => ({ ...e, quantity: '' }));
                }}
                leftIcon={
                  <AppIcon
                    name="quantity"
                    size={IconSizes.md}
                    tone={errors.quantity ? 'error' : 'secondary'}
                  />
                }
                returnKeyType="next"
                nextFieldRef={isEdit ? usedInputRef : undefined}
                error={errors.quantity}
                editable={!isSaving}
              />
            </FormField>
          </View>

          <View className="flex-1">
            <FormField id="unitPrice" label="Unit Price (₹)" error={errors.unitPrice} className="mb-0">
              <TextField
                id="unitPrice"
                placeholder="0.00"
                keyboardType="numeric"
                value={unitPrice}
                onChangeText={(v) => {
                  setUnitPrice(v);
                  if (errors.unitPrice) setErrors((e) => ({ ...e, unitPrice: '' }));
                }}
                leftIcon={
                  <AppIcon
                    name="currency"
                    size={IconSizes.md}
                    tone={errors.unitPrice ? 'error' : 'brand'}
                  />
                }
                containerClassName={errors.unitPrice ? undefined : 'bg-brand-bg'}
                className={unitPrice.length > 0 ? 'font-semibold text-heading' : undefined}
                returnKeyType="next"
                nextFieldRef={isEdit ? usedInputRef : supplierInputRef}
                error={errors.unitPrice}
                editable={!isSaving}
              />
            </FormField>
          </View>
        </View>

        <View className="flex-row justify-between items-center bg-brand-bg border border-border-subtle px-md py-smd rounded-input mb-smd">
          <Text variant="default" className="text-form-label text-foreground-secondary">
            Total Cost
          </Text>
          <Money amount={totalCost} className="text-financial-large text-brand" />
        </View>

        {isEdit ? (
          <FormField id="used" label="Used Quantity" error={errors.used}>
            <TextField
              ref={usedInputRef}
              id="used"
              placeholder="0.00"
              keyboardType="numeric"
              value={used}
              onChangeText={(v) => {
                setUsed(v);
                if (errors.used) setErrors((e) => ({ ...e, used: '' }));
              }}
              leftIcon={
                <AppIcon
                  name="stockOut"
                  size={IconSizes.md}
                  tone={errors.used ? 'error' : 'secondary'}
                />
              }
              returnKeyType="next"
              error={errors.used}
              editable={!isSaving}
            />
          </FormField>
        ) : null}

        <FormField id="purchaseDate" label="Purchase Date">
          <DateField
            value={purchaseDate}
            onChange={(d) => setPurchaseDate(d)}
            disabled={isSaving}
          />
        </FormField>

        <OptionalDetails initiallyOpen={isEdit || Boolean(supplier || notes)}>
          <FormField id="supplier" label="Supplier">
            <TextField
              ref={supplierInputRef}
              id="supplier"
              placeholder="Supplier Name"
              value={supplier}
              onChangeText={setSupplier}
              leftIcon={<AppIcon name="supplier" size={IconSizes.md} tone="secondary" />}
              returnKeyType="next"
              nextFieldRef={notesInputRef}
              editable={!isSaving}
            />
          </FormField>

          <FormField id="notes" label="Notes" className="mb-0">
            <TextField
              ref={notesInputRef}
              id="notes"
              placeholder="Any additional notes or specifications..."
              multiline
              numberOfLines={4}
              value={notes}
              onChangeText={setNotes}
              editable={!isSaving}
            />
          </FormField>
        </OptionalDetails>
      </View>

      {/* Success Dialog */}
      <SuccessDialog
        visible={showSuccess}
        title={savedLocally ? 'Saved Locally' : isEdit ? 'Changes Saved' : 'Material Added'}
        message={
          savedLocally
            ? `"${savedMaterialName || 'Material'}" has been saved to this device and will sync automatically once an internet connection is available.`
            : isEdit
            ? `"${savedMaterialName || 'Material'}" has been updated.`
            : `"${savedMaterialName || 'Material'}" has been successfully added.`
        }
        buttonText="Done"
        onClose={handleSuccessClose}
      />

      {/* Error Dialog */}
      <ErrorDialog
        visible={Boolean(errorDialogMessage)}
        message={errorDialogMessage || 'Something went wrong.'}
        onClose={() => {
          setErrorDialogMessage(null);
          setErrorKind(null);
        }}
        onRetry={errorKind === 'save' ? handleSave : undefined}
      />

      {/* Cross-Platform Custom Category Modal */}
      <TextPromptModal
        visible={showAddCategoryModal}
        title="New Category"
        message="Enter a custom material category name:"
        placeholder="e.g. Waterproofing"
        confirmText="Add"
        validate={(val) => {
          const res = validateCategoryName(val, categories);
          return res.valid ? null : (res.error || 'Invalid category name.');
        }}
        onConfirm={handleConfirmAddCategory}
        onCancel={() => setShowAddCategoryModal(false)}
      />

      <SiteFormModal
        visible={showCreateSiteModal}
        mode="create"
        onClose={() => setShowCreateSiteModal(false)}
        onSuccess={(createdSite) => {
          setSiteId(createdSite.id);
          if (errors.siteId) setErrors((e) => ({ ...e, siteId: '' }));
        }}
      />
    </FormScreen>
  );
}
