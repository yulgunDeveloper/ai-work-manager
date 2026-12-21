/**
 * Google ID token verification (RS256) against Google's published JWKS.
 * https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
 */
export interface Identity { sub: string; name: string; email: string }
export type Verifier = (token: string) => Promise<Identity>;

export class AuthError extends Error {
  constructor(public status: 401 | 403, message: string) { super(message); }
}

const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

let jwksCache: { keys: Map<string, CryptoKey>; expires: number } | null = null;

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const json = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)));

async function googleKeys(fetcher: typeof fetch): Promise<Map<string, CryptoKey>> {
  if (jwksCache && jwksCache.expires > Date.now()) return jwksCache.keys;
  const res = await fetcher(JWKS_URL);
  if (!res.ok) throw new Error('jwks_unavailable');
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('Cache-Control') ?? '')?.[1] ?? 3600);
  const { keys } = (await res.json()) as { keys: (JsonWebKey & { kid: string })[] };
  const map = new Map<string, CryptoKey>();
  for (const k of keys)
    map.set(k.kid, await crypto.subtle.importKey('jwk', k, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
  jwksCache = { keys: map, expires: Date.now() + maxAge * 1000 };
  return map;
}

export function googleVerifier(opts: { clientId: string; allowedSubs: string[]; fetcher?: typeof fetch; now?: () => number }): Verifier {
  const fetcher = opts.fetcher ?? fetch;
  const allowed = new Set(opts.allowedSubs.filter(Boolean));
  return async (token) => {
    const parts = token.split('.');
    if (parts.length !== 3) throw new AuthError(401, '로그인이 필요합니다.');
    let header: { alg?: string; kid?: string }, payload: Record<string, any>;
    try { header = json(parts[0]); payload = json(parts[1]); } catch { throw new AuthError(401, '로그인이 필요합니다.'); }
    if (header.alg !== 'RS256' || !header.kid) throw new AuthError(401, '로그인이 필요합니다.');
    const key = (await googleKeys(fetcher)).get(header.kid);
    if (!key) { jwksCache = null; throw new AuthError(401, '로그인이 필요합니다.'); }
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    const now = Math.floor((opts.now?.() ?? Date.now()) / 1000);
    if (!ok || !ISSUERS.has(payload.iss) || payload.aud !== opts.clientId || typeof payload.exp !== 'number' || payload.exp < now - 30)
      throw new AuthError(401, '로그인이 만료되었거나 올바르지 않습니다.');
    // Never auto-enrol the first visitor: only pre-registered Google account ids are allowed.
    if (!allowed.has(String(payload.sub))) throw new AuthError(403, '허용되지 않은 계정입니다. 개발자에게 문의하세요.');
    return { sub: String(payload.sub), name: String(payload.given_name ?? payload.name ?? ''), email: String(payload.email ?? '') };
  };
}
