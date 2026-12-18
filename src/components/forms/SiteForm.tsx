import React, {
  ComponentRef,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Keyboard, Pressable, TextInput, View } from 'react-native';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import { Text } from '@/components/primitives/text';
import { cn } from '@/lib/utils';
import { appDialog } from '@/lib/appDialog';
import { formatIndianNumberInput, stripIndianNumberFormatting } from '@/lib/finance';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { SiteStatus, SiteType } from '@/types/dashboard';
import { SITE_STATUS_OPTIONS, getSiteStatusStyle, normalizeSiteStatus } from '@/lib/siteStatus';
import { IconSizes } from '@/constants/theme';
import type { AppIconName } from '@/constants/icons';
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
import { SiteCoverPhoto } from '@/components/sites/SiteCoverPhoto';
import { SiteImageActionSheet } from '@/components/sites/SiteImageActionSheet';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { generateUUID, offlineQueue } from '@/services/offlineQueue';


// Shared UI Architecture
import { SiteFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { AppIcon } from '@/components/ui/AppIcon';
import { FormField } from '@/components/ui/FormField';
import { SegmentedControl, type SegmentedControlOption } from '@/components/ui/SegmentedControl';
import { TextField } from '@/components/ui/TextField';
import { DateField } from '@/components/ui/DateField';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';

dayjs.extend(customParseFormat);

const PROJECT_TYPE_ITEMS: readonly { key: SiteType; icon: AppIconName }[] = [
  { key: 'Residential', icon: 'home' },
  { key: 'Commercial', icon: 'sites' },
  { key: 'Renovation', icon: 'customWorkFallback' },
];

const PROJECT_TYPE_OPTIONS: readonly SegmentedControlOption<SiteType>[] =
  PROJECT_TYPE_ITEMS.map(({ key, icon }) => ({
    key,
    label: key,
    icon: (active) => (
      <AppIcon name={icon} size={IconSizes.sm} tone={active ? 'brand' : 'secondary'} />
    ),
  }));

function formatIsoToDisplay(iso?: string | null): string {
  if (!iso) return '';
  const parts = iso.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return iso;
}

export interface SiteFormHandle {
  submit: () => void;
  cancel: () => void;
}

export interface SiteFormState {
  isLoadingInitial: boolean;
  isSubmitting: boolean;
  canSubmit: boolean;
  hasUnsavedChanges: boolean;
}

export interface SiteFormProps {
  mode: 'create' | 'edit';
  siteId?: string;
  initialData?: {
    name?: string;
    location?: string;
    type?: SiteType;
    status?: SiteStatus;
    startDate?: string;
    expectedCompletion?: string;
    budget?: string;
    coverImagePath?: string | null;
  };
  onSuccess?: (site: SiteRow) => void;
  onClose?: () => void;
  onStateChange?: (state: SiteFormState) => void;
}

export const SiteForm = forwardRef<SiteFormHandle, SiteFormProps>(function SiteForm(
  {
    mode,
    siteId,
    initialData,
    onSuccess,
    onClose,
    onStateChange,
  },
  ref,
) {
  const isEdit = mode === 'edit';
  const { isOffline } = useNetworkStatus();

  const [name, setName] = useState(initialData?.name ?? '');
  const [location, setLocation] = useState(initialData?.location ?? '');
  const [projectType, setProjectType] = useState<SiteType>(
    initialData?.type ?? 'Residential'
  );
  const [projectStatus, setProjectStatus] = useState<SiteStatus>(
    normalizeSiteStatus(initialData?.status)
  );
  const [startDate, setStartDate] = useState(
    initialData?.startDate ? formatIsoToDisplay(initialData.startDate) : ''
  );
  const [expectedCompletion, setExpectedCompletion] = useState(
    initialData?.expectedCompletion
      ? formatIsoToDisplay(initialData.expectedCompletion)
      : ''
  );
  const [budget, setBudget] = useState(
    initialData?.budget != null ? formatIndianNumberInput(String(initialData.budget)) : ''
  );
  const [existingCoverPath, setExistingCoverPath] = useState<string | null>(
    initialData?.coverImagePath ?? null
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
              ? stripIndianNumberFormatting(String(initialData.budget))
              : '',
        }
      : null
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

  // Field refs for focus chaining
  const locationInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const budgetInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const isMountedRef = useRef(true);
  const submittingRef = useRef(false);
  const pendingCreateIdRef = useRef<string | null>(null);
  const submittedCreateRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Fetch initial site data if editing and not provided
  useEffect(() => {
    if (isEdit && siteId && !initialData) {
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
              name: data.name.trim(),
              location: data.location.trim(),
              projectType: data.type as SiteType,
              projectStatus: normalizeSiteStatus(data.status),
              startDate: loadedStart,
              expectedCompletion: loadedExpected,
              budget: stripIndianNumberFormatting(loadedBudget),
            });
          }
        } catch (err) {
          console.error('[SiteForm] Load error:', err);
          if (isMounted) {
            setErrorKind('load');
            setErrorDialogMessage('Failed to load site information.');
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
  }, [isEdit, siteId, initialData]);

  const parsedStartDate = useMemo(
    () => (startDate ? dayjs(startDate, 'DD/MM/YYYY').toDate() : undefined),
    [startDate]
  );
  const parsedExpectedCompletion = useMemo(
    () =>
      expectedCompletion
        ? dayjs(expectedCompletion, 'DD/MM/YYYY').toDate()
        : undefined,
    [expectedCompletion]
  );

  const validate = () => {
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
  };

  const handleSubmit = async () => {
    if (submittingRef.current || isSubmitting || (!isEdit && submittedCreateRef.current) || !validate()) return;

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
              existingCoverPath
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
                    void handleSubmit();
                  },
                },
              ],
              'warning'
            );
            return;
          } finally {
            if (isMountedRef.current) setUploadingPhoto(false);
          }
        }
      }

      if (!isMountedRef.current) return;
      Keyboard.dismiss();
      submittingRef.current = false;
      setIsSubmitting(false);
      setSavedLocally(offlineQueue.consumeEnqueuedOffline(result.id) || isOffline);
      setSavedSiteName(siteName);
      setShowSuccess(true);
      if (onSuccess) {
        onSuccess(result);
      }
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
  };

  const isFormValid =
    name.trim().length > 0 &&
    location.trim().length > 0 &&
    stripIndianNumberFormatting(budget).length > 0 &&
    (isEdit || startDate.trim().length > 0);

  const hasChanges = useMemo(() => {
    if (!isEdit) return true;
    if (!initialSnapshot) return false;
    return (
      name.trim() !== initialSnapshot.name ||
      location.trim() !== initialSnapshot.location ||
      projectType !== initialSnapshot.projectType ||
      projectStatus !== initialSnapshot.projectStatus ||
      startDate !== initialSnapshot.startDate ||
      expectedCompletion !== initialSnapshot.expectedCompletion ||
      stripIndianNumberFormatting(budget) !== initialSnapshot.budget ||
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

  const hasUnsavedChanges = isEdit
    ? hasChanges
    : Boolean(
        name.trim() ||
          location.trim() ||
          stripIndianNumberFormatting(budget) ||
          startDate.trim() ||
          expectedCompletion.trim() ||
          pendingLocalUri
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

  useImperativeHandle(
    ref,
    () => ({
      submit: () => {
        void handleSubmit();
      },
      cancel: handleCancel,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [handleCancel, name, location, projectType, projectStatus, startDate, expectedCompletion, budget, pendingLocalUri, removeRequested, existingCoverPath, retrySiteId, isSubmitting],
  );

  if (isLoadingInitial) {
    return (
      <View className="py-sm">
        <SiteFormSkeleton />
      </View>
    );
  }

  return (
    <View className="pt-xs">
      {/* Compact Cover Photo Card */}
      <SiteCoverPhoto
        variant="form"
        coverImagePath={removeRequested ? null : existingCoverPath}
        localUri={pendingLocalUri}
        uploading={uploadingPhoto}
        disabled={isSubmitting || uploadingPhoto}
        showOptionalLabel
        onPressAction={() => setPhotoSheetVisible(true)}
        className="mb-smd"
      />

      {/* Site Name */}
      <FormField id="name" label="Site Name" required error={errors.name} className="mb-smd">
        <TextField
          id="name"
          placeholder="e.g. Green Villa Phase 2"
          value={name}
          onChangeText={(v) => {
            setName(v);
            if (errors.name) setErrors((e) => ({ ...e, name: '' }));
          }}
          leftIcon={
            <AppIcon
              name="site"
              size={IconSizes.md}
              tone={errors.name ? 'error' : 'secondary'}
            />
          }
          editable={!isSubmitting}
          returnKeyType="next"
          nextFieldRef={locationInputRef}
          error={errors.name}
        />
      </FormField>

      {/* Location */}
      <FormField
        id="location"
        label="Location"
        required
        error={errors.location}
        className="mb-smd"
      >
        <TextField
          ref={locationInputRef}
          id="location"
          placeholder="Enter site location / address"
          value={location}
          onChangeText={(v) => {
            setLocation(v);
            if (errors.location) setErrors((e) => ({ ...e, location: '' }));
          }}
          leftIcon={
            <AppIcon
              name="location"
              size={IconSizes.md}
              tone={errors.location ? 'error' : 'secondary'}
            />
          }
          editable={!isSubmitting}
          returnKeyType="next"
          nextFieldRef={budgetInputRef}
          error={errors.location}
        />
      </FormField>

      {/* Project Type */}
      <FormField label="Project Type" className="mb-smd">
        <SegmentedControl<SiteType>
          variant="subtle"
          layout="vertical"
          disabled={isSubmitting}
          options={PROJECT_TYPE_OPTIONS}
          value={projectType}
          onChange={setProjectType}
        />
      </FormField>

      {/* Project Status */}
      <FormField label="Project Status" className="mb-smd">
        <View
          className="flex-row items-center bg-surface-muted border border-border-subtle rounded-input p-xs gap-xs"
          accessibilityRole="radiogroup"
        >
          {SITE_STATUS_OPTIONS.map((statusOption) => {
            const isActive = statusOption === projectStatus;
            const statusStyle = getSiteStatusStyle(statusOption);
            return (
              <Pressable
                key={statusOption}
                accessibilityRole="radio"
                accessibilityState={{ selected: isActive, disabled: isSubmitting }}
                className={cn(
                  'flex-1 min-h-touch-compact rounded-sm border px-sm py-xs flex-row items-center justify-center gap-xs active:opacity-pressed',
                  isActive
                    ? statusStyle.containerClass
                    : 'border-transparent bg-transparent',
                  isSubmitting && 'opacity-disabled'
                )}
                onPress={() => setProjectStatus(statusOption)}
                disabled={isSubmitting}
              >
                <View className={cn('w-2 h-2 rounded-full shrink-0', statusStyle.dotClass)} />
                <Text
                  variant="default"
                  numberOfLines={1}
                  className={cn(
                    'text-tab shrink',
                    isActive ? statusStyle.textClass : 'text-foreground-secondary'
                  )}
                >
                  {statusOption}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </FormField>

      {/* Start Date & Expected End */}
      <View className="flex-row gap-smd mb-smd">
        <View className="flex-1">
          <FormField
            id="startDate"
            label="Start Date"
            required={!isEdit}
            error={errors.startDate}
            className="mb-0"
          >
            <DateField
              value={startDate}
              placeholder="DD/MM/YYYY"
              error={errors.startDate}
              disabled={isSubmitting}
              onChange={(_date, formatted) => {
                setStartDate(formatted);
                if (errors.startDate) setErrors((e) => ({ ...e, startDate: '' }));
                if (
                  parsedExpectedCompletion &&
                  dayjs(formatted, 'DD/MM/YYYY').isAfter(
                    dayjs(parsedExpectedCompletion),
                    'day'
                  )
                ) {
                  setExpectedCompletion('');
                }
              }}
            />
          </FormField>
        </View>

        <View className="flex-1">
          <FormField id="expectedCompletion" label="Expected End" className="mb-0">
            <DateField
              value={expectedCompletion}
              minDate={parsedStartDate}
              placeholder="DD/MM/YYYY"
              disabled={isSubmitting}
              onChange={(_date, formatted) => {
                setExpectedCompletion(formatted);
              }}
            />
          </FormField>
        </View>
      </View>

      {/* Project Budget */}
      <FormField
        id="budget"
        label="Project Budget"
        required
        error={errors.budget}
        className="mb-0"
      >
        <TextField
          ref={budgetInputRef}
          id="budget"
          placeholder="e.g. 50,00,000"
          value={budget}
          onChangeText={(v) => {
            setBudget(formatIndianNumberInput(v));
            if (errors.budget) setErrors((e) => ({ ...e, budget: '' }));
          }}
          leftIcon={
            <AppIcon
              name="currency"
              size={IconSizes.md}
              tone={errors.budget ? 'error' : 'brand'}
            />
          }
          containerClassName={errors.budget ? undefined : 'bg-brand-bg'}
          className={budget.length > 0 ? 'font-semibold text-heading' : undefined}
          keyboardType="decimal-pad"
          returnKeyType="done"
          onSubmitEditing={handleSubmit}
          editable={!isSubmitting}
          error={errors.budget}
        />
      </FormField>

      {/* Success Dialog */}
      <SuccessDialog
        visible={showSuccess}
        title={savedLocally ? 'Saved Locally' : isEdit ? 'Changes Saved' : 'Site Created'}
        message={
          savedLocally
            ? `"${savedSiteName || 'Site'}" has been saved to this device and will sync automatically once an internet connection is available.`
            : isEdit
            ? `"${savedSiteName || 'Site'}" has been successfully updated.`
            : `"${savedSiteName || 'Site'}" has been successfully created.`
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
        onRetry={errorKind === 'submit' ? handleSubmit : undefined}
      />

      <SiteImageActionSheet
        visible={photoSheetVisible}
        hasImage={Boolean(pendingLocalUri || (!removeRequested && existingCoverPath))}
        onClose={() => setPhotoSheetVisible(false)}
        onTakePhoto={async () => {
          if (isSubmitting || uploadingPhoto) return;
          try {
            const picked = await pickAndCompressSiteImage('camera');
            if (picked) {
              setPendingLocalUri(picked.uri);
              setRemoveRequested(false);
            }
          } catch (err) {
            setErrorKind('photo');
            setErrorDialogMessage(err instanceof Error ? err.message : 'Unable to capture photo.');
          }
        }}
        onChooseGallery={async () => {
          if (isSubmitting || uploadingPhoto) return;
          try {
            const picked = await pickAndCompressSiteImage('gallery');
            if (picked) {
              setPendingLocalUri(picked.uri);
              setRemoveRequested(false);
            }
          } catch (err) {
            setErrorKind('photo');
            setErrorDialogMessage(err instanceof Error ? err.message : 'Unable to select photo.');
          }
        }}
        onRemovePhoto={() => {
          setPhotoSheetVisible(false);
          setShowRemovePhotoConfirm(true);
        }}
      />

      <ConfirmDeleteDialog
        visible={showRemovePhotoConfirm}
        title="Remove Site Photo?"
        message="This will remove the cover photo for this site."
        confirmText="Remove"
        onConfirm={() => {
          setPendingLocalUri(null);
          setRemoveRequested(true);
          setShowRemovePhotoConfirm(false);
        }}
        onCancel={() => setShowRemovePhotoConfirm(false)}
      />
    </View>
  );
});
