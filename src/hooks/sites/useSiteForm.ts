import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import { appDialog } from '@/lib/appDialog';
import { formatIndianNumberInput, stripIndianNumberFormatting } from '@/lib/finance';
import { normalizeFormText, normalizeNumericInput } from '@/lib/formDirtyState';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { SiteStatus, SiteType } from '@/types/dashboard';
import { normalizeSiteStatus } from '@/lib/siteStatus';
import { SiteRow } from '@/types/database';
import {
  createSite,
  updateSite,
  getSiteById,
  CreateSiteParams,
} from '@/services/sites';
import {
  pickAndCompressSiteImage,
  uploadAndAttachSiteCoverImage,
  removeSiteCoverImage,
} from '@/services/siteImages';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { generateUUID, offlineQueue } from '@/services/offlineQueue';
export interface SiteFormState {
  isLoadingInitial: boolean;
  isSubmitting: boolean;
  canSubmit: boolean;
  hasUnsavedChanges: boolean;
}

dayjs.extend(customParseFormat);

function formatIsoToDisplay(iso?: string | null): string {
  if (!iso) return '';
  const parts = iso.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return iso;
}

export interface SiteFormInitialData {
  name?: string;
  location?: string;
  type?: SiteType;
  status?: SiteStatus;
  startDate?: string;
  expectedCompletion?: string;
  budget?: string;
  coverImagePath?: string | null;
}

interface UseSiteFormParams {
  mode: 'create' | 'edit';
  siteId?: string;
  initialData?: SiteFormInitialData;
  onSuccess?: (site: SiteRow) => void;
  onClose?: () => void;
  onStateChange?: (state: SiteFormState) => void;
}

export function useSiteForm({
  mode,
  siteId,
  initialData,
  onSuccess,
  onClose,
  onStateChange,
}: UseSiteFormParams) {
  const isEdit = mode === 'edit';
  const { isOffline } = useNetworkStatus();

  const [name, setName] = useState(initialData?.name ?? '');
  const [location, setLocation] = useState(initialData?.location ?? '');
  const [projectType, setProjectType] = useState<SiteType>(
    initialData?.type ?? 'Residential',
  );
  const [projectStatus, setProjectStatus] = useState<SiteStatus>(
    normalizeSiteStatus(initialData?.status),
  );
  const [startDate, setStartDate] = useState(
    initialData?.startDate ? formatIsoToDisplay(initialData.startDate) : '',
  );
  const [expectedCompletion, setExpectedCompletion] = useState(
    initialData?.expectedCompletion
      ? formatIsoToDisplay(initialData.expectedCompletion)
      : '',
  );
  const [budget, setBudget] = useState(
    initialData?.budget != null ? formatIndianNumberInput(String(initialData.budget)) : '',
  );
  const [existingCoverPath, setExistingCoverPath] = useState<string | null>(
    initialData?.coverImagePath ?? null,
  );
  const [pendingLocalUri, setPendingLocalUri] = useState<string | null>(null);
  const [removeRequested, setRemoveRequested] = useState(false);
  const [photoSheetVisible, setPhotoSheetVisible] = useState(false);
  const [showRemovePhotoConfirm, setShowRemovePhotoConfirm] = useState(false);
  const [initialSnapshot, setInitialSnapshot] = useState(() =>
    isEdit && initialData
      ? {
          name: (initialData.name ?? '').trim(),
          location: (initialData.location ?? '').trim(),
          projectType: (initialData.type ?? 'Residential') as SiteType,
          projectStatus: normalizeSiteStatus(initialData.status),
          startDate: initialData.startDate ? formatIsoToDisplay(initialData.startDate) : '',
          expectedCompletion: initialData.expectedCompletion
            ? formatIsoToDisplay(initialData.expectedCompletion)
            : '',
          budget:
            initialData.budget != null
              ? normalizeNumericInput(stripIndianNumberFormatting(String(initialData.budget)))
              : '',
        }
      : null,
  );
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [retrySiteId, setRetrySiteId] = useState<string | null>(null);

  const [isLoadingInitial, setIsLoadingInitial] = useState(isEdit && !initialData);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [errorDialogMessage, setErrorDialogMessage] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<'load' | 'photo' | 'submit' | null>(null);
  const [showSuccess, setShowSuccess] = useState(false);
  const [savedLocally, setSavedLocally] = useState(false);
  const [savedSiteName, setSavedSiteName] = useState('');

  const isMountedRef = useRef(true);
  const submittingRef = useRef(false);
  const pendingCreateIdRef = useRef<string | null>(null);
  const submittedCreateRef = useRef(false);
  const handleSubmitRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isEdit || !siteId || initialData) return;
    let isMounted = true;
    (async () => {
      try {
        setIsLoadingInitial(true);
        const data = await getSiteById(siteId);
        if (isMounted && data) {
          const loadedStart = formatIsoToDisplay(data.start_date);
          const loadedExpected = formatIsoToDisplay(data.expected_completion);
          const loadedBudget =
            data.budget != null ? formatIndianNumberInput(String(data.budget)) : '';
          setName(data.name);
          setLocation(data.location);
          setProjectType(data.type as SiteType);
          setProjectStatus(normalizeSiteStatus(data.status));
          setStartDate(loadedStart);
          setExpectedCompletion(loadedExpected);
          setBudget(loadedBudget);
          setExistingCoverPath(data.cover_image_path ?? null);
          setInitialSnapshot({
            name: normalizeFormText(data.name),
            location: normalizeFormText(data.location),
            projectType: data.type as SiteType,
            projectStatus: normalizeSiteStatus(data.status),
            startDate: loadedStart,
            expectedCompletion: loadedExpected,
            budget: normalizeNumericInput(stripIndianNumberFormatting(loadedBudget)),
          });
        }
      } catch (err) {
        console.error('[SiteForm] Load error:', err);
        if (isMounted) {
          setErrorKind('load');
          setErrorDialogMessage('Failed to load site information.');
        }
      } finally {
        if (isMounted) setIsLoadingInitial(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [isEdit, siteId, initialData]);

  const parsedStartDate = useMemo(
    () => (startDate ? dayjs(startDate, 'DD/MM/YYYY').toDate() : undefined),
    [startDate],
  );
  const parsedExpectedCompletion = useMemo(
    () =>
      expectedCompletion
        ? dayjs(expectedCompletion, 'DD/MM/YYYY').toDate()
        : undefined,
    [expectedCompletion],
  );

  const validate = useCallback(() => {
    const newErrors: Record<string, string> = {};
    const rawBudget = stripIndianNumberFormatting(budget);
    if (!name.trim()) newErrors.name = 'Site Name is required';
    if (!location.trim()) newErrors.location = 'Location is required';
    if (!isEdit && !startDate.trim()) {
      newErrors.startDate = 'Start Date is required';
    }
    if (!rawBudget) {
      newErrors.budget = 'Project Budget is required';
    } else if (!Number.isFinite(Number(rawBudget)) || Number(rawBudget) <= 0) {
      newErrors.budget = 'Please enter a valid positive budget';
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }, [budget, name, location, isEdit, startDate]);

  const rawBudgetForValidity = stripIndianNumberFormatting(budget);
  const parsedBudgetForValidity = Number(rawBudgetForValidity);
  const isFormValid =
    name.trim().length > 0 &&
    location.trim().length > 0 &&
    rawBudgetForValidity.length > 0 &&
    Number.isFinite(parsedBudgetForValidity) &&
    parsedBudgetForValidity > 0 &&
    (isEdit || startDate.trim().length > 0);

  const hasChanges = useMemo(() => {
    if (!isEdit) return true;
    if (!initialSnapshot) return false;
    return (
      normalizeFormText(name) !== initialSnapshot.name ||
      normalizeFormText(location) !== initialSnapshot.location ||
      projectType !== initialSnapshot.projectType ||
      projectStatus !== initialSnapshot.projectStatus ||
      normalizeFormText(startDate) !== initialSnapshot.startDate ||
      normalizeFormText(expectedCompletion) !== initialSnapshot.expectedCompletion ||
      normalizeNumericInput(stripIndianNumberFormatting(budget)) !== initialSnapshot.budget ||
      Boolean(pendingLocalUri) ||
      removeRequested
    );
  }, [
    isEdit,
    initialSnapshot,
    name,
    location,
    projectType,
    projectStatus,
    startDate,
    expectedCompletion,
    budget,
    pendingLocalUri,
    removeRequested,
  ]);

  const handleSubmit = useCallback(async () => {
    if (submittingRef.current || isSubmitting || (!isEdit && submittedCreateRef.current)) return;
    if (isEdit && !hasChanges) return;
    if (!validate()) return;

    submittingRef.current = true;
    setIsSubmitting(true);
    const siteName = name.trim();
    const rawBudget = stripIndianNumberFormatting(budget);

    try {
      let result: SiteRow;
      if (isEdit) {
        if (!siteId) {
          throw new Error('Site ID is missing for update operation.');
        }
        result = await updateSite(siteId, {
          name: siteName,
          location: location.trim(),
          type: projectType,
          status: projectStatus,
          startDate: startDate.trim() || undefined,
          expectedCompletion: expectedCompletion.trim(),
          budget: rawBudget || undefined,
        });

        if (pendingLocalUri) {
          setUploadingPhoto(true);
          try {
            const newPath = await uploadAndAttachSiteCoverImage(
              siteId,
              pendingLocalUri,
              existingCoverPath,
            );
            result = { ...result, cover_image_path: newPath };
          } finally {
            setUploadingPhoto(false);
          }
        } else if (removeRequested) {
          setUploadingPhoto(true);
          try {
            await removeSiteCoverImage(siteId, existingCoverPath);
            result = { ...result, cover_image_path: null };
          } finally {
            setUploadingPhoto(false);
          }
        }
      } else {
        const targetSiteId = retrySiteId;
        if (targetSiteId) {
          result = (await getSiteById(targetSiteId)) || ({ id: targetSiteId, name: siteName } as SiteRow);
        } else {
          if (!pendingCreateIdRef.current) {
            pendingCreateIdRef.current = generateUUID();
          }
          const payload: CreateSiteParams = {
            id: pendingCreateIdRef.current,
            name: siteName,
            location: location.trim(),
            type: projectType,
            status: projectStatus,
            startDate: startDate.trim() || undefined,
            expectedCompletion: expectedCompletion.trim() || undefined,
            budget: rawBudget || undefined,
          };
          result = await createSite(payload);
          submittedCreateRef.current = true;
          setRetrySiteId(result.id);
        }

        if (pendingLocalUri) {
          setUploadingPhoto(true);
          try {
            const newPath = await uploadAndAttachSiteCoverImage(result.id, pendingLocalUri);
            result = { ...result, cover_image_path: newPath };
          } catch (uploadErr) {
            if (!isMountedRef.current) return;
            setRetrySiteId(result.id);
            setUploadingPhoto(false);
            submittingRef.current = false;
            setIsSubmitting(false);
            const uploadMsg =
              uploadErr instanceof Error ? uploadErr.message : 'Failed to upload site photo.';
            appDialog.alert(
              'Site Created, Photo Upload Failed',
              `${uploadMsg}\n\nYou can retry uploading the photo or continue without it.`,
              [
                {
                  text: 'Continue Without Photo',
                  style: 'cancel',
                  onPress: () => {
                    setSavedSiteName(siteName);
                    setShowSuccess(true);
                  },
                },
                {
                  text: 'Retry Upload',
                  onPress: () => {
                    void handleSubmitRef.current();
                  },
                },
              ],
              'warning',
            );
            return;
          } finally {
            if (isMountedRef.current) setUploadingPhoto(false);
          }
        }
      }

      if (!isMountedRef.current) return;
      Keyboard.dismiss();
      if (isEdit) {
        setInitialSnapshot({
          name: siteName,
          location: location.trim(),
          projectType,
          projectStatus,
          startDate: startDate.trim(),
          expectedCompletion: expectedCompletion.trim(),
          budget: normalizeNumericInput(rawBudget),
        });
        setPendingLocalUri(null);
        setRemoveRequested(false);
        if (result.cover_image_path !== undefined) {
          setExistingCoverPath(result.cover_image_path ?? null);
        }
      }
      submittingRef.current = false;
      setIsSubmitting(false);
      setSavedLocally(offlineQueue.consumeEnqueuedOffline(result.id) || isOffline);
      setSavedSiteName(siteName);
      setShowSuccess(true);
      onSuccess?.(result);
    } catch (err) {
      submittingRef.current = false;
      if (!isMountedRef.current) return;
      const msg =
        err instanceof Error
          ? err.message
          : isEdit
            ? 'Failed to update site.'
            : 'Failed to create site.';
      setErrorKind('submit');
      setErrorDialogMessage(msg);
      setIsSubmitting(false);
    }
  }, [
    isSubmitting,
    isEdit,
    hasChanges,
    validate,
    name,
    budget,
    siteId,
    location,
    projectType,
    projectStatus,
    startDate,
    expectedCompletion,
    pendingLocalUri,
    existingCoverPath,
    removeRequested,
    retrySiteId,
    isOffline,
    onSuccess,
  ]);

  useEffect(() => {
    handleSubmitRef.current = handleSubmit;
  }, [handleSubmit]);

  const hasUnsavedChanges = isEdit
    ? hasChanges
    : Boolean(
        name.trim() ||
          location.trim() ||
          stripIndianNumberFormatting(budget) ||
          startDate.trim() ||
          expectedCompletion.trim() ||
          pendingLocalUri,
      );

  const canSubmit = isFormValid && hasChanges && !isSubmitting && (isEdit || !showSuccess);

  useEffect(() => {
    onStateChange?.({
      isLoadingInitial,
      isSubmitting,
      canSubmit,
      hasUnsavedChanges: hasUnsavedChanges && !showSuccess,
    });
  }, [onStateChange, isLoadingInitial, isSubmitting, canSubmit, hasUnsavedChanges, showSuccess]);

  const { confirmDiscard, allowNextNavigation } = useUnsavedChangesGuard({
    hasUnsavedChanges: hasUnsavedChanges && !showSuccess,
    isSubmitting,
  });

  const handleSuccessClose = useCallback(() => {
    allowNextNavigation();
    setShowSuccess(false);
    onClose?.();
  }, [allowNextNavigation, onClose]);

  const handleCancel = useCallback(() => {
    if (isSubmitting) return;
    confirmDiscard(() => {
      Keyboard.dismiss();
      onClose?.();
    });
  }, [isSubmitting, confirmDiscard, onClose]);

  const handlePickPhoto = useCallback(
    async (source: 'camera' | 'gallery') => {
      if (isSubmitting || uploadingPhoto) return;
      try {
        const picked = await pickAndCompressSiteImage(source);
        if (picked) {
          setPendingLocalUri(picked.uri);
          setRemoveRequested(false);
        }
      } catch (err) {
        setErrorKind('photo');
        setErrorDialogMessage(
          err instanceof Error
            ? err.message
            : source === 'camera'
              ? 'Unable to capture photo.'
              : 'Unable to select photo.',
        );
      }
    },
    [isSubmitting, uploadingPhoto],
  );

  const clearFieldError = useCallback((field: string) => {
    setErrors((e) => (e[field] ? { ...e, [field]: '' } : e));
  }, []);

  return {
    isEdit,
    name,
    setName,
    location,
    setLocation,
    projectType,
    setProjectType,
    projectStatus,
    setProjectStatus,
    startDate,
    setStartDate,
    expectedCompletion,
    setExpectedCompletion,
    parsedStartDate,
    parsedExpectedCompletion,
    budget,
    setBudget,
    existingCoverPath,
    pendingLocalUri,
    removeRequested,
    photoSheetVisible,
    setPhotoSheetVisible,
    showRemovePhotoConfirm,
    setShowRemovePhotoConfirm,
    uploadingPhoto,
    isLoadingInitial,
    isSubmitting,
    errors,
    clearFieldError,
    errorDialogMessage,
    errorKind,
    dismissErrorDialog: () => {
      setErrorDialogMessage(null);
      setErrorKind(null);
    },
    showSuccess,
    savedLocally,
    savedSiteName,
    handleSubmit,
    handleSuccessClose,
    handleCancel,
    handlePickPhoto,
    confirmRemovePhoto: () => {
      setPendingLocalUri(null);
      setRemoveRequested(true);
      setShowRemovePhotoConfirm(false);
    },
  };
}
