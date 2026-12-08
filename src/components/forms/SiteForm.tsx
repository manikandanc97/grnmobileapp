import { Radius, Spacing, Colors } from '@/constants/theme';

import { UiStyles } from '@/constants/uiStyles';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Pressable,
  TextInput,
  Keyboard,
  ActivityIndicator,
  View,
  Text,
} from 'react-native';
import { router, usePathname } from 'expo-router';
import { navigateBack } from '@/lib/navigationHistory';
import { appDialog } from '@/lib/appDialog';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { MapPin, Check, Camera, Building2 } from 'lucide-react-native';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import { SiteType } from '@/types/dashboard';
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
import { generateUUID } from '@/services/offlineQueue';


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
import { toast } from '@/lib/toast';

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
  const isEdit = mode === 'edit';
  const { isOffline } = useNetworkStatus();

  const [name, setName] = useState(initialData?.name ?? '');
  const [location, setLocation] = useState(initialData?.location ?? '');
  const [projectType, setProjectType] = useState<SiteType>(
    initialData?.type ?? 'Residential'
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
  const [savedSiteName, setSavedSiteName] = useState('');

  // Field refs for focus chaining
  const locationInputRef = useRef<TextInput>(null);
  const budgetInputRef = useRef<TextInput>(null);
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
            setStartDate(loadedStart);
            setExpectedCompletion(loadedExpected);
            setBudget(loadedBudget);
            setExistingCoverPath(data.cover_image_path ?? null);
            setInitialSnapshot({
              name: data.name.trim(),
              location: data.location.trim(),
              projectType: data.type as SiteType,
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
      setSavedSiteName(siteName);
      toast.success(
        isEdit ? 'Site Updated' : 'Site Created',
        `${siteName} • ${location.trim()}`
      );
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

  const handleSuccessClose = () => {
    allowNextNavigation();
    setShowSuccess(false);
    router.back();
  };

  const pathname = usePathname();
  const handleCancel = () => {
    if (isSubmitting) return;
    const leaveForm = () => {
      if (router.canGoBack()) {
        router.back();
      } else {
        navigateBack(router, pathname, '/(app)/sites');
      }
    };
    confirmDiscard(leaveForm);
  };

  if (isLoadingInitial) {
    return (
      <FormScreen
        title="Edit Site"
        subtitle="Update your site details."
        showBack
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
            icon={<Check size={18} color={Colors.light.surface} />}
            onPress={handleSubmit}
            loading={isSubmitting}
            disabled={!isFormValid || !hasChanges || isSubmitting || (!isEdit && showSuccess)}
            style={styles.actionBtn}
          />
        </BottomActionBar>
      }
    >
      {/* Optional Site Photo */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>SITE PHOTO (OPTIONAL)</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Select or change site cover photo"
          disabled={isSubmitting}
          onPress={() => setPhotoSheetVisible(true)}
          style={({ pressed }) => [styles.photoCard, pressed && { opacity: 0.85 }]}
        >
          <SiteCoverImage
            coverImagePath={removeRequested ? null : existingCoverPath}
            localUri={pendingLocalUri}
            containerStyle={styles.photoPreviewBox}
            fallback={
              <View style={styles.photoEmpty}>
                <View style={styles.photoEmptyIcon}>
                  <Building2 size={28} color={Colors.light.brand} />
                </View>
                <Text style={styles.photoEmptyTitle}>Add Site Cover Photo</Text>
                <Text style={styles.photoEmptySub}>Tap to take photo or choose from gallery</Text>
              </View>
            }
          />
          <View style={styles.photoBadge}>
            <Camera size={14} color={Colors.light.onPrimary} />
            <Text style={styles.photoBadgeText}>
              {pendingLocalUri || (!removeRequested && existingCoverPath) ? 'Change' : 'Add Photo'}
            </Text>
          </View>
          {uploadingPhoto && (
            <View style={styles.photoUploadingOverlay}>
              <ActivityIndicator size="small" color={Colors.light.onPrimary} />
              <Text style={styles.photoUploadingText}>Uploading photo...</Text>
            </View>
          )}
        </Pressable>
      </View>

      {/* Site details */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>PROJECT DETAILS</Text>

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
          <View style={styles.typeSelector}>
            {PROJECT_TYPES.map((type) => {
              const isActive = type === projectType;
              return (
                <Pressable
                  key={type}
                  style={[
                    styles.typeOption,
                    isActive && styles.typeOptionActive,
                  ]}
                  onPress={() => setProjectType(type)}
                  disabled={isSubmitting}
                >
                  <Text
                    style={[
                      styles.typeOptionText,
                      isActive && styles.typeOptionTextActive,
                    ]}
                  >
                    {type}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </FormField>
      </View>

      {/* LOCATION */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Location</Text>

        <FormField
          id="location"
          label="Location"
          required
          error={errors.location}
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
            leftIcon={<MapPin size={18} color={Colors.light.textMuted} />}
            editable={!isSubmitting}
            error={errors.location}
          />
        </FormField>
      </View>

      {/* TIMELINE & BUDGET */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Budget and dates</Text>

        <View style={styles.row}>
          <View style={styles.col}>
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

          <View style={styles.col}>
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

        <FormField id="budget" label="Project Budget (₹)" required error={errors.budget}>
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
        title={isOffline ? 'Saved Locally' : isEdit ? 'Changes Saved' : 'Site Created'}
        message={
          isOffline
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

const styles = StyleSheet.create({
  centerContainer: {
    padding: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: Colors.light.textSecondary,
  },
  section: {
    ...UiStyles.card,
    marginBottom: Spacing.lg,
  },
  sectionTitle: {
    ...UiStyles.sectionTitle,
    marginBottom: Spacing.md,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  col: {
    flex: 1,
  },
  typeSelector: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  typeOption: {
    flex: 1,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.surfaceMuted,
    backgroundColor: Colors.light.surface,
  },
  typeOptionActive: {
    borderColor: Colors.light.brand,
    backgroundColor: Colors.light.brandBg,
  },
  typeOptionText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  typeOptionTextActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
  actionBtn: {
    flex: 2,
  },
  photoCard: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
    backgroundColor: Colors.light.brandBg,
    position: 'relative',
  },
  photoPreviewBox: {
    width: '100%',
    aspectRatio: 16 / 9,
  },
  photoEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.md,
    gap: 6,
  },
  photoEmptyIcon: {
    width: 52,
    height: 52,
    borderRadius: Radius.lg,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  photoEmptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  photoEmptySub: {
    fontSize: 12,
    color: Colors.light.textSecondary,
  },
  photoBadge: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.light.brand,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  photoBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.light.onPrimary,
  },
  photoUploadingOverlay: {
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
  photoUploadingText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.onPrimary,
  },
});
