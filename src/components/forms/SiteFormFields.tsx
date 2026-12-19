import React, { ComponentRef, RefObject } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import dayjs from 'dayjs';
import { Text } from '@/components/primitives/text';
import { cn } from '@/lib/utils';
import { formatIndianNumberInput } from '@/lib/finance';
import { SiteStatus, SiteType } from '@/types/dashboard';
import { SITE_STATUS_OPTIONS, getSiteStatusStyle } from '@/lib/siteStatus';
import { IconSizes } from '@/constants/theme';
import type { AppIconName } from '@/constants/icons';
import { SiteCoverPhoto } from '@/components/sites/SiteCoverPhoto';
import { AppIcon } from '@/components/ui/AppIcon';
import { FormField } from '@/components/ui/FormField';
import { OptionalDetails } from '@/components/ui/OptionalDetails';
import { SegmentedControl, type SegmentedControlOption } from '@/components/ui/SegmentedControl';
import { TextField } from '@/components/ui/TextField';
import { DateField } from '@/components/ui/DateField';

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

interface SiteFormFieldsProps {
  isEdit: boolean;
  isSubmitting: boolean;
  uploadingPhoto: boolean;
  existingCoverPath: string | null;
  pendingLocalUri: string | null;
  removeRequested: boolean;
  onOpenPhotoSheet: () => void;
  name: string;
  onNameChange: (v: string) => void;
  location: string;
  onLocationChange: (v: string) => void;
  projectType: SiteType;
  onProjectTypeChange: (v: SiteType) => void;
  projectStatus: SiteStatus;
  onProjectStatusChange: (v: SiteStatus) => void;
  startDate: string;
  onStartDateChange: (formatted: string) => void;
  expectedCompletion: string;
  onExpectedCompletionChange: (formatted: string) => void;
  parsedStartDate: Date | undefined;
  parsedExpectedCompletion: Date | undefined;
  budget: string;
  onBudgetChange: (v: string) => void;
  errors: Record<string, string>;
  clearFieldError: (field: string) => void;
  onSubmitEditingBudget: () => void;
  locationInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  budgetInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
}

export function SiteFormFields({
  isEdit,
  isSubmitting,
  uploadingPhoto,
  existingCoverPath,
  pendingLocalUri,
  removeRequested,
  onOpenPhotoSheet,
  name,
  onNameChange,
  location,
  onLocationChange,
  projectType,
  onProjectTypeChange,
  projectStatus,
  onProjectStatusChange,
  startDate,
  onStartDateChange,
  expectedCompletion,
  onExpectedCompletionChange,
  parsedStartDate,
  parsedExpectedCompletion,
  budget,
  onBudgetChange,
  errors,
  clearFieldError,
  onSubmitEditingBudget,
  locationInputRef,
  budgetInputRef,
}: SiteFormFieldsProps) {
  const hasOptionalValues = Boolean(
    expectedCompletion.trim() ||
      pendingLocalUri ||
      (!removeRequested && existingCoverPath),
  );
  const hasOptionalErrors = Boolean(errors.expectedCompletion || errors.coverImage);

  return (
    <>
      <FormField id="name" label="Site Name" required error={errors.name} className="mb-smd">
        <TextField
          id="name"
          placeholder="e.g. Green Villa Phase 2"
          value={name}
          onChangeText={(v) => {
            onNameChange(v);
            clearFieldError('name');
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
            onLocationChange(v);
            clearFieldError('location');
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

      <FormField label="Project Type" className="mb-smd">
        <SegmentedControl<SiteType>
          variant="subtle"
          layout="vertical"
          disabled={isSubmitting}
          options={PROJECT_TYPE_OPTIONS}
          value={projectType}
          onChange={onProjectTypeChange}
        />
      </FormField>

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
                  isSubmitting && 'opacity-disabled',
                )}
                onPress={() => onProjectStatusChange(statusOption)}
                disabled={isSubmitting}
              >
                <View className={cn('w-2 h-2 rounded-full shrink-0', statusStyle.dotClass)} />
                <Text
                  variant="default"
                  numberOfLines={1}
                  className={cn(
                    'text-tab shrink',
                    isActive ? statusStyle.textClass : 'text-foreground-secondary',
                  )}
                >
                  {statusOption}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </FormField>

      <FormField
        id="startDate"
        label="Start Date"
        required={!isEdit}
        error={errors.startDate}
        className="mb-smd"
      >
        <DateField
          value={startDate}
          placeholder="DD/MM/YYYY"
          error={errors.startDate}
          disabled={isSubmitting}
          onChange={(_date, formatted) => {
            onStartDateChange(formatted);
            clearFieldError('startDate');
            if (
              parsedExpectedCompletion &&
              dayjs(formatted, 'DD/MM/YYYY').isAfter(
                dayjs(parsedExpectedCompletion),
                'day',
              )
            ) {
              onExpectedCompletionChange('');
            }
          }}
        />
      </FormField>

      <FormField
        id="budget"
        label="Project Budget"
        required
        error={errors.budget}
        className="mb-smd"
      >
        <TextField
          ref={budgetInputRef}
          id="budget"
          placeholder="e.g. 50,00,000"
          value={budget}
          onChangeText={(v) => {
            onBudgetChange(formatIndianNumberInput(v));
            clearFieldError('budget');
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
          onSubmitEditing={onSubmitEditingBudget}
          editable={!isSubmitting}
          error={errors.budget}
        />
      </FormField>

      <OptionalDetails
        title="Optional Project Details"
        initiallyOpen={isEdit && hasOptionalValues}
        forceOpen={hasOptionalErrors}
        testID="site-optional-details"
      >
        <FormField
          id="expectedCompletion"
          label="Expected Completion"
          error={errors.expectedCompletion}
          className="mb-smd"
        >
          <DateField
            value={expectedCompletion}
            minDate={parsedStartDate}
            placeholder="DD/MM/YYYY"
            error={errors.expectedCompletion}
            disabled={isSubmitting}
            onChange={(_date, formatted) => {
              onExpectedCompletionChange(formatted);
              clearFieldError('expectedCompletion');
            }}
          />
        </FormField>

        <SiteCoverPhoto
          variant="form"
          coverImagePath={removeRequested ? null : existingCoverPath}
          localUri={pendingLocalUri}
          uploading={uploadingPhoto}
          disabled={isSubmitting || uploadingPhoto}
          showOptionalLabel
          onPressAction={onOpenPhotoSheet}
          className="mb-0"
        />
      </OptionalDetails>
    </>
  );
}
