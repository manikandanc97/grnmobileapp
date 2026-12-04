import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  View,
  StyleSheet,
  ViewStyle,
  StyleProp,
  ScrollView,
  ScrollViewProps,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Spacing, Colors } from '@/constants/theme';

export interface FormContextValue {
  registerField: (id: string, ref: React.RefObject<any>) => void;
  unregisterField: (id: string) => void;
  onFieldFocus: (id: string) => void;
  onFieldBlur: (id: string) => void;
  scrollToField: (id: string) => void;
}

const FormContext = createContext<FormContextValue | null>(null);

export function useFormContext() {
  return useContext(FormContext);
}

export interface KeyboardAwareFormProps extends Omit<ScrollViewProps, 'children'> {
  children: React.ReactNode;
  bottomBar?: React.ReactNode;
  hideBottomBarOnKeyboard?: boolean;
  headerHeight?: number;
  extraKeyboardSpace?: number;
  containerStyle?: StyleProp<ViewStyle>;
}

export function KeyboardAwareForm({
  children,
  bottomBar,
  hideBottomBarOnKeyboard = true,
  headerHeight = 64,
  extraKeyboardSpace = 80,
  containerStyle,
  contentContainerStyle,
  ...scrollViewProps
}: KeyboardAwareFormProps) {
  const insets = useSafeAreaInsets();
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setIsKeyboardVisible(true)
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setIsKeyboardVisible(false)
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const contextValue: FormContextValue = {
    registerField: () => {},
    unregisterField: () => {},
    onFieldFocus: () => {},
    onFieldBlur: () => {},
    scrollToField: () => {},
  };

  const bottomInset = insets.bottom;
  const showBottomBar = Boolean(bottomBar) && (!hideBottomBarOnKeyboard || !isKeyboardVisible);
  const dynamicBottomPadding = showBottomBar
    ? Spacing.xl
    : Math.max(bottomInset, Spacing.md) + Spacing.xl;

  return (
    <FormContext.Provider value={contextValue}>
      <KeyboardAvoidingView
        style={[styles.container, containerStyle]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + headerHeight : 0}
      >
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            contentContainerStyle,
            { paddingBottom: dynamicBottomPadding },
          ]}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
          showsVerticalScrollIndicator={false}
          {...scrollViewProps}
        >
          {children}
        </ScrollView>
        {showBottomBar && (
          <View style={styles.bottomBarContainer}>{bottomBar}</View>
        )}
      </KeyboardAvoidingView>
    </FormContext.Provider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  scrollView: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingHorizontal: Spacing.lg, paddingTop: Spacing.lg },
  bottomBarContainer: { width: '100%' },
});
