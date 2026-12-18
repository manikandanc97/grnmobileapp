import React, { ComponentRef, forwardRef, useImperativeHandle, useRef } from 'react';
import { Platform, TextInput } from 'react-native';
import { useFocusableInputRegistration } from '@/lib/inputFocusManager';
import { cn } from '@/lib/utils';

export interface InputProps extends React.ComponentProps<typeof TextInput> {
  unstyled?: boolean;
  onScopeDeactivate?: () => void;
}

const Input = forwardRef<ComponentRef<typeof TextInput>, InputProps>(function Input(
  { className, unstyled = false, onFocus, onBlur, onScopeDeactivate, ...props },
  ref,
) {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  useImperativeHandle(ref, () => inputRef.current as ComponentRef<typeof TextInput>);

  const { handleFocus, handleBlur } = useFocusableInputRegistration({
    inputRef,
    onFocus,
    onBlur,
    onScopeDeactivate,
  });

  return (
    <TextInput
      ref={inputRef}
      onFocus={handleFocus}
      onBlur={handleBlur}
      className={cn(
        !unstyled &&
          'border-border bg-surface text-foreground flex h-input-height w-full min-w-0 flex-row items-center rounded-input border px-input-px text-body shadow-sm',
        props.editable === false &&
          cn(
            'opacity-disabled',
            Platform.select({ web: 'disabled:pointer-events-none disabled:cursor-not-allowed' }),
          ),
        !unstyled &&
          Platform.select({
            web: 'placeholder:text-muted selection:bg-primary selection:text-on-primary outline-none transition-colors focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20',
            native: 'placeholder:text-muted',
          }),
        className,
      )}
      {...props}
    />
  );
});

export { Input };
