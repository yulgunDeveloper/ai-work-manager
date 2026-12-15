/**
 * Server-side login sessions (DEV-10).
 *
 * The browser holds only an opaque random id in an HttpOnly, Secure, SameSite=Strict cookie that page scripts cannot read.
 * The Worker stores sha256(id) → identity with an expiry, so a stolen database entry cannot be replayed as a cookie,
 * and logout deletes the entry. Sessions roll forward on use (at most one write per day) and end after 30 idle days.
 */
import type { Identity } from './auth.ts';

export interface SessionRecord extends Identity { created: number; expires: number; renewed: number }

/** Minimal key-value interface: Cloudflare KV in production, a Map in tests and the local mock server. */
export interface SessionStore {
  get(key: string): Promise<SessionRecord | null>;
  put(key: string, value: SessionRecord, ttlSeconds: number): Promise<void>;
  delete(key: string): Promise<void>;
}

export const COOKIE = 'awm_sid';
export const SESSION_TTL_DAYS = 30;
const DAY = 86_400_000;

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
async function storeKey(id: string) { return 'sess:' + hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id))); }

function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function readCookie(req: Request, name = COOKIE): string | null {
  const raw = req.headers.get('Cookie');
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      const v = part.slice(i + 1).trim();
      return /^[A-Za-z0-9_-]{20,100}$/.test(v) ? v : null;
    }
  }
  return null;
}

export function sessionCookie(id: string, maxAgeSeconds: number, secure = true): string {
  return `${COOKIE}=${id}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}
export function clearCookie(secure = true): string { return sessionCookie('', 0, secure).replace(`${COOKIE}=;`, `${COOKIE}=deleted;`); }

export class Sessions {
  constructor(private store: SessionStore, private now: () => number = Date.now) {}

  async create(who: Identity): Promise<{ id: string; maxAge: number }> {
    const id = newId();
    const t = this.now();
    const ttl = SESSION_TTL_DAYS * DAY;
    await this.store.put(await storeKey(id), { ...who, created: t, renewed: t, expires: t + ttl }, ttl / 1000);
    return { id, maxAge: ttl / 1000 };
  }

  /** Returns the identity and, when the session was extended, the new cookie max-age. */
  async resolve(id: string): Promise<{ who: Identity; renewMaxAge?: number } | null> {
    const key = await storeKey(id);
    const rec = await this.store.get(key);
    const t = this.now();
    if (!rec || rec.expires <= t) return null;
    const who: Identity = { sub: rec.sub, name: rec.name, email: rec.email };
    if (t - rec.renewed < DAY) return { who };
    const ttl = SESSION_TTL_DAYS * DAY;
    await this.store.put(key, { ...rec, renewed: t, expires: t + ttl }, ttl / 1000);
    return { who, renewMaxAge: ttl / 1000 };
  }

  async destroy(id: string) { await this.store.delete(await storeKey(id)); }
}

export class MemorySessionStore implements SessionStore {
  map = new Map<string, SessionRecord>();
  async get(k: string) { return this.map.get(k) ?? null; }
  async put(k: string, v: SessionRecord) { this.map.set(k, v); }
  async delete(k: string) { this.map.delete(k); }
}

/** Cloudflare KV adapter. KV needs a TTL of at least 60 s. */
export function kvSessionStore(kv: KVNamespace): SessionStore {
  return {
    get: (k) => kv.get<SessionRecord>(k, 'json'),
    put: (k, v, ttl) => kv.put(k, JSON.stringify(v), { expirationTtl: Math.max(60, Math.ceil(ttl)) }),
    delete: (k) => kv.delete(k),
  };
}
