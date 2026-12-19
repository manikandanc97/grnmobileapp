import type { Session, SupabaseClient, User } from '@supabase/supabase-js';

export interface UserDisplayProfile {
  displayName: string;
  configuredDisplayName: string | null;
  email: string;
  initials: string;
  avatarUrl: string | null;
}

/**
 * Extracts display name, configured display name, email, initials, and optional avatar URL from a Supabase user.
 */
export function getUserDisplayProfile(user: User | null | undefined): UserDisplayProfile {
  const rawName = user?.user_metadata?.full_name || user?.user_metadata?.name;
  const configuredDisplayName =
    typeof rawName === 'string' && rawName.trim().length > 0
      ? rawName.trim().replace(/\s+/g, ' ')
      : null;
  const email = user?.email || 'Authenticated User';
  const displayName =
    configuredDisplayName || (user?.email ? user.email.split('@')[0] : 'Team Member');

  const rawAvatarUrl =
    user?.user_metadata?.avatar_url ||
    user?.user_metadata?.picture ||
    user?.identities?.find((identity) => identity.provider === 'google')?.identity_data?.avatar_url ||
    user?.identities?.find((identity) => identity.provider === 'google')?.identity_data?.picture;
  const avatarUrl =
    typeof rawAvatarUrl === 'string' && rawAvatarUrl.trim().length > 0 ? rawAvatarUrl.trim() : null;

  const initials =
    displayName
      .split(' ')
      .filter(Boolean)
      .map((part: string) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'GR';

  return { displayName, configuredDisplayName, email, initials, avatarUrl };
}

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
