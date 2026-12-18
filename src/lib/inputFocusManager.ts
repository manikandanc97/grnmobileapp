import React, { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef } from 'react';
import {
  type GestureResponderEvent,
  Keyboard,
  type NativeSyntheticEvent,
  Platform,
  TextInput,
  type TargetedEvent,
} from 'react-native';

export interface FocusableInputHandle {
  blur: () => void;
}

export interface KeyboardAdapter {
  addListener: (event: string, cb: () => void) => { remove: () => void };
  dismiss: () => void;
}

export interface TextInputStateAdapter {
  currentlyFocusedInput?: () => { blur?: () => void } | null;
}

export interface InputFocusManagerOptions {
  platformOS?: string;
  keyboard?: KeyboardAdapter;
  textInputState?: TextInputStateAdapter;
}

const TAP_SLOP_PX = 10;

export function createInputFocusManager(options?: InputFocusManagerOptions) {
  const platformOS = options?.platformOS ?? Platform.OS;
  const keyboard: KeyboardAdapter = options?.keyboard ?? {
    addListener: (event, cb) => Keyboard.addListener(event as 'keyboardDidHide', cb),
    dismiss: () => Keyboard.dismiss(),
  };
  const textInputState: TextInputStateAdapter | undefined =
    options?.textInputState ?? (TextInput as unknown as { State?: TextInputStateAdapter }).State;

  let activeInput: { id: string; handle: FocusableInputHandle } | null = null;
  let keyboardHideSub: { remove: () => void } | null = null;
  const listeners = new Set<(activeId: string | null) => void>();

  const notifyListeners = () => {
    const currentId = activeInput?.id ?? null;
    listeners.forEach((listener) => {
      listener(currentId);
    });
  };

  const ensureKeyboardListener = () => {
    if (platformOS === 'web' || keyboardHideSub) return;
    if (typeof keyboard?.addListener !== 'function') return;
    keyboardHideSub = keyboard.addListener('keyboardDidHide', () => {
      dismissActiveInput({ dismissKeyboard: false });
    });
  };

  const registerActiveInput = (id: string, handle: FocusableInputHandle) => {
    ensureKeyboardListener();
    const changed = activeInput?.id !== id;
    activeInput = { id, handle };
    if (changed) {
      notifyListeners();
    }
  };

  const unregisterActiveInput = (id: string) => {
    if (activeInput?.id !== id) return;
    activeInput = null;
    notifyListeners();
  };

  const getActiveInputId = () => activeInput?.id ?? null;

  const isAnyInputFocused = () => {
    if (activeInput !== null) return true;
    const nativeFocused = textInputState?.currentlyFocusedInput?.();
    return Boolean(nativeFocused);
  };

  const dismissActiveInput = (dismissOptions?: { dismissKeyboard?: boolean }): boolean => {
    const shouldDismissKeyboard = dismissOptions?.dismissKeyboard ?? true;
    const current = activeInput;
    const nativeFocused = textInputState?.currentlyFocusedInput?.() ?? null;
    const hadFocus = Boolean(current || nativeFocused);

    if (current) {
      activeInput = null;
      try {
        current.handle.blur();
      } catch {
        // Ignore blur errors on unmounted native nodes
      }
      notifyListeners();
    }

    if (nativeFocused && typeof nativeFocused.blur === 'function') {
      try {
        nativeFocused.blur();
      } catch {
        // Ignore blur errors on unmounted native nodes
      }
    }

    if (shouldDismissKeyboard && platformOS !== 'web' && typeof keyboard?.dismiss === 'function') {
      keyboard.dismiss();
    }

    return hadFocus;
  };

  const subscribeFocusChange = (listener: (activeId: string | null) => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const destroy = () => {
    keyboardHideSub?.remove();
    keyboardHideSub = null;
    activeInput = null;
    listeners.clear();
  };

  return {
    registerActiveInput,
    unregisterActiveInput,
    getActiveInputId,
    isAnyInputFocused,
    dismissActiveInput,
    subscribeFocusChange,
    destroy,
  };
}

export const inputFocusManager = createInputFocusManager();

/**
 * Provides whether the enclosing modal/sheet scope is currently active (visible).
 * Defaults to `true` for regular screens outside modals.
 */
export const ModalFocusScopeContext = createContext<boolean>(true);

export function useModalFocusScopeActive(): boolean {
  return useContext(ModalFocusScopeContext);
}

/**
 * Non-intrusive responder props for container Views so tapping non-interactive
 * areas outside inputs blurs the active input and dismisses the keyboard without
 * intercepting buttons, dropdowns, suggestions, or scroll gestures.
 */
export function useOutsideTapDismiss(enabled = true) {
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const onStartShouldSetResponder = useCallback(
    () => enabled && Platform.OS !== 'web' && inputFocusManager.isAnyInputFocused(),
    [enabled],
  );

  const onResponderTerminationRequest = useCallback(() => true, []);

  const onResponderGrant = useCallback((e: GestureResponderEvent) => {
    touchStartRef.current = {
      x: e.nativeEvent.pageX,
      y: e.nativeEvent.pageY,
    };
  }, []);

  const onResponderRelease = useCallback((e: GestureResponderEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) {
      inputFocusManager.dismissActiveInput();
      return;
    }
    const dx = Math.abs(e.nativeEvent.pageX - start.x);
    const dy = Math.abs(e.nativeEvent.pageY - start.y);
    if (dx <= TAP_SLOP_PX && dy <= TAP_SLOP_PX) {
      inputFocusManager.dismissActiveInput();
    }
  }, []);

  const onResponderTerminate = useCallback(() => {
    touchStartRef.current = null;
  }, []);

  return useMemo(
    () =>
      enabled && Platform.OS !== 'web'
        ? {
            onStartShouldSetResponder,
            onResponderTerminationRequest,
            onResponderGrant,
            onResponderRelease,
            onResponderTerminate,
          }
        : {},
    [
      enabled,
      onStartShouldSetResponder,
      onResponderTerminationRequest,
      onResponderGrant,
      onResponderRelease,
      onResponderTerminate,
    ],
  );
}

export interface UseFocusableInputRegistrationOptions {
  inputRef: React.RefObject<{ blur?: () => void } | null>;
  onFocus?: (e: NativeSyntheticEvent<TargetedEvent>) => void;
  onBlur?: (e: NativeSyntheticEvent<TargetedEvent>) => void;
  onScopeDeactivate?: () => void;
}

/**
 * Registers a TextInput with the centralized inputFocusManager and clears stale
 * focus when its enclosing modal/sheet scope closes or the component unmounts.
 */
export function useFocusableInputRegistration({
  inputRef,
  onFocus,
  onBlur,
  onScopeDeactivate,
}: UseFocusableInputRegistrationOptions) {
  const inputId = useId();
  const isScopeActive = useModalFocusScopeActive();
  const prevScopeActiveRef = useRef(isScopeActive);

  useEffect(() => {
    return () => {
      inputFocusManager.unregisterActiveInput(inputId);
    };
  }, [inputId]);

  useEffect(() => {
    if (prevScopeActiveRef.current && !isScopeActive) {
      inputRef.current?.blur?.();
      inputFocusManager.unregisterActiveInput(inputId);
      onScopeDeactivate?.();
    }
    prevScopeActiveRef.current = isScopeActive;
  }, [isScopeActive, inputId, inputRef, onScopeDeactivate]);

  const handleFocus = useCallback(
    (e: NativeSyntheticEvent<TargetedEvent>) => {
      inputFocusManager.registerActiveInput(inputId, {
        blur: () => {
          inputRef.current?.blur?.();
        },
      });
      onFocus?.(e);
    },
    [inputId, inputRef, onFocus],
  );

  const handleBlur = useCallback(
    (e: NativeSyntheticEvent<TargetedEvent>) => {
      inputFocusManager.unregisterActiveInput(inputId);
      onBlur?.(e);
    },
    [inputId, onBlur],
  );

  return {
    inputId,
    isScopeActive,
    handleFocus,
    handleBlur,
  };
}
