import { describe, expect, it } from 'vitest';
import { setup, ORIGIN } from './helpers.ts';
import { DS, d, r, sel, st, t } from '../src/testing/seed.ts';
import { TASK } from '../src/schema.ts';

const A = { title: 'API 구조 분석 결과 공유', area: '회사', due: '2026-12-18', doneCriteria: '분석 결과 공유', requester: '팀장', assignee: '본인' };
const key = (n = 1) => `key-${n}-abcdefgh`;

describe('TC-16 authentication', () => {
  it('returns 401 without login and 403 for another account, with no data', async () => {
    const { call } = setup();
    const anon = await call('GET', '/api/home', undefined, {}, null);
    expect(anon.status).toBe(401);
    expect(anon.json).not.toHaveProperty('data');
    const other = await call('GET', '/api/tasks', undefined, {}, 'stranger');
    expect(other.status).toBe(403);
    expect(other.json).not.toHaveProperty('data');
    expect(Object.keys(other.json).sort()).toEqual(['code', 'message', 'requestId', 'retryable']);
  });
  it('refuses unknown browser origins even with a valid token, and never caches', async () => {
    const { call } = setup();
    const res = await call('GET', '/api/me', undefined, { Origin: 'https://evil.example' });
    expect(res.status).toBe(403);
    const ok = await call('GET', '/api/me');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Cache-Control')).toBe('no-store');
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
  });
});

describe('TC-18 idempotent create', () => {
  it('stores one task for repeated and concurrent submissions with the same key', async () => {
    const { call, notion } = setup();
    const [a, b] = await Promise.all([call('POST', '/api/tasks', { ...A, key: key() }), call('POST', '/api/tasks', { ...A, key: key() })]);
    expect([a.status, b.status]).toContain(201);
    const retry = await call('POST', '/api/tasks', { ...A, key: key() }); // response was "lost", client retries
    expect(retry.status).toBe(200);
    expect(retry.json.data.existing).toBe(true);
    expect(notion.allPages(DS.tasks)).toHaveLength(1);
    expect(retry.json.data.task).toMatchObject({ status: 'TODO', priority: 'P2', due: '2026-12-18', calSync: '대기' });
  });
  it('validates required fields server-side', async () => {
    const { call, notion } = setup();
    const res = await call('POST', '/api/tasks', { key: key(), title: '', area: '회사' });
    expect(res.status).toBe(400);
    expect(notion.writes).toHaveLength(0);
  });
});

describe('TC-19 completion with evidence', () => {
  it('saves DONE, completion date and evidence, re-reads, and home counts change', async () => {
    const { call } = setup();
    const created = (await call('POST', '/api/tasks', { ...A, key: key(), due: '2026-12-14' })).json.data.task;
    let home = (await call('GET', '/api/home')).json.data;
    expect(home.counts.dueToday).toBe(1);
    const res = await call('PATCH', `/api/tasks/${created.id}`, { version: created.version, reason: '팀 채널에 분석 문서 공유', changes: { status: 'DONE' } });
    expect(res.status).toBe(200);
    expect(res.json.data.task).toMatchObject({ status: 'DONE', doneOn: '2026-12-14' });
    const detail = (await call('GET', `/api/tasks/${created.id}`)).json.data;
    expect(detail.status).toBe('DONE');
    expect(detail.history.find((h: any) => h.field === '상태')).toMatchObject({ from: 'TODO', to: 'DONE', reason: '팀 채널에 분석 문서 공유' });
    expect(detail.history.find((h: any) => h.field === '완료일')).toMatchObject({ to: '2026-12-14' });
    home = (await call('GET', '/api/home')).json.data;
    expect(home.counts.dueToday).toBe(0);
  });
  it('reopening clears the completion date and records the reason', async () => {
    const { call } = setup();
    let task = (await call('POST', '/api/tasks', { ...A, key: key(), status: 'DONE' })).json.data.task;
    expect(task.doneOn).toBe('2026-12-14');
    task = (await call('PATCH', `/api/tasks/${task.id}`, { version: task.version, reason: '재작업 요청', changes: { status: 'IN_PROGRESS' } })).json.data.task;
    expect(task.doneOn).toBeNull();
  });
});

describe('TC-15 conflicts', () => {
  it('returns 409 with both values when the task changed after it was read, and does not overwrite', async () => {
    const { call, notion } = setup();
    const task = (await call('POST', '/api/tasks', { ...A, key: key() })).json.data.task;
    // The user edits the due date directly in Notion within the same minute (last_edited_time unchanged).
    await notion.updatePage(task.id, { [TASK.due]: d('2026-12-19') });
    const res = await call('PATCH', `/api/tasks/${task.id}`, { version: task.version, reason: '웹 수정', changes: { due: '2026-12-21' } });
    expect(res.status).toBe(409);
    expect(res.json.detail.latest.due).toBe('2026-12-19');
    expect(res.json.detail.mine.due).toBe('2026-12-21');
    expect((await call('GET', `/api/tasks/${task.id}`)).json.data.due).toBe('2026-12-19');
  });
});

describe('TC-24 / TC-03 due change on the web', () => {
  it('marks calendar sync as pending, keeps the same task and records 12/18 → 12/21', async () => {
    const { call, notion } = setup();
    const task = (await call('POST', '/api/tasks', { ...A, key: key() })).json.data.task;
    await notion.updatePage(task.id, { [TASK.calSync]: sel('확인됨'), [TASK.calendarId]: r('evt_1') });
    const fresh = (await call('GET', `/api/tasks/${task.id}`)).json.data;
    const res = await call('PATCH', `/api/tasks/${task.id}`, { version: fresh.version, reason: '팀장 기한 연장 확정', changes: { due: '2026-12-21' } });
    expect(res.json.data.task).toMatchObject({ id: task.id, due: '2026-12-21', calSync: '대기', calendarId: 'evt_1' });
    const h = (await call('GET', `/api/tasks/${task.id}`)).json.data.history.find((x: any) => x.field === '마감일');
    expect(h).toMatchObject({ from: '2026-12-18', to: '2026-12-21' });
    // Clearing a linked due date never deletes the event: it is flagged for review instead.
    const v = (await call('GET', `/api/tasks/${task.id}`)).json.data.version;
    const cleared = await call('PATCH', `/api/tasks/${task.id}`, { version: v, reason: '기한 미정', changes: { due: null } });
    expect(cleared.json.data.task).toMatchObject({ due: null, calSync: '대기', calendarId: 'evt_1' });
    expect(notion.allPages(DS.tasks)).toHaveLength(1);
  });
});

describe('TC-20 tasks written elsewhere', () => {
  it('a task added by ChatGPT appears once after refresh, in its area only', async () => {
    const { call, notion } = setup();
    await notion.createPage(DS.tasks, { [TASK.title]: t('GPT가 등록한 업무'), [TASK.area]: sel('입대의'), [TASK.status]: st('TODO'), [TASK.priority]: sel('P2') });
    const mine = (await call('GET', '/api/tasks?area=' + encodeURIComponent('입대의'))).json.data;
    expect(mine.filter((x: any) => x.title === 'GPT가 등록한 업무')).toHaveLength(1);
    const other = (await call('GET', '/api/tasks?area=' + encodeURIComponent('회사'))).json.data;
    expect(other.filter((x: any) => x.title === 'GPT가 등록한 업무')).toHaveLength(0);
  });
});

describe('TC-22 partial failure', () => {
  it('Notion 429 surfaces as a retryable error, never as zero tasks', async () => {
    const { call, notion } = setup();
    notion.failNext('query', 429, 'rate_limited', 2); // our one quiet retry lives in HttpNotion; the fake fails both
    const res = await call('GET', '/api/home');
    expect(res.status).toBe(429);
    expect(res.json).toMatchObject({ code: 'RATE_LIMITED', retryable: true });
    expect(res.json).not.toHaveProperty('data');
  });
  it('a failing secondary section is flagged partial while tasks still load', async () => {
    const { call, notion } = setup();
    await call('POST', '/api/tasks', { ...A, key: key() });
    const failJournal = notion.query.bind(notion);
    notion.query = async (ds, body) => { if (ds === DS.journal) throw new (await import('../src/notion.ts')).UpstreamError(502, 'x'); return failJournal(ds, body); };
    const res = await call('GET', '/api/home');
    expect(res.status).toBe(200);
    expect(res.json.partial).toBe(true);
    expect(res.json.data.failed).toEqual(['journals']);
    expect(res.json.data.focus).toHaveLength(1);
  });
  it('missing calendar consent is reported separately (424) and does not affect other data', async () => {
    const { call } = setup();
    const cal = await call('GET', '/api/calendar');
    expect(cal.status).toBe(424);
    expect(cal.json.code).toBe('CALENDAR_NOT_CONNECTED');
    expect((await call('GET', '/api/home')).status).toBe(200);
  });
  it('does not leak upstream error bodies or tokens', async () => {
    const { call, notion } = setup();
    notion.failNext('query', 401, 'unauthorized');
    const res = await call('GET', '/api/tasks');
    expect(res.status).toBe(502);
    expect(JSON.stringify(res.json)).not.toMatch(/unauthorized|Bearer|secret/);
  });
});

describe('TC-25 search across areas and pages', () => {
  it('returns only the selected area, and pages through all results with a cursor', async () => {
    const { call, notion } = setup();
    for (let i = 0; i < 25; i++)
      await notion.createPage(DS.journal, { '일지명': t(`2026-12-${String(i + 1).padStart(2, '0')}_회사_업무일지`), '업무 영역': sel('회사'), '업무일': d(`2026-12-${String(i + 1).padStart(2, '0')}`), '핵심 요약': r('주간 점검') });
    await notion.createPage(DS.journal, { '일지명': t('2026-12-05_입대의_업무일지'), '업무 영역': sel('입대의'), '업무일': d('2026-12-05'), '핵심 요약': r('주간 점검') });
    const seen: any[] = [];
    let cursor: string | null = null;
    do {
      const res: any = await call('POST', '/api/records/search', { kind: 'journal', area: '회사', q: '주간 점검', cursor });
      seen.push(...res.json.data);
      cursor = res.json.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(25);
    expect(seen.every((x) => x.area === '회사')).toBe(true);
    expect(new Set(seen.map((x) => x.id)).size).toBe(25);
  });
  it('home aggregates over more than one Notion page, and marks partial when capped', async () => {
    const { call, notion } = setup({ maxPages: 2 });
    for (let i = 0; i < 230; i++) await notion.createPage(DS.tasks, { [TASK.title]: t('업무 ' + i), [TASK.area]: sel('회사'), [TASK.status]: st('WAITING'), [TASK.priority]: sel('P2') });
    const res = await call('GET', '/api/home?area=' + encodeURIComponent('회사'));
    expect(res.json.partial).toBe(true);
    expect(res.json.data.counts.waiting).toBe(200);
    const { call: call2, notion: n2 } = setup({ maxPages: 3 });
    for (let i = 0; i < 230; i++) await n2.createPage(DS.tasks, { [TASK.title]: t('업무 ' + i), [TASK.area]: sel('회사'), [TASK.status]: st('WAITING'), [TASK.priority]: sel('P2') });
    const full = await call2('GET', '/api/home');
    expect(full.json.partial).toBe(false);
    expect(full.json.data.counts.waiting).toBe(230);
  });
});

describe('access restriction', () => {
  it('cannot read pages outside the configured data sources through task or record routes', async () => {
    const { call, notion } = setup();
    notion.addDataSource('99999999-0000-4000-9000-000000000009', { '이름': { type: 'title' } });
    const foreign = await notion.createPage('99999999-0000-4000-9000-000000000009', { '이름': t('비공개') });
    expect((await call('GET', `/api/tasks/${foreign.id}`)).status).toBe(404);
    expect((await call('GET', `/api/records/${foreign.id}`)).status).toBe(404);
    const task = (await call('POST', '/api/tasks', { ...A, key: key() })).json.data.task;
    expect((await call('GET', `/api/records/${task.id}`)).status).toBe(404); // tasks are not "records"
    expect((await call('GET', '/api/tasks/not-an-id')).status).toBe(404);
  });
  it('project detail lists related tasks, journals, knowledge and decisions', async () => {
    const { call, notion } = setup();
    const { seedDemo } = await import('../src/testing/seed.ts');
    const { p1 } = await seedDemo(notion, '2026-12-14');
    const res = (await call('GET', `/api/projects/${p1.id}`)).json.data;
    expect(res.title).toBe('API 구조 개선');
    expect(res.completion).toBe('40%');
    expect(res.tasks.length).toBe(2);
    expect(res.journals.length).toBe(6);
    expect(res.knowledge.length).toBe(1);
    expect(res.decisions.length).toBe(1);
  });
});

it('rejects stale deletion and removes confirmed task from home and detail', async () => {
  const { call } = setup();
  const task = (await call('POST', '/api/tasks', { ...A, key: key(), due: '2026-12-14' })).json.data.task;
  const path = '/api/tasks/' + task.id;
  expect((await call('DELETE', path, { version: 'old' })).status).toBe(409);
  expect((await call('DELETE', path, { version: task.version })).status).toBe(200);
  expect((await call('GET', path)).status).toBe(404);
  expect((await call('GET', '/api/home')).json.data.counts.dueToday).toBe(0);
});
