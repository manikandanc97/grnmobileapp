import React from 'react';
import { ActivityIndicator, Modal, ScrollView, View } from 'react-native';
import { Card } from '@/components/primitives/card';
import { Text } from '@/components/primitives/text';
import { AppButton } from '@/components/ui/Button';
import { AppIcon } from '@/components/ui/AppIcon';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { IconSizes } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useUpdateCenter } from '@/hooks/useUpdateCenter';

function formatBytes(bytes: number | null): string | null {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return null;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

/**
 * Enforces mandatory APK updates only when trusted release metadata is verified.
 * Never blocks app access when metadata is absent, unverified, or unreachable.
 */
export function MandatoryApkUpdateModal() {
  const theme = useTheme();
  const {
    installed,
    apkState,
    apkActionsAvailable,
    downloadApk,
    cancelApkDownload,
    installApk,
    retryApk,
    openInstallSettings,
  } = useUpdateCenter();

  const metadata = apkState.metadata;
  const installedCode = installed.nativeBuildVersion
    ? Number.parseInt(installed.nativeBuildVersion, 10)
    : NaN;

  const isTrustedMandatory =
    Boolean(metadata?.isMandatory) &&
    Number.isFinite(installedCode) &&
    (metadata?.versionCode ?? 0) > installedCode &&
    Boolean(metadata?.downloadUrl?.startsWith('https://'));

  if (!isTrustedMandatory || !metadata) {
    return null;
  }

  const progressPercent =
    apkState.downloadProgress != null
      ? Math.max(0, Math.min(100, Math.round(apkState.downloadProgress * 100)))
      : 0;

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {}}
    >
      <View className="flex-1 bg-black/60 justify-center p-screen-x">
        <Card className="p-lg gap-md max-h-[85%]">
          <View className="flex-row items-center gap-smd">
            <View
              className="w-10 h-10 rounded-md items-center justify-center"
              style={{ backgroundColor: theme.warningBg }}
            >
              <AppIcon name="warning" size={IconSizes.md} tone="warning" />
            </View>
            <View className="flex-1 min-w-0">
              <Text variant="h3" className="text-heading">
                Update Required
              </Text>
              <Text variant="muted" className="text-foreground-secondary">
                Version {metadata.versionName} ({metadata.versionCode})
                {formatBytes(metadata.fileSizeBytes)
                  ? ` • ${formatBytes(metadata.fileSizeBytes)}`
                  : ''}
              </Text>
            </View>
            <StatusBadge status="Required" type="warning" compact showDot={false} />
          </View>

          <Text variant="small" className="text-foreground-secondary">
            A required update is available for GRN Construction. Your saved data and pending
            offline entries will be preserved.
          </Text>

          {metadata.releaseNotes.length > 0 ? (
            <ScrollView className="max-h-36 bg-surface-muted rounded-md p-sm">
              <View className="gap-xs">
                {metadata.releaseNotes.map((note, idx) => (
                  <Text key={idx} variant="small" className="text-foreground-secondary">
                    • {note}
                  </Text>
                ))}
              </View>
            </ScrollView>
          ) : null}

          {apkState.status === 'downloading' ? (
            <View className="gap-xs">
              <View className="flex-row items-center justify-between">
                <Text variant="muted" className="text-foreground-secondary">
                  Downloading APK
                </Text>
                <Text variant="muted" className="text-heading font-semibold">
                  {progressPercent}%
                </Text>
              </View>
              <View className="h-2 rounded-full bg-surface-muted overflow-hidden">
                <View
                  className="h-full rounded-full bg-brand"
                  style={{ width: `${progressPercent}%` }}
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

          <View className="gap-sm">
            {apkState.status === 'available' && (
              <AppButton
                title="Download Update"
                onPress={() => void downloadApk()}
                disabled={!apkActionsAvailable.download}
                fullWidth
                icon={<AppIcon name="download" size={IconSizes.sm} tone="onPrimary" />}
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
                title="Install Update"
                onPress={() => void installApk()}
                loading={apkState.status === 'installing'}
                loadingText="Opening Installer..."
                disabled={!apkActionsAvailable.install}
                fullWidth
                icon={<AppIcon name="check" size={IconSizes.sm} tone="onPrimary" />}
              />
            )}

            {apkState.status === 'failed' && (
              <AppButton
                title="Retry Download"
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
      </View>
    </Modal>
  );
}
