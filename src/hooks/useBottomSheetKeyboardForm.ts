import React, { type ComponentRef, useCallback, useEffect, useMemo, useRef } from 'react';
import { Dimensions, Keyboard, Platform, ScrollView, View } from 'react-native';
import { Spacing } from '@/constants/theme';
import type { FormContextValue } from '@/components/ui/KeyboardAwareForm';

export function useBottomSheetKeyboardForm(onKeyboardChange?: (visible: boolean) => void) {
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
        onKeyboardChange?.(true);
        if (activeFieldIdRef.current) {
          scrollToField(activeFieldIdRef.current);
        }
      },
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        keyboardHeightRef.current = 0;
        onKeyboardChange?.(false);
      },
    );

    return () => {
      showSub.remove();
      hideSub.remove();
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
    };
  }, [scrollToField, onKeyboardChange]);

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

  const formContextValue = useMemo<FormContextValue>(
    () => ({
      registerField,
      unregisterField,
      onFieldFocus,
      onFieldBlur,
      scrollToField,
    }),
    [registerField, unregisterField, onFieldFocus, onFieldBlur, scrollToField],
  );

  return {
    scrollContainerRef,
    scrollViewRef,
    scrollYRef,
    formContextValue,
  };
}
