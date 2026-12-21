/**
 * 로그인 없이 둘러보기(체험 모드).
 *
 * /api/demo/... 요청은 실제 앱과 같은 코드(createApp)로 처리하지만, 데이터는 Worker 메모리 안의 가짜 Notion이다.
 * - 실제 Notion 토큰, 실제 세션, Google 계정을 전혀 쓰지 않는다. 브라우저 쿠키와 Authorization 헤더는 버리고
 *   체험용 세션 하나로 바꿔 넣으며, 체험 응답은 쿠키를 심지 않는다(실제 로그인 쿠키와 섞이지 않게).
 * - 로그인·로그아웃 경로는 막는다(체험 세션은 모두가 함께 쓰므로 지우면 안 된다).
 * - 바꾼 내용은 메모리에만 남고, RESET_MS마다 또는 쓰기가 MAX_WRITES번을 넘으면 처음 예시 데이터로 돌아간다.
 */
import { kstDate } from '@awm/shared';
import { createApp } from './app.ts';
import { MemorySessionStore, Sessions, COOKIE } from './session.ts';
import { DS, makeFake } from './testing/seed.ts';
import { seedShowcase } from './testing/showcase.ts';

const RESET_MS = 30 * 60_000;
const MAX_WRITES = 300;
export const DEMO_PREFIX = '/api/demo/';

/** 체험 화면의 오늘 일정(가짜). 실제 Google에는 요청하지 않는다. */
function fakeGoogle(today: string): typeof fetch {
  const at = (h: number, m = 0) => new Date(Date.parse(`${today}T00:00:00+09:00`) + (h * 60 + m) * 60000).toISOString();
  return async (input) => {
    const url = String(input);
    if (url.startsWith('https://oauth2.googleapis.com/tokeninfo'))
      return url.includes('demo-calendar') ? Response.json({ sub: 'demo', scope: 'https://www.googleapis.com/auth/calendar.readonly', expires_in: '3600' }) : new Response('{}', { status: 400 });
    return Response.json({ items: [
      { id: 'd1', summary: '데일리 스크럼', start: { dateTime: at(10) }, end: { dateTime: at(10, 15) } },
      { id: 'd2', summary: '결제 API 리뷰 미팅', colorId: '4', start: { dateTime: at(15, 30) }, end: { dateTime: at(16) } },
      { id: 'd3', summary: '스프린트 마감', start: { date: today }, end: { date: today } },
    ] });
  };
}

interface Instance { app: (r: Request) => Promise<Response>; sid: string; born: number; writes: number }

export function createDemo(opts: { origins: string[]; secureCookies?: boolean; now?: () => number }) {
  const now = opts.now ?? Date.now;
  let current: Promise<Instance> | null = null;

  async function build(): Promise<Instance> {
    const today = kstDate(now());
    const notion = makeFake();
    await seedShowcase(notion, today);
    const sessions = new Sessions(new MemorySessionStore(), now);
    const { id } = await sessions.create({ sub: 'demo', name: '체험', email: '' });
    const app = createApp({
      notion, ds: DS, calendars: ['primary'], fetcher: fakeGoogle(today), sessions, origins: opts.origins,
      secureCookies: opts.secureCookies, allowedSubs: ['demo'],
      verify: async () => { throw new Error('demo has no sign-in'); },
    });
    return { app, sid: id, born: now(), writes: 0 };
  }

  return async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const rest = url.pathname.slice(DEMO_PREFIX.length);
    if (rest.startsWith('auth/')) {
      return Response.json({ code: 'DEMO', message: '체험 모드에서는 로그인·로그아웃을 하지 않습니다.', requestId: '', retryable: false },
        { status: 403, headers: { 'Cache-Control': 'no-store' } });
    }
    let inst = current ? await current : null;
    if (!inst || now() - inst.born > RESET_MS || inst.writes >= MAX_WRITES) {
      current = build();
      inst = await current;
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) inst.writes++;
    const headers = new Headers(req.headers);
    headers.delete('Authorization');
    headers.set('Cookie', `${COOKIE}=${inst.sid}`);
    const inner = new Request(new URL('/api/' + rest + url.search, url), {
      method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : await req.arrayBuffer(),
    });
    const res = await inst.app(inner);
    const out = new Response(res.body, res);
    out.headers.delete('Set-Cookie');
    out.headers.set('X-Robots-Tag', 'noindex');
    return out;
  };
}
