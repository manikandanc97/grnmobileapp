import React, { ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, TextInput, View } from 'react-native';
import { router, useNavigation, usePathname } from 'expo-router';
import { Building2, Check, MapPin } from 'lucide-react-native';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import { Text } from '@/components/primitives/text';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';
import { safeGoBack, type StackNavigationLike } from '@/lib/navigationHistory';
import { appDialog } from '@/lib/appDialog';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { SiteStatus, SiteType } from '@/types/dashboard';
import { SITE_STATUS_OPTIONS, normalizeSiteStatus } from '@/lib/siteStatus';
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
import { SiteCoverImage } from '@/components/sites/SiteCoverImage';
import { SiteImageActionSheet } from '@/components/sites/SiteImageActionSheet';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { generateUUID, offlineQueue } from '@/services/offlineQueue';


// Shared UI Architecture
import { FormScreen } from '@/components/ui/FormScreen';
import { SiteFormSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { FormField } from '@/components/ui/FormField';
import { TextField } from '@/components/ui/TextField';
import { DateField } from '@/components/ui/DateField';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { Button } from '@/components/ui/Button';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';

dayjs.extend(customParseFormat);

const PROJECT_TYPES: SiteType[] = ['Residential', 'Commercial', 'Renovation'];

function formatIsoToDisplay(iso?: string | null): string {
  if (!iso) return '';
  const parts = iso.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return iso;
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
}

export function SiteForm({
  mode,
  siteId,
  initialData,
  onSuccess,
}: SiteFormProps) {
  const theme = useTheme();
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
    initialData?.budget != null ? String(initialData.budget) : ''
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
          budget: initialData.budget != null ? String(initialData.budget).trim() : '',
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
            const loadedBudget = data.budget != null ? String(data.budget) : '';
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
              budget: loadedBudget.trim(),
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
    if (!name.trim()) newErrors.name = 'Site Name is required';
    if (!location.trim()) newErrors.location = 'Location is required';
    if (!isEdit && !startDate.trim()) {
      newErrors.startDate = 'Start Date is required';
    }
    if (!budget.trim()) {
      newErrors.budget = 'Project Budget is required';
    } else if (!Number.isFinite(Number(budget)) || Number(budget) <= 0) {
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
          budget: budget.trim() || undefined,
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
            budget: budget.trim() || undefined,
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
    budget.trim().length > 0 &&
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
      budget.trim() !== initialSnapshot.budget ||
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
    : Boolean(name.trim() || location.trim() || budget.trim() || startDate.trim() || expectedCompletion.trim() || pendingLocalUri);

  const { confirmDiscard, allowNextNavigation } = useUnsavedChangesGuard({
    hasUnsavedChanges: hasUnsavedChanges && !showSuccess,
    isSubmitting,
  });

  const navigation = useNavigation();
  const handleSuccessClose = () => {
    allowNextNavigation();
    setShowSuccess(false);
    safeGoBack(router, pathname, '/(app)/sites', navigation as unknown as StackNavigationLike);
  };

  const pathname = usePathname();
  const handleCancel = () => {
    if (isSubmitting) return;
    const leaveForm = () => {
      safeGoBack(router, pathname, '/(app)/sites', navigation as unknown as StackNavigationLike);
    };
    confirmDiscard(leaveForm);
  };

  if (isLoadingInitial) {
    return (
      <FormScreen
        title="Edit Site"
        subtitle="Update your site details."
        showBack
        fallback="/(app)/sites"
      >
        <SiteFormSkeleton />
      </FormScreen>
    );
  }

  return (
    <FormScreen
      title={isEdit ? 'Edit Site' : 'Create Site'}
      subtitle={
        isEdit
          ? 'Update your site details.'
          : 'Add your site name, location and budget.'
      }
      showBack
      onBack={handleCancel}
      fallback="/(app)/sites"
      bottomBar={
        <BottomActionBar>
          <Button
            title="Cancel"
            variant="secondary"
            onPress={handleCancel}
            disabled={isSubmitting}
          />
          <Button
            title={isEdit ? 'Save Changes' : 'Create Site'}
            variant="primary"
            icon={<Check size={18} color={theme.onPrimary} />}
            onPress={handleSubmit}
            loading={isSubmitting}
            disabled={!isFormValid || !hasChanges || isSubmitting || (!isEdit && showSuccess)}
            className="flex-2"
          />
        </BottomActionBar>
      }
    >
      {/* Optional Site Photo */}
      <View className="bg-surface rounded-card p-card border border-border-subtle shadow-sm mb-lg">
        <Text variant="h4" className="text-heading mb-md">
          SITE PHOTO (OPTIONAL)
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Select or change site cover photo"
          disabled={isSubmitting}
          onPress={() => setPhotoSheetVisible(true)}
          className="rounded-lg border border-border overflow-hidden bg-brand-bg relative active:opacity-pressed"
        >
          <SiteCoverImage
            coverImagePath={removeRequested ? null : existingCoverPath}
            localUri={pendingLocalUri}
            containerStyle={{ width: '100%', aspectRatio: 16 / 9 }}
            fallback={
              <View className="flex-1 items-center justify-center p-md gap-xs">
                <View className="w-13 h-13 rounded-lg bg-surface items-center justify-center border border-border">
                  <Building2 size={28} color={theme.brand} />
                </View>
                <Text variant="default" className="text-button text-brand">
                  Add Site Cover Photo
                </Text>
                <Text variant="muted" className="text-foreground-secondary">
                  Tap to take photo or choose from gallery
                </Text>
              </View>
            }
          />
          {uploadingPhoto ? (
            <View className="absolute inset-0 bg-backdrop items-center justify-center gap-sm">
              <ActivityIndicator size="small" color={theme.onPrimary} />
              <Text variant="small" className="text-on-primary font-semibold">
                Uploading photo...
              </Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      {/* Site details */}
      <View className="bg-surface rounded-card p-card border border-border-subtle shadow-sm mb-lg">
        <Text variant="h4" className="text-heading mb-md">
          PROJECT DETAILS
        </Text>

        <FormField id="name" label="Site Name" required error={errors.name}>
          <TextField
            id="name"
            placeholder="e.g. Green Villa Phase 2"
            value={name}
            onChangeText={(v) => {
              setName(v);
              if (errors.name) setErrors((e) => ({ ...e, name: '' }));
            }}
            editable={!isSubmitting}
            returnKeyType="next"
            nextFieldRef={locationInputRef}
            error={errors.name}
          />
        </FormField>

        <FormField label="Project Type">
          <View className="flex-row gap-sm">
            {PROJECT_TYPES.map((type) => {
              const isActive = type === projectType;
              return (
                <Pressable
                  key={type}
                  className={cn(
                    'flex-1 h-input-height items-center justify-center rounded-md border',
                    isActive
                      ? 'border-brand bg-brand-bg'
                      : 'border-surface-muted bg-surface'
                  )}
                  onPress={() => setProjectType(type)}
                  disabled={isSubmitting}
                >
                  <Text
                    variant="default"
                    className={cn(
                      'text-button',
                      isActive ? 'text-brand font-bold' : 'text-muted font-semibold'
                    )}
                  >
                    {type}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </FormField>

        <FormField label="Project Status" className="mb-0">
          <View className="flex-row gap-sm">
            {SITE_STATUS_OPTIONS.map((statusOption) => {
              const isActive = statusOption === projectStatus;
              const activeContainer =
                statusOption === 'Completed'
                  ? 'border-success bg-success-bg'
                  : statusOption === 'On Hold'
                  ? 'border-warning bg-warning-bg'
                  : 'border-brand bg-brand-bg';
              const activeText =
                statusOption === 'Completed'
                  ? 'text-success font-bold'
                  : statusOption === 'On Hold'
                  ? 'text-warning font-bold'
                  : 'text-brand font-bold';
              return (
                <Pressable
                  key={statusOption}
                  className={cn(
                    'flex-1 h-input-height items-center justify-center rounded-md border',
                    isActive ? activeContainer : 'border-surface-muted bg-surface'
                  )}
                  onPress={() => setProjectStatus(statusOption)}
                  disabled={isSubmitting}
                >
                  <Text
                    variant="default"
                    className={cn(
                      'text-button',
                      isActive ? activeText : 'text-muted font-semibold'
                    )}
                  >
                    {statusOption}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </FormField>
      </View>

      {/* LOCATION */}
      <View className="bg-surface rounded-card p-card border border-border-subtle shadow-sm mb-lg">
        <Text variant="h4" className="text-heading mb-md">
          Location
        </Text>

        <FormField
          id="location"
          label="Location"
          required
          error={errors.location}
          className="mb-0"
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
            leftIcon={<MapPin size={18} color={theme.textMuted} />}
            editable={!isSubmitting}
            error={errors.location}
          />
        </FormField>
      </View>

      {/* TIMELINE & BUDGET */}
      <View className="bg-surface rounded-card p-card border border-border-subtle shadow-sm mb-lg">
        <Text variant="h4" className="text-heading mb-md">
          Budget and dates
        </Text>

        <View className="flex-row gap-md">
          <View className="flex-1">
            <FormField
              id="startDate"
              label="Start Date"
              required={!isEdit}
              error={errors.startDate}
            >
              <DateField
                value={startDate}
                placeholder="DD/MM/YYYY"
                error={errors.startDate}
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
            <FormField id="expectedCompletion" label="Expected End">
              <DateField
                value={expectedCompletion}
                minDate={parsedStartDate}
                placeholder="DD/MM/YYYY"
                onChange={(_date, formatted) => {
                  setExpectedCompletion(formatted);
                }}
              />
            </FormField>
          </View>
        </View>

        <FormField
          id="budget"
          label="Project Budget (₹)"
          required
          error={errors.budget}
          className="mb-0"
        >
          <TextField
            ref={budgetInputRef}
            id="budget"
            placeholder="e.g. 5000000"
            value={budget}
            onChangeText={(v) => {
              setBudget(v);
              if (errors.budget) setErrors((e) => ({ ...e, budget: '' }));
            }}
            keyboardType="decimal-pad"
            returnKeyType="done"
            onSubmitEditing={handleSubmit}
            editable={!isSubmitting}
            error={errors.budget}
          />
        </FormField>
      </View>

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
    </FormScreen>
  );
}
