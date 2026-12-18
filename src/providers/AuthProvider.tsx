import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { Session, User } from '@supabase/supabase-js';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { supabase } from '@/lib/supabase';
import { dataSync } from '@/lib/dataSync';
import { clearAllCachedSignedUrls } from '@/services/siteImages';
import { resetStartupContentReady } from '@/lib/startupReadiness';

type AuthContextType = {
  session: Session | null;
  user: User | null;
  userId: string;
  loading: boolean;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  userId: '',
  loading: true,
  signOut: async () => {},
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const lastUserIdRef = useRef<string | null>(null);
  const authEventReceivedRef = useRef(false);

  const signOut = useCallback(async () => {
    try {
      if (Platform.OS !== 'web') {
        await GoogleSignin.signOut();
      }
    } catch (e) {
      console.warn('Google Sign-In signOut error:', e);
    }
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        await supabase.auth.signOut({ scope: 'local' });
      }
    } catch {
      await supabase.auth.signOut({ scope: 'local' });
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (!mounted || authEventReceivedRef.current) return;
        lastUserIdRef.current = session?.user?.id ?? null;
        setSession(session);
        setLoading(false);
      })
      .catch(() => {
        if (!mounted || authEventReceivedRef.current) return;
        lastUserIdRef.current = null;
        setSession(null);
        setLoading(false);
      });

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        authEventReceivedRef.current = true;
        const nextUserId = session?.user?.id ?? null;
        const prevUserId = lastUserIdRef.current;

        if (event === 'SIGNED_OUT' || (prevUserId && nextUserId && prevUserId !== nextUserId)) {
          dataSync.clearAll();
          clearAllCachedSignedUrls();
          resetStartupContentReady();
        }

        if (event === 'SIGNED_OUT') {
          try {
            if (Platform.OS !== 'web') {
              await GoogleSignin.signOut();
            }
          } catch {
            // ignore if not signed in or already cleared
          }
        }

        lastUserIdRef.current = nextUserId;
        if (mounted) {
          setSession(session);
          setLoading(false);
        }
      }
    );

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const user = session?.user ?? null;
  const userId = user?.id ?? '';

  const value = useMemo(
    () => ({ session, user, userId, loading, signOut }),
    [session, user, userId, loading, signOut],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};
