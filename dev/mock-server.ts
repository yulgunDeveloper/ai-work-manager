/**
 * Local mock API: runs the real Worker request handler against an in-memory Notion
 * seeded with fictional data. Used for UI development and the Playwright tests.
 *   npm run mock-api   (port 8787)
 */
import { createServer } from 'node:http';
import { kstDate } from '@awm/shared';
import { createApp } from '../worker/src/app.ts';
import { AuthError } from '../worker/src/auth.ts';
import { DS, makeFake, seedDemo } from '../worker/src/testing/seed.ts';
import { MemorySessionStore, Sessions } from '../worker/src/session.ts';
import { DEMO_PREFIX, createDemo } from '../worker/src/demo.ts';

const PORT = Number(process.env.PORT ?? 8787);
const notion = makeFake();
await seedDemo(notion);
// Optional simulated Notion latency (ms per call) for performance measurements: NOTION_LATENCY_MS=400
const latency = Number(process.env.NOTION_LATENCY_MS ?? 0);
if (latency > 0) {
  for (const m of ['query', 'getPage', 'createPage', 'trashPage', 'updatePage', 'listBlocks', 'appendBlocks', 'editText'] as const) {
    if (typeof (notion as any)[m] !== 'function') continue;
    const orig = (notion as any)[m].bind(notion);
    (notion as any)[m] = async (...a: unknown[]) => { await new Promise((r) => setTimeout(r, latency)); return orig(...a); };
  }
}

const today = kstDate();
const at = (h: number, m = 0) => new Date(Date.parse(`${today}T00:00:00+09:00`) + (h * 60 + m) * 60000).toISOString();
const fakeGoogle: typeof fetch = async (input) => {
  const url = String(input);
  if (url.startsWith('https://oauth2.googleapis.com/tokeninfo'))
    return url.includes('mock-calendar-token')
      ? Response.json({ sub: 'u1', scope: 'https://www.googleapis.com/auth/calendar.readonly', expires_in: '3600' })
      : new Response('{}', { status: 400 });
  return Response.json({ items: [
    { id: 'e1', summary: '주간 팀 회의', start: { dateTime: at(10) }, end: { dateTime: at(11) }, htmlLink: 'https://calendar.google.com/calendar/event?eid=e1' },
    { id: 'e2', summary: 'API 구조 분석 공유', colorId: '4', start: { dateTime: at(15, 30) }, end: { dateTime: at(16) }, htmlLink: 'https://calendar.google.com/calendar/event?eid=e2' },
    { id: 'e3', summary: '관리비 집행 서류 제출', start: { date: today }, end: { date: today }, htmlLink: 'https://calendar.google.com/calendar/event?eid=e3' },
  ] });
};

const app = createApp({
  notion, ds: DS, calendars: ['primary'], fetcher: fakeGoogle,
  sessions: new Sessions(new MemorySessionStore()), secureCookies: false, allowedSubs: ['u1'],
  origins: ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173', 'http://localhost:5174', 'http://127.0.0.1:5174'],
  verify: async (token) => {
    if (token === 'owner') return { sub: 'u1', name: '테스트', email: '' };
    if (token === 'stranger') throw new AuthError(403, '허용되지 않은 계정입니다. 개발자에게 문의하세요.');
    throw new AuthError(401, '로그인이 필요합니다.');
  },
});

const demo = createDemo({ origins: ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173'], secureCookies: false });

// Test hooks (mock server only): make the next Notion calls fail, or write "from elsewhere".
createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  if (url.pathname === '/__mock/fail') {
    notion.failNext(url.searchParams.get('method') ?? 'query', Number(url.searchParams.get('status') ?? 429), 'rate_limited', Number(url.searchParams.get('times') ?? 2));
    res.end('ok'); return;
  }
  if (url.pathname === '/__mock/edit') {
    const { id, props } = JSON.parse(Buffer.concat(chunks).toString());
    await notion.updatePage(id, props);
    res.end('ok'); return;
  }
  if (url.pathname === '/__mock/calls') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ notionCalls: notion.calls.length })); return;
  }
  if (url.pathname === '/__mock/count') {
    res.setHeader('Content-Type', 'application/json');
    const title = url.searchParams.get('title');
    const pages = notion.allPages(DS.tasks).filter((p) => !title || p.properties['업무명'].title.map((t: any) => t.plain_text).join('') === title);
    res.end(JSON.stringify({ count: pages.length, pages })); return;
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  const r = await (url.pathname.startsWith(DEMO_PREFIX) ? demo : app)(new Request(url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method!) ? undefined : Buffer.concat(chunks) }));
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(PORT, '127.0.0.1', () => console.log(`mock API on http://127.0.0.1:${PORT} (fictional data)`));
