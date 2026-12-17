import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
} from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { AppButton } from '@/components/ui/Button';
import { DialogModal } from '@/components/ui/DialogModal';
import { useTheme } from '@/hooks/use-theme';
import {
  appDialog,
  AppDialogButton,
  AppDialogOptions,
  AppDialogTone,
} from '@/lib/appDialog';
import { cn } from '@/lib/utils';

function getToneVisuals(tone: AppDialogTone, theme: ReturnType<typeof useTheme>) {
  switch (tone) {
    case 'error':
      return {
        icon: <AlertCircle size={28} color={theme.error} strokeWidth={2.2} />,
        bgClass: 'bg-error-bg',
      };
    case 'warning':
      return {
        icon: <AlertTriangle size={28} color={theme.warning} strokeWidth={2.2} />,
        bgClass: 'bg-warning-bg',
      };
    case 'success':
      return {
        icon: <CheckCircle2 size={28} color={theme.success} strokeWidth={2.2} />,
        bgClass: 'bg-success-bg',
      };
    default:
      return {
        icon: <Info size={28} color={theme.brand} strokeWidth={2.2} />,
        bgClass: 'bg-brand-bg',
      };
  }
}

export function AppDialogHost() {
  const theme = useTheme();
  const [dialog, setDialog] = useState<AppDialogOptions | null>(() =>
    appDialog.getActive()
  );

  useEffect(() => {
    return appDialog.subscribe((next) => {
      setDialog(next);
    });
  }, []);

  const handlePressButton = useCallback((btn?: AppDialogButton) => {
    const callback = btn?.onPress;
    appDialog.dismiss();
    callback?.();
  }, []);

  const handleBackdropOrBack = useCallback(() => {
    if (!dialog || dialog.cancelable === false) return;
    const cancelBtn = dialog.buttons?.find((b) => b.style === 'cancel');
    handlePressButton(cancelBtn);
  }, [dialog, handlePressButton]);

  if (!dialog) return null;

  const tone = dialog.tone || 'info';
  const visuals = getToneVisuals(tone, theme);
  const buttons =
    dialog.buttons && dialog.buttons.length > 0
      ? dialog.buttons
      : [{ text: 'OK', style: 'default' as const }];

  const isVerticalLayout =
    buttons.length > 2 || buttons.some((b) => b.text.length > 16);

  return (
    <DialogModal
      visible={Boolean(dialog)}
      onDismiss={handleBackdropOrBack}
      dismissable={dialog.cancelable !== false}
      testID="app-dialog"
    >
      <View
        className={cn(
          'w-14 h-14 rounded-full items-center justify-center self-center mb-md',
          visuals.bgClass
        )}
      >
        {visuals.icon}
      </View>

      <Text
        variant="h4"
        className="text-heading text-center mb-xs"
        accessibilityRole="header"
      >
        {dialog.title}
      </Text>

      {dialog.message ? (
        <Text
          variant="default"
          className="text-foreground-secondary text-center mb-lg"
          accessibilityRole="text"
        >
          {dialog.message}
        </Text>
      ) : (
        <View className="mb-md" />
      )}

      <View className={cn('gap-sm', isVerticalLayout ? 'flex-col' : 'flex-row')}>
        {buttons.map((btn, idx) => {
          const variant =
            btn.style === 'cancel'
              ? 'secondary'
              : btn.style === 'destructive'
                ? 'destructive'
                : 'primary';

          return (
            <AppButton
              key={`${btn.text}-${idx}`}
              testID={`app-dialog-btn-${idx}`}
              title={btn.text}
              variant={variant}
              onPress={() => handlePressButton(btn)}
              fullWidth={isVerticalLayout}
              className={isVerticalLayout ? undefined : 'flex-1'}
            />
          );
        })}
      </View>
    </DialogModal>
  );
}
