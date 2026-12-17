import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import * as Linking from 'expo-linking';
import { GoogleSignin, isErrorWithCode, statusCodes } from '@react-native-google-signin/google-signin';
import { Lock, ShieldCheck } from 'lucide-react-native';

import { Text } from '@/components/primitives/text';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { TextField } from '@/components/ui/TextField';
import { Button } from '@/components/ui/Button';
import { AuthHeader } from '@/components/auth/AuthHeader';
import { GoogleButton } from '@/components/auth/GoogleButton';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useDoubleBackToExit } from '@/hooks/useDoubleBackToExit';
import { supabase } from '@/lib/supabase';
import { appDialog } from '@/lib/appDialog';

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
    <View className="flex-1 bg-background">
      <ScreenWrapper className="flex-1">
        <KeyboardAvoidingView
          className="flex-1"
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 24}
        >
          <ScrollView
            contentContainerStyle={{
              flexGrow: 1,
              paddingHorizontal: Spacing.md,
              paddingTop: Spacing.lg,
              paddingBottom: Spacing.xl,
              justifyContent: 'center',
            }}
            showsVerticalScrollIndicator={false}
            bounces={false}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
          >
            <AuthHeader
              title={"Your sites.\nOne simple place."}
              subtitle="Sign in to manage your sites, labor wages, and daily entries."
            />

            <View className="w-full max-w-105 self-center bg-surface p-lg border border-border rounded-xl shadow-sm">
              <View className="mb-md">
                <View className="flex-row items-center self-start gap-1.5 px-smd py-xs rounded-full bg-brand-bg mb-sm">
                  <ShieldCheck size={14} color={theme.brand} />
                  <Text variant="muted" className="font-semibold text-brand tracking-wide">
                    Team Portal
                  </Text>
                </View>
                <Text variant="h4" className="font-bold text-heading mb-1.5">
                  Sign in to your account
                </Text>
                <Text variant="small" className="text-foreground-secondary">
                  Continue with your authorized Google account to manage construction projects and records.
                </Text>
              </View>

              <View className="mt-xs">
                <GoogleButton
                  title="Continue with Google"
                  onPress={handleContinueWithGoogle}
                  loading={googleLoading}
                />
              </View>

              <View className="flex-row items-center justify-center gap-1.5 mt-0.5">
                <Lock size={12} color={theme.textMuted} />
                <Text variant="muted" className="text-muted">
                  Authorized access for GRN Constructions team
                </Text>
              </View>

              {IS_DEV_ISOLATED_AUTH_ENABLED ? (
                <View
                  className="mt-lg pt-md border-t border-border-subtle gap-sm"
                  testID="dev-isolated-auth-box"
                >
                  <Text className="text-label font-bold text-brand tracking-wide">
                    DEV ISOLATED AUTH (cpyplqnjioamxudhaspn)
                  </Text>
                  <TextField
                    testID="dev-auth-email"
                    placeholder="Test account email"
                    autoCapitalize="none"
                    keyboardType="email-address"
                    value={devEmail}
                    onChangeText={setDevEmail}
                  />
                  <TextField
                    testID="dev-auth-password"
                    placeholder="Password"
                    secureTextEntry
                    value={devPassword}
                    onChangeText={setDevPassword}
                  />
                  {devError ? (
                    <Text variant="muted" className="text-error" testID="dev-auth-error">
                      {devError}
                    </Text>
                  ) : null}
                  <Button
                    testID="dev-auth-submit"
                    title="Sign In (Dev Isolated)"
                    loading={devLoading}
                    loadingText="Signing In..."
                    onPress={handleDevIsolatedSignIn}
                    disabled={devLoading}
                    fullWidth
                  />
                </View>
              ) : null}
            </View>

            <View className="mt-lg items-center pt-lg">
              <Text variant="muted" className="text-foreground-secondary">
                GRN Constructions • Field & Office Portal
              </Text>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </ScreenWrapper>
    </View>
  );
}
