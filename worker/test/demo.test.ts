import { describe, expect, it } from 'vitest';
import worker from '../src/index.ts';
import { createDemo } from '../src/demo.ts';

const ORIGIN = 'https://app.example';
const req = (path: string, init: RequestInit = {}) => new Request('https://app.example' + path, init);

describe('로그인 없이 둘러보기(체험 모드)', () => {
  it('serves fake data with no Notion token, no login and no cookie, while the real API still needs login', async () => {
    const env = { ALLOWED_ORIGINS: ORIGIN } as any; // NOTION_TOKEN 등 실제 설정이 전혀 없다
    const real = await worker.fetch(req('/api/home'), env);
    expect(real.status).toBe(503);
    const demo = await worker.fetch(req('/api/demo/home'), env);
    expect(demo.status).toBe(200);
    expect(demo.headers.get('Set-Cookie')).toBeNull();
    expect(demo.headers.get('X-Robots-Tag')).toBe('noindex');
    const body = await demo.json() as any;
    expect(body.data.tasks.some((t: any) => t.title === '운영 서버 응답 지연 원인 분석')).toBe(true);
    // 예시 화면에는 회사·개인 영역의 일반 개발 업무만 있다
    expect(new Set(body.data.tasks.map((t: any) => t.area))).toEqual(new Set(['회사', '개인']));
    expect(JSON.stringify(body)).not.toMatch(/수광선|입대의|관리비|엘리베이터/);
    expect(body.data.projects.map((p: any) => p.title)).toEqual(expect.arrayContaining(['사내 검색 챗봇', '결제 API 리팩터링', '개인 기술 블로그']));
    // 예시 프로젝트 기본값: 공통 기반 3개 완료, loader.py 진행중, 나머지 대기 → 3/13 = 23%
    const chat = body.data.projects.find((p: any) => p.title === '사내 검색 챗봇');
    expect(chat).toMatchObject({ completion: '23%', code: { done: 3, total: 13 } });
    const me = await (await worker.fetch(req('/api/demo/me'), env)).json() as any;
    expect(me.data.name).toBe('체험');
  });

  it('ignores the visitor\'s cookie and Authorization, and refuses login/logout so the shared demo session survives', async () => {
    const demo = createDemo({ origins: [ORIGIN] });
    const withJunk = await demo(req('/api/demo/projects', { headers: { Cookie: 'awm_sid=' + 'x'.repeat(40), Authorization: 'Bearer real-google-token' } }));
    expect(withJunk.status).toBe(200);
    for (const p of ['auth/session', 'auth/logout']) {
      const r = await demo(req('/api/demo/' + p, { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: '{}' }));
      expect(r.status).toBe(403);
    }
    expect((await demo(req('/api/demo/me'))).status).toBe(200);
  });

  it('lets visitors try edits from the app origin only, and goes back to the example data after 30 minutes', async () => {
    let t = Date.parse('2026-12-21T01:00:00Z');
    const demo = createDemo({ origins: [ORIGIN], now: () => t });
    const add = (origin: string) => demo(req('/api/demo/tasks', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'demo-key-123456', title: '체험으로 추가한 업무', area: '회사' }),
    }));
    expect((await add('https://evil.example')).status).toBe(403);
    expect((await add(ORIGIN)).status).toBe(201);
    const titles = async () => ((await (await demo(req('/api/demo/home'))).json()) as any).data.tasks.map((x: any) => x.title);
    expect(await titles()).toContain('체험으로 추가한 업무');
    t += 31 * 60_000;
    expect(await titles()).not.toContain('체험으로 추가한 업무');
  });
});
