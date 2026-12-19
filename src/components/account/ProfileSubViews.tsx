import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { AppIcon, type IconTone } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { TextField } from '@/components/ui/TextField';
import { Button, AppButton } from '@/components/ui/Button';
import { Card } from '@/components/primitives/card';
import { StatusBadge, type BadgeStatus } from '@/components/ui/StatusBadge';
import { SettingsGroup, SettingsRow } from '@/components/ui/SettingsRow';
import { BrandMark } from '@/components/brand/BrandMark';
import { normalizeCollapsedText } from '@/lib/formDirtyState';
import { cn } from '@/lib/utils';
import { IconSizes } from '@/constants/theme';
import type { AppIconName } from '@/constants/icons';
import { useTheme } from '@/hooks/use-theme';
import { useUpdateCenter, type UpdateCenterStatus } from '@/hooks/useUpdateCenter';
import type { ApkUpdateStatus } from '@/services/apkUpdateService';

export function ProfileEditView({
  nameInput,
  displayName,
  isSavingName,
  onChangeName,
  onCancel,
  onSave,
}: {
  nameInput: string;
  displayName: string;
  isSavingName: boolean;
  onChangeName: (value: string) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const normalizedInput = normalizeCollapsedText(nameInput);
  const normalizedDisplay = normalizeCollapsedText(displayName);
  const isSaveDisabled = !normalizedInput || normalizedInput === normalizedDisplay || isSavingName;
  const showMutedDisabled = isSaveDisabled && !isSavingName;

  return (
    <View className="pt-xs pb-sm gap-smd">
      <Text variant="small" className="text-foreground-secondary">
        This name will appear on your home page and profile.
      </Text>
      <TextField
        value={nameInput}
        onChangeText={onChangeName}
        placeholder="Full name"
        leftIcon={<AppIcon name="party" size={IconSizes.md} tone="secondary" />}
        autoCapitalize="words"
        autoCorrect={false}
        autoFocus
        maxLength={60}
        editable={!isSavingName}
        onSubmitEditing={() => {
          if (!isSaveDisabled) onSave();
        }}
      />
      <View className="flex-row gap-smd mt-xs">
        <Button
          title="Cancel"
          variant="outline"
          onPress={onCancel}
          disabled={isSavingName}
          icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
          className="flex-1"
        />
        <Button
          title="Save"
          onPress={onSave}
          loading={isSavingName}
          disabled={isSaveDisabled}
          icon={
            <AppIcon
              name="save"
              size={IconSizes.sm}
              tone={showMutedDisabled ? 'muted' : 'onPrimary'}
            />
          }
          className={cn(
            'flex-1',
            showMutedDisabled && 'bg-surface-muted border border-border opacity-100',
          )}
          textClassName={showMutedDisabled ? 'text-muted' : undefined}
        />
      </View>
    </View>
  );
}

interface StatusPresentation {
  badgeLabel: string;
  badgeType: BadgeStatus;
  title: string;
  description: string;
  iconName: AppIconName;
  iconTone: IconTone;
  iconBg: (theme: ReturnType<typeof useTheme>) => string;
}

const STATUS_PRESENTATION: Record<UpdateCenterStatus, StatusPresentation> = {
  idle: {
    badgeLabel: 'Ready',
    badgeType: 'neutral',
    title: 'Software Updates',
    description:
      'Check for compatible over-the-air updates. Automatic background checks remain active on release builds.',
    iconName: 'download',
    iconTone: 'brand',
    iconBg: (theme) => theme.brandBg,
  },
  checking: {
    badgeLabel: 'Checking',
    badgeType: 'info',
    title: 'Checking for Updates',
    description: 'Verifying available OTA and full app releases for this device.',
    iconName: 'refresh',
    iconTone: 'brand',
    iconBg: (theme) => theme.brandBg,
  },
  up_to_date: {
    badgeLabel: 'Up to Date',
    badgeType: 'success',
    title: 'You Are Up to Date',
    description: 'This device is running the latest verified release for its channel.',
    iconName: 'success',
    iconTone: 'success',
    iconBg: (theme) => theme.successBg,
  },
  available: {
    badgeLabel: 'Update Available',
    badgeType: 'info',
    title: 'Update Available',
    description: 'A newer verified release is ready to download.',
    iconName: 'download',
    iconTone: 'brand',
    iconBg: (theme) => theme.brandBg,
  },
  downloading: {
    badgeLabel: 'Downloading',
    badgeType: 'info',
    title: 'Downloading Update',
    description: 'Downloading and preparing the update package.',
    iconName: 'download',
    iconTone: 'brand',
    iconBg: (theme) => theme.brandBg,
  },
  ready: {
    badgeLabel: 'Ready to Install',
    badgeType: 'success',
    title: 'Ready to Install',
    description: 'Update verification succeeded. Install now to apply the update.',
    iconName: 'success',
    iconTone: 'success',
    iconBg: (theme) => theme.successBg,
  },
  failed: {
    badgeLabel: 'Failed',
    badgeType: 'error',
    title: 'Update Check Failed',
    description: 'Unable to complete the update operation. Try again when connected.',
    iconName: 'error',
    iconTone: 'error',
    iconBg: (theme) => theme.errorBg,
  },
};

function formatBytes(bytes: number | null): string | null {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

function formatLastChecked(iso: string | null): string {
  if (!iso) return 'Not checked yet';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Not checked yet';
  return parsed.toLocaleString();
}

const APK_STATUS_BADGE: Record<ApkUpdateStatus, { label: string; type: BadgeStatus }> = {
  idle: { label: 'None', type: 'neutral' },
  available: { label: 'Update Available', type: 'info' },
  downloading: { label: 'Downloading', type: 'info' },
  verifying: { label: 'Verifying', type: 'info' },
  ready: { label: 'Verified & Ready', type: 'success' },
  installing: { label: 'Installing', type: 'info' },
  failed: { label: 'Failed', type: 'error' },
};

export function ProfileAboutView({ appVersion }: { appVersion: string }) {
  const theme = useTheme();
  const {
    installed,
    state,
    actionsAvailable,
    apkState,
    apkActionsAvailable,
    apkCheckError,
    pendingOfflineCount,
    isSyncing,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
    retry,
    downloadApk,
    cancelApkDownload,
    installApk,
    retryApk,
    openInstallSettings,
  } = useUpdateCenter();

  const presentation = STATUS_PRESENTATION[state.status];
  const progressPercent =
    state.downloadProgress != null
      ? Math.max(0, Math.min(100, Math.round(state.downloadProgress * 100)))
      : null;
  const formattedTotalSize = formatBytes(state.release?.sizeBytes ?? state.totalBytes);
  const formattedDownloadedSize = formatBytes(state.downloadedBytes);
  const statusDescription =
    state.status === 'failed' && state.errorMessage
      ? state.errorMessage
      : state.status === 'idle' && !state.isSupported && state.unsupportedReason
        ? state.unsupportedReason
        : presentation.description;

  return (
    <View className="gap-md pb-md">
      <View className="items-center pt-sm pb-xs px-sm">
        <View className="w-18 h-18 rounded-lg bg-surface items-center justify-center border-medium border-border-subtle mb-md shadow-md">
          <BrandMark size={72} showName={false} />
        </View>
        <Text variant="h2" className="text-heading mb-xs">
          GRN
        </Text>
        <Text variant="default" className="text-foreground-secondary text-center mb-sm">
          Construction management made simple.
        </Text>
        <View className="bg-surface-muted px-md py-xs rounded-md mb-sm">
          <Text variant="muted" className="font-semibold text-foreground-secondary">
            Version {appVersion}
          </Text>
        </View>
        <Text variant="small" className="text-foreground-secondary text-center">
          Record site materials, daily attendance, expenses and site accounts. Open a site to
          view its daily summary and budget.
        </Text>
      </View>

      <Card className="p-md gap-smd">
        <View className="flex-row items-start gap-smd">
          <View
            className="w-10 h-10 rounded-md items-center justify-center"
            style={{ backgroundColor: presentation.iconBg(theme) }}
          >
            <AppIcon
              name={presentation.iconName}
              size={IconSizes.md}
              tone={presentation.iconTone}
            />
          </View>
          <View className="flex-1 min-w-0 gap-xs">
            <View className="flex-row items-center justify-between gap-sm">
              <Text variant="large" className="text-heading flex-1" numberOfLines={1}>
                {presentation.title}
              </Text>
              <StatusBadge
                status={presentation.badgeLabel}
                type={presentation.badgeType}
                compact
              />
            </View>
            <Text variant="small" className="text-foreground-secondary">
              {statusDescription}
            </Text>
          </View>
        </View>

        {state.status === 'downloading' ? (
          progressPercent != null ? (
            <View className="gap-xs pt-xs">
              <View className="flex-row items-center justify-between">
                <Text variant="muted" className="text-foreground-secondary">
                  Download progress
                </Text>
                <Text variant="muted" className="text-heading font-semibold">
                  {progressPercent}%
                  {formattedDownloadedSize && formattedTotalSize
                    ? ` (${formattedDownloadedSize} / ${formattedTotalSize})`
                    : ''}
                </Text>
              </View>
              <View className="h-2 rounded-full bg-surface-muted overflow-hidden">
                <View
                  className="h-full rounded-full bg-brand"
                  style={{ width: `${progressPercent}%` }}
                />
              </View>
            </View>
          ) : (
            <View className="flex-row items-center gap-sm pt-xs">
              <ActivityIndicator size="small" color={theme.brand} />
              <Text variant="muted" className="text-foreground-secondary">
                Downloading update package...
              </Text>
            </View>
          )
        ) : null}

        {state.status === 'ready' && (isSyncing || pendingOfflineCount > 0) ? (
          <View className="bg-surface-muted rounded-md px-sm py-xs border border-border-subtle">
            <Text variant="muted" className="text-foreground-secondary">
              {isSyncing
                ? 'Data sync is currently in progress. Restart will be available once sync finishes.'
                : `${pendingOfflineCount} pending offline ${pendingOfflineCount === 1 ? 'entry is' : 'entries are'} safely saved locally and will be preserved across restart.`}
            </Text>
          </View>
        ) : null}

        <View className="flex-row items-center justify-between pt-xs border-t border-border-subtle">
          <Text variant="muted" className="text-muted">
            Last checked
          </Text>
          <Text variant="muted" className="text-foreground-secondary">
            {formatLastChecked(state.lastCheckedAt)}
          </Text>
        </View>

        <View className="gap-sm pt-xs">
          {(state.status === 'idle' ||
            state.status === 'checking' ||
            state.status === 'up_to_date') && (
            <AppButton
              title="Check for Updates"
              onPress={() => void checkForUpdates()}
              loading={state.status === 'checking'}
              loadingText="Checking..."
              disabled={!actionsAvailable.check}
              fullWidth
              icon={
                <AppIcon
                  name="refresh"
                  size={IconSizes.sm}
                  tone={actionsAvailable.check ? 'onPrimary' : 'muted'}
                />
              }
            />
          )}

          {(state.status === 'available' || state.status === 'downloading') && (
            <AppButton
              title="Download Update"
              onPress={() => void downloadUpdate()}
              loading={state.status === 'downloading'}
              loadingText="Downloading..."
              disabled={!actionsAvailable.download}
              fullWidth
              icon={
                <AppIcon
                  name="download"
                  size={IconSizes.sm}
                  tone={actionsAvailable.download ? 'onPrimary' : 'muted'}
                />
              }
            />
          )}

          {state.status === 'ready' && (
            <AppButton
              title="Restart & Update"
              onPress={() => void installUpdate()}
              disabled={!actionsAvailable.install || isSyncing}
              fullWidth
              icon={
                <AppIcon
                  name="check"
                  size={IconSizes.sm}
                  tone={actionsAvailable.install && !isSyncing ? 'onPrimary' : 'muted'}
                />
              }
            />
          )}

          {state.status === 'failed' && (
            <AppButton
              title="Retry"
              variant="outline"
              onPress={() => void retry()}
              disabled={!actionsAvailable.retry}
              fullWidth
              icon={
                <AppIcon
                  name="refresh"
                  size={IconSizes.sm}
                  tone={actionsAvailable.retry ? 'brand' : 'muted'}
                />
              }
            />
          )}
        </View>
      </Card>

      {state.release ? (
        <Card className="p-md gap-sm">
          <View className="flex-row items-center justify-between gap-sm">
            <Text variant="default" className="text-heading font-semibold">
              {state.release.kind === 'apk' ? 'Full App Update' : 'Over-the-Air Update'}
            </Text>
            {state.release.isMandatory ? (
              <StatusBadge status="Required" type="warning" compact showDot={false} />
            ) : null}
          </View>

          <View className="flex-row flex-wrap gap-md">
            {state.release.versionName ? (
              <Text variant="muted" className="text-foreground-secondary">
                Version {state.release.versionName}
                {state.release.versionCode != null ? ` (${state.release.versionCode})` : ''}
              </Text>
            ) : null}
            {formattedTotalSize ? (
              <Text variant="muted" className="text-foreground-secondary">
                Size {formattedTotalSize}
              </Text>
            ) : null}
          </View>

          {state.release.releaseNotes.length > 0 ? (
            <View className="gap-xs pt-xs border-t border-border-subtle">
              <Text variant="muted" className="text-heading font-semibold">
                Release Notes
              </Text>
              {state.release.releaseNotes.map((note, idx) => (
                <Text key={idx} variant="small" className="text-foreground-secondary">
                  • {note}
                </Text>
              ))}
            </View>
          ) : null}
        </Card>
      ) : null}

      {apkState.metadata ? (
        <Card className="p-md gap-smd">
          <View className="flex-row items-center justify-between gap-sm">
            <Text variant="default" className="text-heading font-semibold flex-1" numberOfLines={1}>
              Full App Update (APK)
            </Text>
            <StatusBadge
              status={APK_STATUS_BADGE[apkState.status].label}
              type={APK_STATUS_BADGE[apkState.status].type}
              compact
            />
          </View>

          <View className="flex-row flex-wrap gap-md">
            <Text variant="muted" className="text-foreground-secondary">
              Version {apkState.metadata.versionName} ({apkState.metadata.versionCode})
            </Text>
            {formatBytes(apkState.metadata.fileSizeBytes) ? (
              <Text variant="muted" className="text-foreground-secondary">
                Size {formatBytes(apkState.metadata.fileSizeBytes)}
              </Text>
            ) : null}
            {apkState.metadata.isMandatory ? (
              <StatusBadge status="Required" type="warning" compact showDot={false} />
            ) : null}
          </View>

          {apkState.status === 'downloading' ? (
            <View className="gap-xs">
              <View className="flex-row items-center justify-between">
                <Text variant="muted" className="text-foreground-secondary">
                  Downloading APK
                </Text>
                <Text variant="muted" className="text-heading font-semibold">
                  {apkState.downloadProgress != null
                    ? `${Math.round(apkState.downloadProgress * 100)}%`
                    : '0%'}
                  {formatBytes(apkState.downloadedBytes) && formatBytes(apkState.totalBytes)
                    ? ` (${formatBytes(apkState.downloadedBytes)} / ${formatBytes(apkState.totalBytes)})`
                    : ''}
                </Text>
              </View>
              <View className="h-2 rounded-full bg-surface-muted overflow-hidden">
                <View
                  className="h-full rounded-full bg-brand"
                  style={{
                    width: `${apkState.downloadProgress != null ? Math.round(apkState.downloadProgress * 100) : 0}%`,
                  }}
                />
              </View>
            </View>
          ) : null}

          {apkState.status === 'verifying' ? (
            <View className="flex-row items-center gap-sm">
              <ActivityIndicator size="small" color={theme.brand} />
              <Text variant="muted" className="text-foreground-secondary">
                Verifying SHA-256 checksum...
              </Text>
            </View>
          ) : null}

          {apkState.errorMessage ? (
            <Text variant="small" className="text-error">
              {apkState.errorMessage}
            </Text>
          ) : null}

          {apkState.metadata.releaseNotes.length > 0 ? (
            <View className="gap-xs pt-xs border-t border-border-subtle">
              <Text variant="muted" className="text-heading font-semibold">
                Release Notes
              </Text>
              {apkState.metadata.releaseNotes.map((note, idx) => (
                <Text key={idx} variant="small" className="text-foreground-secondary">
                  • {note}
                </Text>
              ))}
            </View>
          ) : null}

          <View className="gap-sm pt-xs">
            {apkState.status === 'available' && (
              <AppButton
                title="Download APK"
                onPress={() => void downloadApk()}
                disabled={!apkActionsAvailable.download}
                fullWidth
                icon={
                  <AppIcon
                    name="download"
                    size={IconSizes.sm}
                    tone={apkActionsAvailable.download ? 'onPrimary' : 'muted'}
                  />
                }
              />
            )}

            {apkState.status === 'downloading' && (
              <AppButton
                title="Cancel Download"
                variant="outline"
                onPress={() => void cancelApkDownload()}
                disabled={!apkActionsAvailable.cancel}
                fullWidth
                icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
              />
            )}

            {(apkState.status === 'ready' || apkState.status === 'installing') && (
              <AppButton
                title="Install APK"
                onPress={() => void installApk()}
                loading={apkState.status === 'installing'}
                loadingText="Opening Installer..."
                disabled={!apkActionsAvailable.install}
                fullWidth
                icon={
                  <AppIcon
                    name="check"
                    size={IconSizes.sm}
                    tone={apkActionsAvailable.install ? 'onPrimary' : 'muted'}
                  />
                }
              />
            )}

            {apkState.status === 'failed' && (
              <AppButton
                title="Retry APK Download"
                variant="outline"
                onPress={() => void retryApk()}
                disabled={!apkActionsAvailable.retry}
                fullWidth
                icon={<AppIcon name="refresh" size={IconSizes.sm} tone="brand" />}
              />
            )}

            {apkState.needsUnknownSourcesPermission && (
              <AppButton
                title="Open App Settings"
                variant="outline"
                onPress={() => void openInstallSettings()}
                fullWidth
                icon={<AppIcon name="settings" size={IconSizes.sm} tone="brand" />}
              />
            )}
          </View>
        </Card>
      ) : apkCheckError ? (
        <Card className="p-md gap-xs">
          <Text variant="default" className="text-heading font-semibold">
            Full App Updates
          </Text>
          <Text variant="small" className="text-error">
            {apkCheckError}
          </Text>
        </Card>
      ) : null}

      <SettingsGroup title="Installed Build">
        <SettingsRow
          icon={<AppIcon name="info" size={IconSizes.sm} tone="secondary" />}
          iconBgColor={theme.surfaceMuted}
          title="App Version"
          value={`v${installed.appVersion}`}
          showChevron={false}
        />
        <SettingsRow
          icon={<AppIcon name="quantity" size={IconSizes.sm} tone="secondary" />}
          iconBgColor={theme.surfaceMuted}
          title="Build Number"
          value={installed.nativeBuildVersion ?? 'Unavailable'}
          showChevron={false}
        />
        <SettingsRow
          icon={<AppIcon name="sync" size={IconSizes.sm} tone="secondary" />}
          iconBgColor={theme.surfaceMuted}
          title="Update Channel"
          value={installed.updateChannel ?? 'Not embedded'}
          showChevron={false}
        />
        <SettingsRow
          icon={<AppIcon name="security" size={IconSizes.sm} tone="secondary" />}
          iconBgColor={theme.surfaceMuted}
          title="Runtime Version"
          value={installed.runtimeVersion ?? 'Not embedded'}
          showChevron={false}
          hideDivider
        />
      </SettingsGroup>

      <Text variant="muted" className="text-center text-muted leading-5 pt-xs">
        © {new Date().getFullYear()} GRN Constructions Pvt. Ltd.{'\n'}
        All rights reserved.
      </Text>
    </View>
  );
}
