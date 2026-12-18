import React, { ComponentRef, useRef, useState } from 'react';
import { TextInput, TouchableWithoutFeedback, View } from 'react-native';
import { Input } from '@/components/primitives/input';
import { Text } from '@/components/primitives/text';
import { cn } from '@/lib/utils';

interface OtpInputProps {
  value: string;
  onChangeText: (text: string) => void;
  length?: number;
}

export function OtpInput({ value, onChangeText, length = 6 }: OtpInputProps) {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [isFocused, setIsFocused] = useState(false);

  const handlePress = () => {
    inputRef.current?.focus();
  };

  const renderBoxes = () => {
    const boxes = [];
    for (let i = 0; i < length; i++) {
      const char = value[i] || '';
      const isCurrentDigit = i === value.length;
      const isActive = isFocused && isCurrentDigit;

      boxes.push(
        <View
          key={i}
          className={cn(
            'flex-1 min-w-0 h-14 rounded-md justify-center items-center bg-surface-muted',
            isActive ? 'border-strong border-primary' : 'border border-border'
          )}
        >
          <Text variant="h2" className="text-foreground font-semibold">
            {char}
          </Text>
        </View>
      );
    }
    return boxes;
  };

  return (
    <TouchableWithoutFeedback onPress={handlePress}>
      <View className="items-center mb-lg">
        <View className="flex-row justify-between w-full gap-xs">{renderBoxes()}</View>
        <Input
          ref={inputRef}
          unstyled
          className="absolute w-px h-px opacity-0"
          value={value}
          onChangeText={(text) => {
            const clean = text.replace(/[^0-9]/g, '');
            if (clean.length <= length) {
              onChangeText(clean);
            }
          }}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          maxLength={length}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          accessibilityLabel="Six-digit verification code"
          autoComplete="sms-otp"
          caretHidden
        />
      </View>
    </TouchableWithoutFeedback>
  );
}
