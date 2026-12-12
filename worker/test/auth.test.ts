import { describe, expect, it } from 'vitest';
import { googleVerifier, AuthError } from '../src/auth.ts';

const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

async function signer() {
  const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', kp.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const sign = async (payload: Record<string, unknown>, kid = 'k1') => {
    const head = enc({ alg: 'RS256', kid, typ: 'JWT' }) + '.' + enc(payload);
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey, new TextEncoder().encode(head));
    return head + '.' + Buffer.from(sig).toString('base64url');
  };
  const fetcher = (async () => new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'Cache-Control': 'max-age=60' } })) as typeof fetch;
  return { sign, fetcher };
}

describe('Google ID token verification', async () => {
  const { sign, fetcher } = await signer();
  const now = 1_800_000_000;
  const v = googleVerifier({ clientId: 'client-1', allowedSubs: ['owner-sub'], fetcher, now: () => now * 1000 });
  const base = { iss: 'https://accounts.google.com', aud: 'client-1', sub: 'owner-sub', exp: now + 600, given_name: '사용자' };
  const status = (p: Promise<unknown>) => p.then(() => 200, (e) => (e instanceof AuthError ? e.status : 500));

  it('accepts the registered owner', async () => {
    expect(await v(await sign(base))).toMatchObject({ sub: 'owner-sub', name: '사용자' });
  });
  it('rejects other accounts with 403 (no first-visitor enrolment)', async () => {
    expect(await status(v(await sign({ ...base, sub: 'someone-else' })))).toBe(403);
  });
  it('rejects wrong audience, issuer, expired or tampered tokens with 401', async () => {
    expect(await status(v(await sign({ ...base, aud: 'other-client' })))).toBe(401);
    expect(await status(v(await sign({ ...base, iss: 'evil.example' })))).toBe(401);
    expect(await status(v(await sign({ ...base, exp: now - 3600 })))).toBe(401);
    const tok = await sign(base);
    const [h, , s] = tok.split('.');
    expect(await status(v(`${h}.${enc({ ...base, sub: 'owner-sub', aud: 'client-1', exp: now + 9999 })}.${s}`))).toBe(401);
    expect(await status(v('garbage'))).toBe(401);
    expect(await status(v(await sign(base, 'unknown-kid')))).toBe(401);
  });
});
