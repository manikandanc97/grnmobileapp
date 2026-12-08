import type { Session, SupabaseClient } from '@supabase/supabase-js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface VerifiedAccountIdentity {
  status: 'unauthenticated' | 'verified' | 'error';
  userId: string | null;
}

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * Validates the active session's user identity against Supabase Auth (`getUser()`),
 * returning only the authenticated user's UUID and never exposing tokens or credentials.
 */
export async function resolveVerifiedUserId(
  client: Pick<SupabaseClient, 'auth'>,
  session: Session | null | undefined,
): Promise<VerifiedAccountIdentity> {
  const sessionUserId = session?.user?.id;
  if (!isValidUuid(sessionUserId)) {
    return { status: 'unauthenticated', userId: null };
  }

  try {
    const { data, error } = await client.auth.getUser();
    const authUserId = data?.user?.id;
    if (error || !isValidUuid(authUserId) || authUserId !== sessionUserId) {
      return { status: 'error', userId: null };
    }
    return { status: 'verified', userId: authUserId };
  } catch {
    return { status: 'error', userId: null };
  }
}

/**
 * Ensures any displayed userId is immediately cleared on logout or account switch.
 */
export function selectActiveVerifiedUserId(
  verifiedUserId: string | null,
  session: Session | null | undefined,
): string | null {
  const sessionUserId = session?.user?.id;
  if (!isValidUuid(sessionUserId) || !isValidUuid(verifiedUserId)) {
    return null;
  }
  return verifiedUserId === sessionUserId ? verifiedUserId : null;
}
