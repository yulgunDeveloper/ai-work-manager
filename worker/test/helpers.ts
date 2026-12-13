import { createApp } from '../src/app.ts';
import { AuthError } from '../src/auth.ts';
import { DS, makeFake } from '../src/testing/seed.ts';

export const ORIGIN = 'https://owner.github.io';
export function setup(opts: { now?: number; maxPages?: number; fetcher?: typeof fetch } = {}) {
  const notion = makeFake();
  let clock = opts.now ?? Date.parse('2026-12-14T01:00:00Z'); // 2026-12-14 10:00 KST
  notion.clock = () => clock;
  const app = createApp({
    notion, ds: DS, origins: [ORIGIN], calendars: ['primary'], now: () => clock, maxPages: opts.maxPages, fetcher: opts.fetcher,
    verify: async (tok) => {
      if (tok === 'owner') return { sub: 'u1', name: '사용자', email: '' };
      if (tok === 'stranger') throw new AuthError(403, 'denied');
      throw new AuthError(401, 'login');
    },
  });
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}, token: string | null = 'owner') => {
    const res = await app(new Request('https://api.test' + path, {
      method,
      headers: { Origin: ORIGIN, ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    }));
    return { status: res.status, headers: res.headers, json: (await res.json()) as any };
  };
  return { notion, call, advance: (ms: number) => { clock += ms; }, setNow: (ms: number) => { clock = ms; } };
}
