import React, { useState } from 'react';
import { StyleSheet, Text, View, Platform, ScrollView, TextInput, Pressable, KeyboardAvoidingView } from 'react-native';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import * as Linking from 'expo-linking';
import { GoogleSignin, isErrorWithCode, statusCodes } from '@react-native-google-signin/google-signin';

import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { AuthHeader } from '@/components/auth/AuthHeader';
import { GoogleButton } from '@/components/auth/GoogleButton';
import { ButtonTokens, InputTokens, LayoutTokens, Spacing, Colors, Radius, Shadows, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useDoubleBackToExit } from '@/hooks/useDoubleBackToExit';
import { supabase } from '@/lib/supabase';
import { appDialog } from '@/lib/appDialog';
import { Lock, ShieldCheck } from 'lucide-react-native';

// Configure Google Sign-In with the Web OAuth Client ID safely
if (Platform.OS !== 'web') {
  try {
    GoogleSignin.configure({
      webClientId: '527081633062-rda933l9me8ev46nd8olcjventdeb40k.apps.googleusercontent.com',
    });
  } catch (e) {
    console.warn('GoogleSignin.configure skipped or failed:', e);
  }
}

const ISOLATED_SUPABASE_URL = 'https://cpyplqnjioamxudhaspn.supabase.co';
const IS_DEV_ISOLATED_AUTH_ENABLED =
  __DEV__ &&
  process.env.NODE_ENV !== 'production' &&
  process.env.EAS_BUILD_PROFILE !== 'preview' &&
  process.env.EAS_BUILD_PROFILE !== 'production' &&
  process.env.EAS_BUILD_PROFILE !== 'production-apk' &&
  process.env.EXPO_PUBLIC_SUPABASE_URL === ISOLATED_SUPABASE_URL;

export default function LoginScreen() {
  useDoubleBackToExit({ enabled: true });
  const [googleLoading, setGoogleLoading] = useState(false);
  const [devEmail, setDevEmail] = useState('');
  const [devPassword, setDevPassword] = useState('');
  const [devLoading, setDevLoading] = useState(false);
  const [devError, setDevError] = useState<string | null>(null);

  const theme = useTheme();
  const textSecondaryColor = theme.textSecondary;

  const handleDevIsolatedSignIn = async () => {
    if (!IS_DEV_ISOLATED_AUTH_ENABLED) return;
    setDevError(null);
    const trimmedEmail = devEmail.trim();
    if (!trimmedEmail || !devPassword) {
      setDevError('Email and password are required.');
      return;
    }
    setDevLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password: devPassword,
      });
      if (error) {
        setDevError(error.message);
      }
    } catch (err: any) {
      setDevError(err?.message || 'Sign in failed.');
    } finally {
      setDevLoading(false);
    }
  };

  const handleContinueWithGoogle = async () => {
    setGoogleLoading(true);

    if (Platform.OS === 'web') {
      const redirectUrl = typeof window !== 'undefined' && window.location?.origin
        ? `${window.location.origin}/(auth)/`
        : Linking.createURL('/(auth)/');

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectUrl,
          queryParams: {
            prompt: 'select_account',
          },
        },
      });

      if (error) {
        appDialog.error('Error', error.message);
      }
      setGoogleLoading(false);
      return;
    }

    // Native implementation
    try {
      await GoogleSignin.hasPlayServices();
      // Clear previous cached session so Google account picker always appears with all accounts
      try {
        await GoogleSignin.signOut();
      } catch {
        // Safe to ignore if not signed in previously
      }
      const response = await GoogleSignin.signIn();

      if (response.type === 'success') {
        const idToken = response.data.idToken;
        if (idToken) {
          const { error } = await supabase.auth.signInWithIdToken({
            provider: 'google',
            token: idToken,
          });

          if (error) {
            appDialog.error('Error', error.message);
          }
        } else {
          throw new Error('No ID token present!');
        }
      } else if (response.type === 'cancelled') {
        // user cancelled the login flow silently
      }
    } catch (error: any) {
      if (isErrorWithCode(error)) {
        switch (error.code) {
          case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
            appDialog.error('Error', 'Google Play Services not available or outdated.');
            break;
          case statusCodes.IN_PROGRESS:
            appDialog.error('Error', 'Google Sign-In is already in progress.');
            break;
          default:
            appDialog.error('Error', error.message || 'An error occurred during Google authentication.');
        }
      } else {
        appDialog.error('Error', error?.message || 'An error occurred during Google authentication.');
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <ThemedView style={styles.container}>
      <ScreenWrapper style={styles.safeArea}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 24}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            bounces={false}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
          >
          <AuthHeader
            title={"Your sites.\nOne simple place."}
            subtitle="Sign in to manage your sites, labor wages, and daily entries."
          />

          <View style={styles.formContainer}>
            <View style={styles.cardHeader}>
              <View style={styles.badge}>
                <ShieldCheck size={14} color={Colors.light.brand} />
                <Text style={styles.badgeText}>Team Portal</Text>
              </View>
              <Text style={styles.cardTitle}>Sign in to your account</Text>
              <Text style={styles.cardSubtitle}>
                Continue with your authorized Google account to manage construction projects and records.
              </Text>
            </View>

            <View style={styles.buttonWrapper}>
              <GoogleButton
                title="Continue with Google"
                onPress={handleContinueWithGoogle}
                loading={googleLoading}
              />
            </View>

            <View style={styles.securityNote}>
              <Lock size={12} color={Colors.light.textMuted} />
              <Text style={styles.securityText}>
                Authorized access for GRN Constructions team
              </Text>
            </View>

            {IS_DEV_ISOLATED_AUTH_ENABLED ? (
              <View style={styles.devAuthBox} testID="dev-isolated-auth-box">
                <Text style={styles.devAuthTitle}>DEV ISOLATED AUTH (cpyplqnjioamxudhaspn)</Text>
                <TextInput
                  testID="dev-auth-email"
                  style={styles.devAuthInput}
                  placeholder="Test account email"
                  placeholderTextColor={Colors.light.textMuted}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  value={devEmail}
                  onChangeText={setDevEmail}
                />
                <TextInput
                  testID="dev-auth-password"
                  style={styles.devAuthInput}
                  placeholder="Password"
                  placeholderTextColor={Colors.light.textMuted}
                  secureTextEntry
                  value={devPassword}
                  onChangeText={setDevPassword}
                />
                {devError ? (
                  <Text style={styles.devAuthError} testID="dev-auth-error">
                    {devError}
                  </Text>
                ) : null}
                <Pressable
                  testID="dev-auth-submit"
                  style={[styles.devAuthButton, devLoading && styles.devAuthButtonDisabled]}
                  onPress={handleDevIsolatedSignIn}
                  disabled={devLoading}
                >
                  <Text style={styles.devAuthButtonText}>
                    {devLoading ? 'Signing In...' : 'Sign In (Dev Isolated)'}
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </View>

          <View style={styles.footer}>
            <ThemedText style={[styles.footerText, { color: textSecondaryColor }]}>
              GRN Constructions • Field & Office Portal
            </ThemedText>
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
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.xl,
    justifyContent: 'center',
  },
  formContainer: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    backgroundColor: Colors.light.surface,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.xl,
    ...Shadows.sm,
  },
  cardHeader: {
    marginBottom: Spacing.md,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingHorizontal: Spacing.smd,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.brandBg,
    marginBottom: Spacing.sm,
  },
  badgeText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.brand,
    letterSpacing: 0.3,
  },
  cardTitle: {
    ...Typography.sectionTitle,
    fontWeight: '700',
    color: Colors.light.text,
    marginBottom: 6,
  },
  cardSubtitle: {
    ...Typography.secondary,
    color: Colors.light.textSecondary,
  },
  buttonWrapper: {
    marginTop: Spacing.xs,
  },
  securityNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 2,
  },
  securityText: {
    ...Typography.caption,
    color: Colors.light.textMuted,
  },
  footer: {
    marginTop: Spacing.lg,
    alignItems: 'center',
    paddingTop: Spacing.lg,
  },
  footerText: {
    ...Typography.caption,
  },
  devAuthBox: {
    marginTop: Spacing.lg,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
    gap: Spacing.sm,
  },
  devAuthTitle: {
    ...Typography.label,
    fontWeight: '700',
    color: Colors.light.brand,
    letterSpacing: 0.4,
  },
  devAuthInput: {
    minHeight: InputTokens.minHeight,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: InputTokens.borderRadius,
    paddingHorizontal: InputTokens.paddingHorizontal,
    ...Typography.body,
    color: Colors.light.text,
    backgroundColor: Colors.light.surface,
  },
  devAuthError: {
    ...Typography.caption,
    color: Colors.light.error,
  },
  devAuthButton: {
    minHeight: ButtonTokens.standardHeight,
    backgroundColor: Colors.light.brand,
    borderRadius: ButtonTokens.borderRadius,
    justifyContent: 'center',
    alignItems: 'center',
  },
  devAuthButtonDisabled: {
    opacity: ButtonTokens.disabledOpacity,
  },
  devAuthButtonText: {
    ...Typography.button,
    color: Colors.light.onPrimary,
  },
});
