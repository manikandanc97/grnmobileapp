export const MAX_DEEP_LINK_LENGTH = 4096;
export const MAX_PERCENT_TOKEN_COUNT = 256;
export const MAX_CONSECUTIVE_PERCENT_TOKENS = 64;

const CONSECUTIVE_PERCENT_RE = /(?:%[0-9A-Fa-f]{2}){65,}/;

/**
 * Checks whether a URI component/segment can be decoded cleanly by the native
 * `decodeURIComponent` without falling back to `decode-uri-component`'s
 * vulnerable `customDecodeURIComponent` recovery path (GHSA-vcc3-ghjq-m6fr / GHSA-qr28-fpjm-wq7f).
 */
export function isSafePercentEncodedSegment(segment: string): boolean {
  if (!segment) return true;
  if (segment.length > MAX_DEEP_LINK_LENGTH) return false;
  if (CONSECUTIVE_PERCENT_RE.test(segment)) return false;

  let percentCount = 0;
  for (let i = 0; i < segment.length; i++) {
    if (segment.charCodeAt(i) === 37 /* '%' */) {
      percentCount++;
      if (percentCount > MAX_PERCENT_TOKEN_COUNT) return false;
      const h1 = segment[i + 1];
      const h2 = segment[i + 2];
      if (!h1 || !h2 || !/^[0-9A-Fa-f]{2}$/.test(h1 + h2)) {
        return false;
      }
      i += 2;
    }
  }

  try {
    decodeURIComponent(segment);
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates and sanitizes incoming deep-link paths before Expo Router passes them
 * to `getStateFromPath` -> `query-string` -> `decode-uri-component`.
 *
 * Valid deep links and auth callbacks pass through unchanged.
 * Oversized or malformed percent-encoded inputs are neutralized before parsing.
 */
export function sanitizeIncomingDeepLinkPath(rawPath: string): string {
  if (typeof rawPath !== 'string') return '/';
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > MAX_DEEP_LINK_LENGTH) {
    return '/';
  }

  // Strip fragment first so malformed hashes cannot reach URI parsers.
  const hashIndex = trimmed.indexOf('#');
  const withoutHash = hashIndex >= 0 ? trimmed.slice(0, hashIndex) : trimmed;
  const hashPart = hashIndex >= 0 ? trimmed.slice(hashIndex + 1) : '';
  const safeHash = hashPart && isSafePercentEncodedSegment(hashPart) ? `#${hashPart}` : '';

  const queryIndex = withoutHash.indexOf('?');
  const basePath = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
  const queryPart = queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : '';

  if (!isSafePercentEncodedSegment(basePath)) {
    return '/';
  }

  if (!queryPart) {
    return `${basePath}${safeHash}`;
  }

  // Validate each query parameter key and value individually so a single malformed
  // parameter cannot trigger `decode-uri-component` fallback decoding.
  const pairs = queryPart.split('&');
  const safePairs: string[] = [];
  for (const pair of pairs) {
    if (!pair) continue;
    const eqIdx = pair.indexOf('=');
    const key = eqIdx >= 0 ? pair.slice(0, eqIdx) : pair;
    const val = eqIdx >= 0 ? pair.slice(eqIdx + 1) : '';
    if (!isSafePercentEncodedSegment(key) || !isSafePercentEncodedSegment(val)) {
      return `${basePath}${safeHash}`;
    }
    safePairs.push(pair);
  }

  const safeQuery = safePairs.length > 0 ? `?${safePairs.join('&')}` : '';
  return `${basePath}${safeQuery}${safeHash}`;
}
