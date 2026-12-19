import React from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import { KeyboardAwareForm, KeyboardAwareFormProps } from '@/components/ui/KeyboardAwareForm';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';

export interface FormScreenProps extends Omit<KeyboardAwareFormProps, 'children'> {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  onBack?: () => void;
  fallback?: string;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  wrapperStyle?: StyleProp<ViewStyle>;
}

export function FormScreen({
  title,
  subtitle,
  showBack = true,
  onBack,
  fallback,
  headerRight,
  children,
  bottomBar,
  hideBottomBarOnKeyboard = false,
  wrapperStyle,
  ...keyboardAwareFormProps
}: FormScreenProps) {
  return (
    <ScreenWrapper
      className="flex-1 bg-background"
      style={wrapperStyle}
      withBottomInset={false}
    >
      <ScreenHeader
        title={title}
        subtitle={subtitle}
        showBack={showBack}
        onBack={onBack}
        fallback={fallback}
        actionButton={headerRight}
      />
      <KeyboardAwareForm
        bottomBar={bottomBar}
        hideBottomBarOnKeyboard={hideBottomBarOnKeyboard}
        {...keyboardAwareFormProps}
      >
        {children}
      </KeyboardAwareForm>
    </ScreenWrapper>
  );
}
