import React, { ComponentRef, forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleProp, TextInput, TextInputProps, View, ViewStyle } from 'react-native';
import { Input } from '@/components/primitives/input';
import { useFormContext } from '@/components/ui/KeyboardAwareForm';
import { useTheme } from '@/hooks/use-theme';
import { useModalFocusScopeActive } from '@/lib/inputFocusManager';
import { cn } from '@/lib/utils';

export interface TextFieldProps extends TextInputProps {
  id?: string;
  error?: boolean | string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  nextFieldRef?: React.RefObject<any>;
  containerStyle?: StyleProp<ViewStyle>;
  containerClassName?: string;
  className?: string;
}

export const TextField = forwardRef<ComponentRef<typeof TextInput>, TextFieldProps>(function TextField(
  {
    id,
    error,
    leftIcon,
    rightIcon,
    nextFieldRef,
    containerStyle,
    containerClassName,
    className,
    style,
    multiline,
    onFocus,
    onBlur,
    onSubmitEditing,
    returnKeyType,
    placeholderTextColor,
    textAlignVertical,
    ...props
  },
  ref
) {
  const theme = useTheme();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  useImperativeHandle(ref, () => inputRef.current as ComponentRef<typeof TextInput>);

  const [isFocused, setIsFocused] = useState(false);
  const formContext = useFormContext();
  const isScopeActive = useModalFocusScopeActive();

  useEffect(() => {
    if (!isScopeActive && isFocused) {
      setIsFocused(false);
      if (id && formContext) {
        formContext.onFieldBlur(id);
      }
    }
  }, [isScopeActive, isFocused, id, formContext]);

  useEffect(() => {
    if (props.editable === false && isFocused) {
      inputRef.current?.blur?.();
      setIsFocused(false);
      if (id && formContext) {
        formContext.onFieldBlur(id);
      }
    }
  }, [props.editable, isFocused, id, formContext]);

  const handleFocus: TextInputProps['onFocus'] = (e) => {
    setIsFocused(true);
    if (id && formContext) {
      formContext.onFieldFocus(id);
    }
    onFocus?.(e);
  };

  const handleBlur: TextInputProps['onBlur'] = (e) => {
    setIsFocused(false);
    if (id && formContext) {
      formContext.onFieldBlur(id);
    }
    onBlur?.(e);
  };

  const handleSubmitEditing: NonNullable<TextInputProps['onSubmitEditing']> = (e) => {
    if (nextFieldRef?.current) {
      nextFieldRef.current.focus();
    }
    onSubmitEditing?.(e);
  };

  const hasError = Boolean(error);

  return (
    <View
      style={containerStyle}
      className={cn(
        'flex-row items-center rounded-input border bg-surface min-h-input-height',
        hasError
          ? 'bg-error-bg border-error'
          : isFocused
            ? 'border-primary'
            : 'border-border-strong',
        multiline && 'items-start min-h-input-multiline',
        containerClassName
      )}
    >
      {leftIcon ? (
        <View
          className={cn(
            'pl-md pr-sm items-center justify-center',
            multiline && 'pt-md'
          )}
        >
          {leftIcon}
        </View>
      ) : null}

      <Input
        ref={inputRef}
        placeholderTextColor={placeholderTextColor ?? theme.textMuted}
        multiline={multiline}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onSubmitEditing={handleSubmitEditing}
        returnKeyType={returnKeyType ?? (nextFieldRef ? 'next' : multiline ? undefined : 'done')}
        blurOnSubmit={!multiline && !nextFieldRef}
        textAlignVertical={textAlignVertical ?? (multiline ? 'top' : undefined)}
        {...props}
        style={style}
        className={cn(
          'flex-1 border-0 bg-transparent shadow-none px-md',
          multiline ? 'h-input-multiline py-md' : 'h-auto min-h-input-height',
          leftIcon && 'pl-xs',
          rightIcon && 'pr-xs',
          className
        )}
      />

      {rightIcon ? (
        <View className="pr-md pl-sm items-center justify-center">{rightIcon}</View>
      ) : null}
    </View>
  );
});
