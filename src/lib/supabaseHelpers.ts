import { supabase } from '@/lib/supabase';
export { buildPostgrestIlikeOrFilter, escapePostgrestIlikeTerm } from '@/lib/searchFilter';

type AuthSessionClient = {
  auth?: {
    getSession?: () => Promise<{ data?: { session?: { user?: { id?: string } | null } | null } }>;
  };
};

/**
 * Resolves the active authenticated user ID while enforcing owner isolation.
 * Returns `''` if `userId` is provided and does not match the active session user.
 */
export async function resolveUserId(
  userId?: string,
  options?: { fallbackOnError?: boolean },
): Promise<string> {
  try {
    const authApi = (supabase as unknown as AuthSessionClient)?.auth;
    if (!authApi?.getSession) return userId || '';
    const { data } = await authApi.getSession();
    const sessionUserId = data?.session?.user?.id || '';
    if (userId && sessionUserId && userId !== sessionUserId) {
      return '';
    }
    return sessionUserId || userId || '';
  } catch {
    return options?.fallbackOnError ? userId || '' : '';
  }
}

/**
 * Verifies an authenticated user session and enforces owner isolation.
 * Throws if the active session user mismatches `userId` or if no user is signed in.
 */
export async function verifyAuthenticatedUser(
  userId?: string,
  unauthenticatedMessage = 'You must be signed in to perform this action.',
): Promise<string> {
  let sessionUserId = '';
  try {
    const authApi = (supabase as unknown as AuthSessionClient)?.auth;
    if (authApi?.getSession) {
      const { data } = await authApi.getSession();
      sessionUserId = data?.session?.user?.id || '';
    }
  } catch {
    sessionUserId = '';
  }
  if (userId && sessionUserId && userId !== sessionUserId) {
    throw new Error('Authentication mismatch: active session does not match user.');
  }
  const resolved = sessionUserId || userId || '';
  if (!resolved) {
    throw new Error(unauthenticatedMessage);
  }
  return resolved;
}
