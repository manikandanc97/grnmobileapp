import React, { useState, useEffect } from 'react';
import { StyleSheet, View, Pressable, Platform, KeyboardAvoidingView, ScrollView } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { BrandMark } from '@/components/brand/BrandMark';
import { OtpInput } from '@/components/auth/OtpInput';
import { PrimaryButton } from '@/components/auth/PrimaryButton';
import { LayoutTokens, Spacing, Radius, Colors, TouchTargets, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { supabase } from '@/lib/supabase';
import { appDialog } from '@/lib/appDialog';

export default function VerifyOtpScreen() {
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [countdown, setCountdown] = useState(30);
  const router = useRouter();
  const params = useLocalSearchParams();
  const phone = params.phone as string || '';

  const theme = useTheme();
  const textSecondaryColor = theme.textSecondary;
  const primaryColor = theme.primary;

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
    // Automatically routes to (app) via AuthProvider/layout state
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

  // Format phone number for display
  const displayPhone = phone.length === 10
    ? `${phone.substring(0, 5)} ${phone.substring(5)}`
    : phone;

  return (
    <ThemedView style={styles.container}>
      <ScreenWrapper style={styles.safeArea}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
          >
            <BrandMark size={56} />
            <View style={styles.header}>
              <ThemedText type="title" style={styles.title}>Verify your number</ThemedText>
              <ThemedText style={[styles.subtitle, { color: textSecondaryColor }]}>
                Enter the 6-digit code sent to
              </ThemedText>
              <ThemedText style={styles.phoneText}>+91 {displayPhone}</ThemedText>
            </View>

            <View style={styles.formContainer}>
              <OtpInput
                value={otp}
                onChangeText={setOtp}
                length={6}
              />

              <PrimaryButton
                title="Verify & Continue"
                onPress={handleVerify}
                loading={loading}
                disabled={otp.length < 6}
                style={styles.verifyButton}
              />

              <View style={styles.actionsContainer}>
                {countdown > 0 ? (
                  <ThemedText style={[styles.resendText, { color: textSecondaryColor }]}>
                    Resend code in 00:{countdown.toString().padStart(2, '0')}
                  </ThemedText>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Resend OTP"
                    onPress={handleResend}
                    style={({ pressed }) => [styles.actionButton, pressed && styles.pressed]}
                  >
                    <ThemedText style={[styles.actionText, { color: primaryColor }]}>
                      Resend OTP
                    </ThemedText>
                  </Pressable>
                )}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Change mobile number"
                  onPress={handleChangeNumber}
                  style={({ pressed }) => [styles.actionButton, pressed && styles.pressed]}
                >
                  <ThemedText style={[styles.actionText, { color: textSecondaryColor, textDecorationLine: 'underline' }]}>
                    Change mobile number
                  </ThemedText>
                </Pressable>
              </View>
            </View>
        </ScrollView>
        </KeyboardAvoidingView>
      </ScreenWrapper>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: LayoutTokens.screenHorizontal,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.xl,
  },
  header: {
    alignItems: 'flex-start',
    marginBottom: Spacing.xl,
    marginTop: Spacing.xl,
  },
  title: {
    ...Typography.pageTitle,
    color: Colors.light.text,
    marginBottom: 6,
    textAlign: 'left',
  },
  subtitle: {
    ...Typography.body,
    color: Colors.light.textSecondary,
    textAlign: 'left',
    marginBottom: Spacing.sm,
  },
  phoneText: {
    ...Typography.cardTitle,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'center',
    backgroundColor: Colors.light.surfaceMuted,
    paddingHorizontal: Spacing.smd,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.full,
    overflow: 'hidden',
  },
  formContainer: {
    backgroundColor: Colors.light.surface,
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
  },
  verifyButton: {
    marginTop: Spacing.md,
  },
  actionsContainer: {
    alignItems: 'center',
    marginTop: Spacing.lg,
    gap: Spacing.sm,
  },
  resendText: {
    ...Typography.button,
    color: Colors.light.textSecondary,
  },
  actionButton: {
    minHeight: TouchTargets.min,
    justifyContent: 'center',
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.smd,
  },
  actionText: {
    ...Typography.button,
  },
  pressed: {
    opacity: 0.75,
  },
});
