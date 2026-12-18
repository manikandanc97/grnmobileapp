/**
 * Cryptographically secure UUID v4 generation.
 * Uses Web Crypto `crypto.randomUUID`, `expo-crypto`, or `crypto.getRandomValues`.
 */

function formatUuidV4(bytes: Uint8Array): string {
  const copy = new Uint8Array(bytes);
  copy[6] = (copy[6] & 0x0f) | 0x40;
  copy[8] = (copy[8] & 0x3f) | 0x80;
  const hex = Array.from(copy, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const expoCrypto = require('expo-crypto') as {
      randomUUID?: () => string;
      getRandomBytes?: (byteCount: number) => Uint8Array;
    };
    if (typeof expoCrypto.randomUUID === 'function') {
      return expoCrypto.randomUUID();
    }
    if (typeof expoCrypto.getRandomBytes === 'function') {
      return formatUuidV4(expoCrypto.getRandomBytes(16));
    }
  } catch {
    // Fall through to Web Crypto getRandomValues
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return formatUuidV4(bytes);
  }
  throw new Error('Cryptographically secure random generator is unavailable for UUID generation.');
}
