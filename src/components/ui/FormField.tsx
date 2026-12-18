import React, { ComponentRef, useEffect, useRef } from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import { Label } from '@/components/primitives/label';
import { Text } from '@/components/primitives/text';
import { useFormContext } from '@/components/ui/KeyboardAwareForm';
import { cn } from '@/lib/utils';

export interface FormFieldProps {
  id?: string;
  label?: string;
  required?: boolean;
  error?: string;
  helperText?: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  className?: string;
}

export function FormField({
  id,
  label,
  required = false,
  error,
  helperText,
  children,
  style,
  className,
}: FormFieldProps) {
  const containerRef = useRef<ComponentRef<typeof View>>(null);
  const formContext = useFormContext();

  useEffect(() => {
    if (id && formContext) {
      formContext.registerField(id, containerRef);
      return () => {
        formContext.unregisterField(id);
      };
    }
  }, [id, formContext]);

  return (
    <View
      ref={containerRef}
      style={style}
      className={cn('mb-smd', className)}
      collapsable={false}
    >
      {label ? (
        <Label nativeID={id ? `${id}-label` : undefined} className="mb-sm">
          {label}
          {required ? <Text className="text-primary font-bold"> *</Text> : null}
        </Label>
      ) : null}
      {children}
      {error ? (
        <Text variant="muted" className="text-error mt-xs">
          {error}
        </Text>
      ) : helperText ? (
        <Text variant="muted" className="text-foreground-secondary mt-xs">
          {helperText}
        </Text>
      ) : null}
    </View>
  );
}
