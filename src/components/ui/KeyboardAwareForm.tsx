import React, {
  ComponentRef,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Dimensions,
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
import { useOutsideTapDismiss } from '@/lib/inputFocusManager';

export interface FormContextValue {
  registerField: (id: string, ref: React.RefObject<any>) => void;
  unregisterField: (id: string) => void;
  onFieldFocus: (id: string) => void;
  onFieldBlur: (id: string) => void;
  scrollToField: (id: string) => void;
}

export const FormContext = createContext<FormContextValue | null>(null);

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
  onScroll,
  ...scrollViewProps
}: KeyboardAwareFormProps) {
  const insets = useSafeAreaInsets();
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const outsideTapResponder = useOutsideTapDismiss(true);

  const scrollContainerRef = useRef<ComponentRef<typeof View>>(null);
  const scrollViewRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollYRef = useRef(0);
  const fieldRefs = useRef<Map<string, React.RefObject<any>>>(new Map());
  const activeFieldIdRef = useRef<string | null>(null);
  const keyboardHeightRef = useRef(0);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollToField = useCallback((id: string) => {
    if (!id) return;
    if (scrollTimerRef.current) {
      clearTimeout(scrollTimerRef.current);
    }

    scrollTimerRef.current = setTimeout(() => {
      const fieldRef = fieldRefs.current.get(id);
      const scrollNode = scrollViewRef.current;
      const containerNode = scrollContainerRef.current;
      if (!fieldRef?.current || !scrollNode || !containerNode) return;

      if (
        typeof containerNode.measureInWindow !== 'function' ||
        typeof fieldRef.current.measureInWindow !== 'function'
      ) {
        return;
      }

      containerNode.measureInWindow((_svX, svY, _svW, svH) => {
        fieldRef.current?.measureInWindow?.((_fX: number, fY: number, _fW: number, fH: number) => {
          const windowHeight = Dimensions.get('window').height;
          const kbTop =
            keyboardHeightRef.current > 0
              ? windowHeight - keyboardHeightRef.current
              : windowHeight;
          const effectiveVisibleBottom = Math.min(svY + svH, kbTop);
          const margin = Spacing.md;

          if (fY + fH > effectiveVisibleBottom - margin) {
            const delta = fY + fH - (effectiveVisibleBottom - margin);
            scrollNode.scrollTo({
              y: Math.max(0, scrollYRef.current + delta),
              animated: true,
            });
          } else if (fY < svY + margin) {
            const delta = fY - (svY + margin);
            scrollNode.scrollTo({
              y: Math.max(0, scrollYRef.current + delta),
              animated: true,
            });
          }
        });
      });
    }, 80);
  }, []);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => {
        keyboardHeightRef.current = e.endCoordinates?.height ?? 0;
        setIsKeyboardVisible(true);
        if (activeFieldIdRef.current) {
          scrollToField(activeFieldIdRef.current);
        }
      },
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        keyboardHeightRef.current = 0;
        setIsKeyboardVisible(false);
      },
    );
    return () => {
      showSub.remove();
      hideSub.remove();
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
    };
  }, [scrollToField]);

  const registerField = useCallback((id: string, ref: React.RefObject<any>) => {
    fieldRefs.current.set(id, ref);
  }, []);

  const unregisterField = useCallback((id: string) => {
    fieldRefs.current.delete(id);
  }, []);

  const onFieldFocus = useCallback(
    (id: string) => {
      activeFieldIdRef.current = id;
      if (keyboardHeightRef.current > 0) {
        scrollToField(id);
      }
    },
    [scrollToField],
  );

  const onFieldBlur = useCallback((id: string) => {
    if (activeFieldIdRef.current === id) {
      activeFieldIdRef.current = null;
    }
  }, []);

  const contextValue = useMemo<FormContextValue>(
    () => ({
      registerField,
      unregisterField,
      onFieldFocus,
      onFieldBlur,
      scrollToField,
    }),
    [registerField, unregisterField, onFieldFocus, onFieldBlur, scrollToField],
  );

  const bottomInset = insets.bottom;
  const showBottomBar = Boolean(bottomBar) && (!hideBottomBarOnKeyboard || !isKeyboardVisible);
  const dynamicBottomPadding = showBottomBar
    ? Spacing.xl
    : Math.max(bottomInset, Spacing.md) +
      Spacing.xl +
      (isKeyboardVisible ? Math.max(extraKeyboardSpace, 140) : 0);

  return (
    <FormContext.Provider value={contextValue}>
      <KeyboardAvoidingView
        style={[styles.container, containerStyle]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + headerHeight : 0}
      >
        <View
          ref={scrollContainerRef}
          style={styles.scrollView}
          collapsable={false}
          {...outsideTapResponder}
        >
          <ScrollView
            ref={scrollViewRef}
            style={styles.scrollView}
            contentContainerStyle={[
              styles.scrollContent,
              contentContainerStyle,
              { paddingBottom: dynamicBottomPadding },
            ]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            nestedScrollEnabled
            scrollEventThrottle={16}
            onScroll={(e) => {
              scrollYRef.current = e.nativeEvent.contentOffset.y;
              onScroll?.(e);
            }}
            automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
            showsVerticalScrollIndicator={false}
            {...scrollViewProps}
          >
            {children}
          </ScrollView>
        </View>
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
