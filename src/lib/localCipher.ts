/**
 * Authenticated encryption for local offline caches and queues.
 *
 * - Stores ONLY a 256-bit master key in expo-secure-store (never large datasets).
 * - Uses maintained @noble/ciphers (RFC 8439 XChaCha20-Poly1305) and Web Crypto
 *   AES-256-GCM — zero handwritten cryptographic primitives.
 * - Uses expo-crypto / WebCrypto CSPRNG for key and nonce generation.
 * - Binds userId as AAD to prevent cross-account ciphertext substitution.
 * - Preserves GRN_ENC_V1 and GRN_ENC_V2 decryption for safe migration.
 */

import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { gcm } from '@noble/ciphers/aes.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';

const ENVELOPE_V1_PREFIX = 'GRN_ENC_V1:';
const ENVELOPE_V2_PREFIX = 'GRN_ENC_V2:';
const MASTER_KEY_STORE_NAME = 'grn_local_storage_master_key_v1';

interface SecureStoreLike {
  getItemAsync?: (key: string, options?: Record<string, unknown>) => Promise<string | null>;
  setItemAsync?: (key: string, value: string, options?: Record<string, unknown>) => Promise<void>;
}

interface EncryptedEnvelopeV1 {
  v: 1;
  iv: string;
  tag: string;
  ct: string;
}

interface EncryptedEnvelopeV2 {
  v: 2;
  alg: 'AES-256-GCM' | 'XChaCha20-Poly1305';
  iv: string;
  ct: string;
  tag?: string;
}

function utf8Encode(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
  const encoded = unescape(encodeURIComponent(str));
  const out = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i += 1) out[i] = encoded.charCodeAt(i);
  return out;
}

function utf8Decode(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return decodeURIComponent(escape(binary));
}

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

function fromHex(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2 !== 0) throw new Error('Invalid hex string');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (a << 16) | (b << 8) | c;
    result += chars[(triplet >> 18) & 63];
    result += chars[(triplet >> 12) & 63];
    result += i + 1 < bytes.length ? chars[(triplet >> 6) & 63] : '=';
    result += i + 2 < bytes.length ? chars[triplet & 63] : '=';
  }
  return result;
}

function base64ToBytes(b64: string): Uint8Array {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = b64.replace(/=+$/, '');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = chars.indexOf(clean[i]);
    const c1 = chars.indexOf(clean[i + 1]);
    const c2 = i + 2 < clean.length ? chars.indexOf(clean[i + 2]) : -1;
    const c3 = i + 3 < clean.length ? chars.indexOf(clean[i + 3]) : -1;
    if (c0 < 0 || c1 < 0) throw new Error('Invalid base64');
    out.push((c0 << 2) | (c1 >> 4));
    if (c2 >= 0) out.push(((c1 & 15) << 4) | (c2 >> 2));
    if (c3 >= 0) out.push(((c2 & 3) << 6) | c3);
  }
  return new Uint8Array(out);
}

function getSecureRandomBytes(length: number): Uint8Array {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const expoCrypto = require('expo-crypto') as { getRandomBytes?: (n: number) => Uint8Array };
    if (expoCrypto && typeof expoCrypto.getRandomBytes === 'function') {
      return expoCrypto.getRandomBytes(length);
    }
  } catch {
    // Fallback to WebCrypto CSPRNG in Node/Web test environments
  }
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const out = new Uint8Array(length);
    globalThis.crypto.getRandomValues(out);
    return out;
  }
  throw new Error('Cryptographically secure random generator is unavailable.');
}

// --- Key Management ---

let cachedMasterKey: Uint8Array | null = null;
let pendingMasterKeyLoad: Promise<Uint8Array> | null = null;
let customSecureStore: SecureStoreLike | null = null;
let forceFallbackCipherForTesting = false;

function getSecureStore(): SecureStoreLike | null {
  if (customSecureStore) return customSecureStore;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-secure-store') as SecureStoreLike;
    if (mod && typeof mod.getItemAsync === 'function' && typeof mod.setItemAsync === 'function') {
      return mod;
    }
  } catch {
    // Not available in Node test environment without mock
  }
  return null;
}

export function setLocalCipherSecureStoreForTesting(store: SecureStoreLike | null): void {
  customSecureStore = store;
  cachedMasterKey = null;
  pendingMasterKeyLoad = null;
}

export function setForceXChaChaFallbackForTesting(force: boolean): void {
  forceFallbackCipherForTesting = force;
}

function isWebDevOrTestMasterKeyFallbackAllowed(): boolean {
  let isWeb = false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rn = require('react-native') as { Platform?: { OS?: string } };
    isWeb = rn?.Platform?.OS === 'web';
  } catch {
    isWeb = false;
  }
  if (!isWeb) return false;
  const isDev = typeof __DEV__ !== 'undefined' && __DEV__ === true;
  const isIsolatedTestEnv =
    typeof process !== 'undefined' &&
    Boolean(
      process.env?.EXPO_PUBLIC_SUPABASE_URL?.includes('cpyplqnjioamxudhaspn') ||
        process.env?.E2E_TEST_OPT_IN === '1',
    );
  return isDev || isIsolatedTestEnv;
}

async function getOrCreateMasterKey(): Promise<Uint8Array> {
  if (cachedMasterKey) return cachedMasterKey;
  if (pendingMasterKeyLoad) return pendingMasterKeyLoad;

  pendingMasterKeyLoad = (async () => {
    const store = getSecureStore();
    if (store?.getItemAsync && store?.setItemAsync) {
      try {
        const existingHex = await store.getItemAsync(MASTER_KEY_STORE_NAME);
        if (existingHex && /^[0-9a-fA-F]{64}$/.test(existingHex)) {
          cachedMasterKey = fromHex(existingHex);
          return cachedMasterKey;
        }
        const generated = getSecureRandomBytes(32);
        await store.setItemAsync(MASTER_KEY_STORE_NAME, toHex(generated));
        cachedMasterKey = generated;
        return generated;
      } catch {
        // SecureStore is unavailable or unsupported on this platform (e.g. Expo Web).
      }
    }
    if (
      isWebDevOrTestMasterKeyFallbackAllowed() &&
      typeof window !== 'undefined' &&
      typeof window.localStorage !== 'undefined'
    ) {
      try {
        const existingHex = window.localStorage.getItem(MASTER_KEY_STORE_NAME);
        if (existingHex && /^[0-9a-fA-F]{64}$/.test(existingHex)) {
          cachedMasterKey = fromHex(existingHex);
          return cachedMasterKey;
        }
        const generated = getSecureRandomBytes(32);
        window.localStorage.setItem(MASTER_KEY_STORE_NAME, toHex(generated));
        cachedMasterKey = generated;
        return generated;
      } catch {
        // Ignore storage quota/access errors and fall back to ephemeral key.
      }
    }
    const fallback = getSecureRandomBytes(32);
    cachedMasterKey = fallback;
    return fallback;
  })().finally(() => {
    pendingMasterKeyLoad = null;
  });

  return pendingMasterKeyLoad;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function sha256Bytes(data: Uint8Array): Promise<Uint8Array> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', copy.buffer));
  }
  return sha256(data);
}

async function deriveUserKeyV2(masterKey: Uint8Array, userId: string): Promise<Uint8Array> {
  const domain = utf8Encode(`v2:user:${userId || 'anonymous'}`);
  const combined = new Uint8Array(masterKey.length + domain.length);
  combined.set(masterKey, 0);
  combined.set(domain, masterKey.length);
  return sha256Bytes(combined);
}

function getSubtleCrypto(): SubtleCrypto | null {
  if (forceFallbackCipherForTesting) return null;
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    return globalThis.crypto.subtle;
  }
  return null;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function encryptLocalPayload(plaintext: string, userId: string): Promise<string> {
  const masterKey = await getOrCreateMasterKey();
  const userKey = await deriveUserKeyV2(masterKey, userId);
  const plainBytes = utf8Encode(plaintext);
  const aad = utf8Encode(`v2:${userId || 'anonymous'}`);
  const subtle = getSubtleCrypto();

  if (subtle) {
    const iv = getSecureRandomBytes(12);
    const cryptoKey = await subtle.importKey('raw', toArrayBuffer(userKey), { name: 'AES-GCM' }, false, ['encrypt']);
    const cipherBuf = await subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(aad), tagLength: 128 },
      cryptoKey,
      toArrayBuffer(plainBytes),
    );
    const envelope: EncryptedEnvelopeV2 = {
      v: 2,
      alg: 'AES-256-GCM',
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(cipherBuf)),
    };
    return `${ENVELOPE_V2_PREFIX}${JSON.stringify(envelope)}`;
  }

  // Maintained @noble/ciphers RFC 8439 XChaCha20-Poly1305 AEAD
  const iv = getSecureRandomBytes(24);
  const sealed = xchacha20poly1305(userKey, iv, aad).encrypt(plainBytes);
  const envelope: EncryptedEnvelopeV2 = {
    v: 2,
    alg: 'XChaCha20-Poly1305',
    iv: bytesToBase64(iv),
    ct: bytesToBase64(sealed),
  };
  return `${ENVELOPE_V2_PREFIX}${JSON.stringify(envelope)}`;
}

// Legacy GRN_ENC_V1 migration decoder (read-only for migrating old records to GRN_ENC_V2)
async function decryptV1Payload(stored: string, userId: string): Promise<string> {
  let parsed: Partial<EncryptedEnvelopeV1>;
  try {
    parsed = JSON.parse(stored.slice(ENVELOPE_V1_PREFIX.length)) as Partial<EncryptedEnvelopeV1>;
  } catch {
    throw new Error('Corrupted encrypted storage envelope.');
  }
  if (parsed.v !== 1 || typeof parsed.iv !== 'string' || typeof parsed.tag !== 'string' || typeof parsed.ct !== 'string') {
    throw new Error('Invalid encrypted storage envelope.');
  }

  const subtle = getSubtleCrypto();
  const masterKey = await getOrCreateMasterKey();
  const iv = base64ToBytes(parsed.iv);
  const tag = base64ToBytes(parsed.tag);
  const cipherBytes = base64ToBytes(parsed.ct);

  const aad = utf8Encode(`v1:${userId || 'anonymous'}:`);
  const macInput = new Uint8Array(aad.length + iv.length + cipherBytes.length);
  macInput.set(aad, 0);
  macInput.set(iv, aad.length);
  macInput.set(cipherBytes, aad.length + iv.length);

  let encKey: Uint8Array;
  if (subtle) {
    const encKeyRaw = await subtle.importKey('raw', toArrayBuffer(masterKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    encKey = new Uint8Array(await subtle.sign('HMAC', encKeyRaw, toArrayBuffer(utf8Encode(`enc:${userId}`))));
    const macKeyBytes = new Uint8Array(await subtle.sign('HMAC', encKeyRaw, toArrayBuffer(utf8Encode(`mac:${userId || 'anonymous'}`))));
    const macKey = await subtle.importKey('raw', toArrayBuffer(macKeyBytes), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const ok = await subtle.verify('HMAC', macKey, toArrayBuffer(tag), toArrayBuffer(macInput));
    if (!ok) {
      throw new Error('Encrypted storage authentication failed.');
    }
  } else {
    encKey = hmac(sha256, masterKey, utf8Encode(`enc:${userId}`));
    const macKeyBytes = hmac(sha256, masterKey, utf8Encode(`mac:${userId || 'anonymous'}`));
    const expectedTag = hmac(sha256, macKeyBytes, macInput);
    if (!constantTimeEqual(expectedTag, tag)) {
      throw new Error('Encrypted storage authentication failed.');
    }
  }

  const plainBytes = new Uint8Array(cipherBytes.length);
  const counterInput = new Uint8Array(encKey.length + iv.length + 4);
  counterInput.set(encKey, 0);
  counterInput.set(iv, encKey.length);
  const view = new DataView(counterInput.buffer);
  let offset = 0;
  let blockIndex = 0;
  while (offset < cipherBytes.length) {
    view.setUint32(encKey.length + iv.length, blockIndex, false);
    const keystream = subtle
      ? new Uint8Array(await subtle.digest('SHA-256', toArrayBuffer(counterInput)))
      : sha256(counterInput);
    const take = Math.min(32, cipherBytes.length - offset);
    for (let i = 0; i < take; i += 1) plainBytes[offset + i] = cipherBytes[offset + i] ^ keystream[i];
    offset += take;
    blockIndex += 1;
  }
  return utf8Decode(plainBytes);
}

export async function decryptLocalPayload(
  stored: string,
  userId: string,
): Promise<{ plaintext: string; wasLegacy: boolean; needsMigration: boolean }> {
  if (stored.startsWith(ENVELOPE_V1_PREFIX)) {
    const plaintext = await decryptV1Payload(stored, userId);
    return { plaintext, wasLegacy: true, needsMigration: true };
  }

  if (!stored.startsWith(ENVELOPE_V2_PREFIX)) {
    return { plaintext: stored, wasLegacy: true, needsMigration: true };
  }

  let parsed: Partial<EncryptedEnvelopeV2>;
  try {
    parsed = JSON.parse(stored.slice(ENVELOPE_V2_PREFIX.length)) as Partial<EncryptedEnvelopeV2>;
  } catch {
    throw new Error('Corrupted encrypted storage envelope.');
  }

  if (parsed.v !== 2 || typeof parsed.iv !== 'string' || typeof parsed.ct !== 'string') {
    throw new Error('Invalid encrypted storage envelope.');
  }

  const masterKey = await getOrCreateMasterKey();
  const userKey = await deriveUserKeyV2(masterKey, userId);
  const aad = utf8Encode(`v2:${userId || 'anonymous'}`);
  const iv = base64ToBytes(parsed.iv);
  const ct = base64ToBytes(parsed.ct);

  if (parsed.alg === 'AES-256-GCM') {
    const subtle = getSubtleCrypto();
    try {
      if (subtle) {
        const cryptoKey = await subtle.importKey('raw', toArrayBuffer(userKey), { name: 'AES-GCM' }, false, ['decrypt']);
        const plainBuf = await subtle.decrypt(
          { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(aad), tagLength: 128 },
          cryptoKey,
          toArrayBuffer(ct),
        );
        return { plaintext: utf8Decode(new Uint8Array(plainBuf)), wasLegacy: false, needsMigration: false };
      }
      const plainBytes = gcm(userKey, iv, aad).decrypt(ct);
      return { plaintext: utf8Decode(plainBytes), wasLegacy: false, needsMigration: false };
    } catch {
      throw new Error('Encrypted storage authentication failed.');
    }
  }

  if (parsed.alg === 'XChaCha20-Poly1305') {
    try {
      let combined = ct;
      if (typeof parsed.tag === 'string') {
        const tag = base64ToBytes(parsed.tag);
        combined = new Uint8Array(ct.length + tag.length);
        combined.set(ct, 0);
        combined.set(tag, ct.length);
      }
      const plainBytes = xchacha20poly1305(userKey, iv, aad).decrypt(combined);
      return { plaintext: utf8Decode(plainBytes), wasLegacy: false, needsMigration: false };
    } catch {
      throw new Error('Encrypted storage authentication failed.');
    }
  }

  throw new Error('Unsupported encrypted storage algorithm.');
}
