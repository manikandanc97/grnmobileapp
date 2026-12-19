import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Text } from '@/components/primitives/text';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { BrandMark } from '@/components/brand/BrandMark';
import { OtpInput } from '@/components/auth/OtpInput';
import { PrimaryButton } from '@/components/auth/PrimaryButton';
import { Spacing } from '@/constants/theme';
import { supabase } from '@/lib/supabase';
import { appDialog } from '@/lib/appDialog';

export default function VerifyOtpScreen() {
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [countdown, setCountdown] = useState(30);
  const router = useRouter();
  const params = useLocalSearchParams();
  const phone = (params.phone as string) || '';

  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [countdown]);

  const handleVerify = async () => {
    if (otp.length !== 6) return;
    setLoading(true);

    const { error } = await supabase.auth.verifyOtp({
      phone: '+91' + phone,
      token: otp,
      type: 'sms',
    });

    setLoading(false);

    if (error) {
      appDialog.error('Error', error.message || 'Invalid or expired OTP.');
      return;
    }
  };

  const handleResend = async () => {
    setCountdown(30);

    const { error } = await supabase.auth.signInWithOtp({
      phone: '+91' + phone,
    });

    if (error) {
      appDialog.error('Error', error.message || 'Failed to resend OTP.');
    }
  };

  const handleChangeNumber = () => {
    router.back();
  };

  const displayPhone =
    phone.length === 10
      ? `${phone.substring(0, 5)} ${phone.substring(5)}`
      : phone;

  return (
    <View className="flex-1 bg-background">
      <ScreenWrapper className="flex-1">
        <KeyboardAvoidingView
          className="flex-1"
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={{
              flexGrow: 1,
              paddingHorizontal: Spacing.md,
              paddingTop: Spacing.xl,
              paddingBottom: Spacing.xl,
            }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="none"
            automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
          >
            <BrandMark size={56} />
            <View className="items-start my-xl">
              <Text variant="h2" className="text-heading mb-1.5 text-left">
                Verify your number
              </Text>
              <Text variant="default" className="text-foreground-secondary text-left mb-sm">
                Enter the 6-digit code sent to
              </Text>
              <View className="bg-surface-muted px-smd py-xs rounded-full">
                <Text variant="large" className="font-bold text-heading">
                  +91 {displayPhone}
                </Text>
              </View>
            </View>

            <View className="bg-surface p-md rounded-lg border border-border w-full max-w-md self-center">
              <OtpInput value={otp} onChangeText={setOtp} length={6} />

              <PrimaryButton
                title="Verify & Continue"
                loadingText="Verifying..."
                onPress={handleVerify}
                loading={loading}
                disabled={otp.length < 6}
                className="mt-md mb-0"
              />

              <View className="items-center mt-lg gap-sm">
                {countdown > 0 ? (
                  <Text variant="default" className="text-button text-foreground-secondary">
                    Resend code in 00:{countdown.toString().padStart(2, '0')}
                  </Text>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Resend OTP"
                    onPress={handleResend}
                    className="min-h-touch-min justify-center py-xs px-smd active:opacity-pressed"
                  >
                    <Text variant="default" className="text-button text-primary">
                      Resend OTP
                    </Text>
                  </Pressable>
                )}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Change mobile number"
                  onPress={handleChangeNumber}
                  className="min-h-touch-min justify-center py-xs px-smd active:opacity-pressed"
                >
                  <Text variant="default" className="text-button text-foreground-secondary underline">
                    Change mobile number
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </ScreenWrapper>
    </View>
  );
}
