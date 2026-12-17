import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { useAuth } from '@/providers/AuthProvider';
import { StartupScreen } from '@/components/brand/StartupScreen';

export default function Index() {
  const { session, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading) {
      if (session) {
        router.replace('/(app)/(tabs)');
      } else {
        router.replace('/(auth)');
      }
    }
  }, [session, loading, router]);

  return <StartupScreen />;
}
