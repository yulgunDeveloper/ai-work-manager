import { createApp } from './app.ts';
import { googleVerifier } from './auth.ts';
import { HttpNotion } from './notion.ts';
import { Sessions, kvSessionStore } from './session.ts';
import { DEMO_PREFIX, createDemo } from './demo.ts';

export interface Env {
  NOTION_TOKEN: string;
  GOOGLE_CLIENT_ID: string;
  ALLOWED_SUBS: string;
  ALLOWED_ORIGINS: string;
  CALENDAR_IDS?: string;
  DS_TASKS: string; DS_PROJECTS: string; DS_JOURNALS: string; DS_DECISIONS: string;
  /** Login sessions (DEV-10). */
  SESSIONS?: KVNamespace;
  /** The web app build (web/dist), served from the same origin as the API. */
  ASSETS?: Fetcher;
}

const list = (s: string | undefined) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
let cached: { key: string; app: (r: Request) => Promise<Response> } | null = null;
let demo: { key: string; handle: (r: Request) => Promise<Response> } | null = null;

/** Security headers for the app shell and static files (wrangler.toml sets run_worker_first). */
const PAGE_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) {
      if (!env.ASSETS) return new Response('Not found', { status: 404 });
      const res = await env.ASSETS.fetch(req);
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(PAGE_HEADERS)) out.headers.set(k, v);
      // index.html must always revalidate so a deploy is picked up on the next visit; hashed assets can be cached.
      if ((out.headers.get('Content-Type') ?? '').includes('text/html')) out.headers.set('Cache-Control', 'no-cache');
      return out;
    }
    // 로그인 없이 둘러보기: 실제 Notion·세션과 분리된 가짜 데이터(demo.ts).
    if (url.pathname.startsWith(DEMO_PREFIX)) {
      const dkey = env.ALLOWED_ORIGINS ?? '';
      if (!demo || demo.key !== dkey) demo = { key: dkey, handle: createDemo({ origins: list(env.ALLOWED_ORIGINS) }) };
      return demo.handle(req);
    }
    const key = [env.GOOGLE_CLIENT_ID, env.ALLOWED_SUBS, env.ALLOWED_ORIGINS, env.CALENDAR_IDS, !!env.SESSIONS].join('|');
    if (!cached || cached.key !== key) {
      if (!env.NOTION_TOKEN || !env.GOOGLE_CLIENT_ID || !env.ALLOWED_SUBS)
        return new Response(JSON.stringify({ code: 'NOT_CONFIGURED', message: '서버 설정이 완료되지 않았습니다.', requestId: '', retryable: false }), { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      const allowedSubs = list(env.ALLOWED_SUBS);
      cached = {
        key,
        app: createApp({
          notion: new HttpNotion(env.NOTION_TOKEN),
          verify: googleVerifier({ clientId: env.GOOGLE_CLIENT_ID, allowedSubs }),
          ds: { tasks: env.DS_TASKS, projects: env.DS_PROJECTS, journal: env.DS_JOURNALS, decision: env.DS_DECISIONS },
          origins: list(env.ALLOWED_ORIGINS),
          calendars: list(env.CALENDAR_IDS || 'primary'),
          sessions: env.SESSIONS ? new Sessions(kvSessionStore(env.SESSIONS)) : undefined,
          allowedSubs,
        }),
      };
    }
    return cached.app(req);
  },
};
